// The GPU half of Silhouette: one fullscreen pass that lays a rig of
// lights over a plate, answering each light by the depth under it.
//
// The fragment shader mirrors lighting.ts formula for formula — rect
// signed distance, blinds wave, twin headlight lobes, depth response,
// shadow offset, screen blend — so compositePixel on the CPU is a true
// reference for what lands on screen, not an approximation of a
// different effect. Animated positions (sun sweep, headlight crossing)
// are evaluated on the CPU and passed as uniforms for the same reason.
//
// The honest part: this is 2.5D. Depth is one float per pixel, read
// from a texture. It buys three things — nearer layers catch more
// light (or layers near a focus plane do), the light pattern shifts
// with depth the way a raking window's shape shifts from subject to
// wall, and the plate itself can parallax a few pixels against a
// camera move. It does not buy geometry: no mesh, no self-shadowing,
// no light wrapping around a nose. Occlusion is exactly as good as the
// depth map, and a soft depth edge will show in the light. That trade
// is the product: lighting as a reversible layer over footage you
// already have.

import type { Light, Rig } from './types';
import type { DepthMap } from './depth';
import {
  MAX_LIGHTS,
  ambientOf,
  castDirection,
  clamp01,
  lightPositionAt,
  normalizeRig,
  type NormalizedLight,
} from './lighting';

/** Thrown when the canvas cannot give us a WebGL2 context. */
export class WebGL2UnavailableError extends Error {
  constructor(
    message = 'Silhouette needs WebGL2, and this browser or canvas cannot provide it',
  ) {
    super(message);
    this.name = 'WebGL2UnavailableError';
  }
}

export interface RendererOptions {
  /** Keep the drawing buffer readable after render (for export). */
  readonly preserveDrawingBuffer?: boolean;
  /**
   * Plate parallax: a virtual camera offset in frame units. Nearer
   * depth shifts against the move, farther depth with it. Default off;
   * a rig may also carry its own parallax, which wins per render.
   */
  readonly parallax?: number | { readonly x: number; readonly y: number };
}

const KIND_CODE: Record<NormalizedLight['kind'], number> = {
  window: 0,
  sun: 1,
  headlights: 2,
  projection: 3,
};

const VERTEX_SHADER = `#version 300 es
layout(location = 0) in vec2 a_pos;
out vec2 v_uv;
void main() {
  // Frame coordinates: 0,0 top-left, 1,1 bottom-right, matching the
  // CPU maths. Textures are uploaded unflipped, row 0 at the top, so
  // sampling at v_uv reads the plate the right way up.
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Mirrors lighting.ts. Constants that must stay in step: blinds leak
// 0.08 and exponent 1.6, headlight separation 0.50w / lobe 0.20w /
// wash 0.28, gobo feather 0.04, depth spill 0.38+0.62d, focus floor
// 0.3 with spread 0.38, screen blend with amount clamped to 0..2.
const FRAGMENT_SHADER = `#version 300 es
precision highp float;

#define MAX_LIGHTS ${MAX_LIGHTS}

in vec2 v_uv;
out vec4 out_color;

uniform sampler2D u_plate;
uniform sampler2D u_depth;
uniform sampler2D u_gobo;
uniform int u_light_count;
uniform vec3 u_ambient;
uniform vec2 u_parallax;
// Per light: centre+size, gel+intensity, angle/softness/blinds/kind,
// focus depth/has-focus/parallax/use-gobo, shadow cast direction.
uniform vec4 u_light_pos[MAX_LIGHTS];
uniform vec4 u_light_color[MAX_LIGHTS];
uniform vec4 u_light_params[MAX_LIGHTS];
uniform vec4 u_light_depth[MAX_LIGHTS];
uniform vec2 u_light_cast[MAX_LIGHTS];

float radial_falloff(float distance_, float radius, float softness) {
  if (radius <= 0.0) return 0.0;
  if (softness <= 0.0) return distance_ <= radius ? 1.0 : 0.0;
  return 1.0 - smoothstep(radius - softness * 0.5, radius + softness * 0.5, distance_);
}

float blinds_mask(float t, float slats) {
  if (slats <= 0.0) return 1.0;
  float wave = 0.5 + 0.5 * cos((t - 0.5) * slats * 6.28318530718);
  return 0.08 + 0.92 * pow(wave, 1.6);
}

float gobo_mask(vec2 guv, bool use_texture) {
  if (guv.x < 0.0 || guv.x > 1.0 || guv.y < 0.0 || guv.y > 1.0) return 0.0;
  float feather = 0.04;
  float border =
    smoothstep(0.0, feather, guv.x) * (1.0 - smoothstep(1.0 - feather, 1.0, guv.x)) *
    smoothstep(0.0, feather, guv.y) * (1.0 - smoothstep(1.0 - feather, 1.0, guv.y));
  float shape = 1.0;
  if (use_texture) {
    vec4 texel = texture(u_gobo, guv);
    // Bright and opaque lets light through: white type on transparency
    // and a white shape on black both read correctly.
    float luminance = dot(texel.rgb, vec3(0.2126, 0.7152, 0.0722));
    shape = clamp(luminance * texel.a, 0.0, 1.0);
  }
  return border * shape;
}

float shape_mask(vec2 p, int i) {
  vec4 pos = u_light_pos[i];
  vec4 params = u_light_params[i];
  vec2 size = pos.zw;
  if (size.x <= 0.0 || size.y <= 0.0) return 0.0;

  float angle = params.x;
  float softness = params.y;
  float blinds = params.z;
  int kind = int(params.w + 0.5);

  vec2 d = p - pos.xy;
  float c = cos(angle);
  float s = sin(angle);
  vec2 local = vec2(d.x * c + d.y * s, -d.x * s + d.y * c);
  float soft = softness / max(size.x, size.y);

  if (kind == 1) {
    // Sun patch / point: an elliptical pool of light.
    float dist = length(local / (size * 0.5));
    return radial_falloff(dist, 1.0, soft);
  }
  if (kind == 2) {
    // Passing headlights: twin lobes and the wash between them.
    float separation = size.x * 0.5;
    vec2 lobe_radii = vec2(size.x * 0.20, size.y * 0.5);
    float left = radial_falloff(
      length((local - vec2(-separation * 0.5, 0.0)) / lobe_radii), 1.0, soft);
    float right = radial_falloff(
      length((local - vec2(separation * 0.5, 0.0)) / lobe_radii), 1.0, soft);
    float wash = 0.28 * radial_falloff(length(local / (size * 0.5)), 1.0, soft);
    return clamp(1.0 - (1.0 - left) * (1.0 - right) * (1.0 - wash), 0.0, 1.0);
  }

  // Window / projection: signed distance to the rectangle, feathered.
  vec2 q = abs(local) - size * 0.5;
  float dist = length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0);
  float mask = softness <= 0.0
    ? (dist <= 0.0 ? 1.0 : 0.0)
    : 1.0 - smoothstep(-softness * 0.5, softness * 0.5, dist);
  if (mask <= 0.0) return 0.0;
  if (blinds > 0.0) mask *= blinds_mask(local.y / size.y + 0.5, blinds);
  if (kind == 3) {
    mask *= gobo_mask(local / size + 0.5, u_light_depth[i].w > 0.5);
  }
  return clamp(mask, 0.0, 1.0);
}

float depth_response(float depth, int i) {
  vec4 info = u_light_depth[i];
  if (info.y > 0.5) {
    float spread = 0.38;
    float delta = depth - info.x;
    float proximity = exp(-(delta * delta) / (2.0 * spread * spread));
    return clamp(0.3 + 0.7 * proximity, 0.0, 1.0);
  }
  return clamp(0.38 + 0.62 * depth, 0.0, 1.0);
}

void main() {
  float depth = clamp(texture(u_depth, v_uv).r, 0.0, 1.0);

  // Plate parallax: nearer depth moves against the virtual camera.
  // Depth is sampled unshifted, so edges smear a little where layers
  // meet — keep the offset small and it reads as a camera, not a warp.
  vec2 plate_uv = v_uv + (depth - 0.5) * u_parallax;
  vec3 color = texture(u_plate, plate_uv).rgb * u_ambient;

  for (int i = 0; i < MAX_LIGHTS; i++) {
    if (i >= u_light_count) break;
    vec4 gel = u_light_color[i];
    if (gel.a <= 0.0) continue;

    // Shadow offset: the pattern sits displaced by depth along the
    // cast direction, so sample the shape at the point minus that.
    vec2 offset = u_light_cast[i] * ((depth - 0.5) * u_light_depth[i].z);
    float shape = shape_mask(v_uv - offset, i);
    if (shape <= 0.0) continue;

    float amount = shape * depth_response(depth, i) * gel.a;
    vec3 contribution = clamp(gel.rgb * clamp(amount, 0.0, 2.0), 0.0, 1.0);
    color = 1.0 - (1.0 - color) * (1.0 - contribution);
  }

  out_color = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('SilhouetteRenderer: could not create a shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'unknown shader error';
    gl.deleteShader(shader);
    throw new Error(`SilhouetteRenderer: shader failed to compile: ${log}`);
  }
  return shader;
}

function parallaxVector(value: RendererOptions['parallax'] | unknown): {
  x: number;
  y: number;
} {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { x: value, y: 0 };
  }
  if (typeof value === 'object' && value !== null) {
    const bag = value as Record<string, unknown>;
    return {
      x: typeof bag.x === 'number' ? bag.x : 0,
      y: typeof bag.y === 'number' ? bag.y : 0,
    };
  }
  return { x: 0, y: 0 };
}

/**
 * Renders a rig over a plate. One instance per canvas:
 *
 *   const renderer = new SilhouetteRenderer(canvas);
 *   renderer.setPlate(image);
 *   renderer.setDepth(await provider.estimateMap(image));
 *   renderer.render(rig, timeSeconds);
 *
 * Throws WebGL2UnavailableError if the canvas cannot provide WebGL2 —
 * catch it and fall back to compositePixel, or tell the user plainly.
 */
export class SilhouetteRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly plateTexture: WebGLTexture;
  private readonly depthTexture: WebGLTexture;
  private readonly goboTexture: WebGLTexture;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private readonly defaultParallax: { x: number; y: number };

  private plateWidth = 0;
  private plateHeight = 0;
  private hasExplicitGobo = false;
  private goboText: string | null = null;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, options: RendererOptions = {}) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: options.preserveDrawingBuffer ?? false,
    });
    if (!gl) throw new WebGL2UnavailableError();
    this.gl = gl;
    this.defaultParallax = parallaxVector(options.parallax);

    const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!program)
      throw new Error('SilhouetteRenderer: could not create a program');
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? 'unknown link error';
      gl.deleteProgram(program);
      throw new Error(`SilhouetteRenderer: program failed to link: ${log}`);
    }
    this.program = program;

    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    if (!vao || !buffer)
      throw new Error('SilhouetteRenderer: could not create geometry');
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    // One oversized triangle covers the frame; no index buffer, no quad seam.
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.deleteBuffer(buffer);
    this.vao = vao;

    this.plateTexture = this.makeTexture();
    this.depthTexture = this.makeTexture();
    this.goboTexture = this.makeTexture();
    // Sensible empties: a dark plate, mid depth, open gobo. Rendering
    // before setPlate shows the rig on near-black instead of crashing.
    this.uploadPixels(
      this.plateTexture,
      1,
      1,
      new Uint8Array([16, 16, 18, 255]),
    );
    this.uploadDepthBytes(new Uint8Array([128]), 1, 1);
    this.uploadPixels(
      this.goboTexture,
      1,
      1,
      new Uint8Array([255, 255, 255, 255]),
    );

    for (const name of [
      'u_plate',
      'u_depth',
      'u_gobo',
      'u_light_count',
      'u_ambient',
      'u_parallax',
      'u_light_pos',
      'u_light_color',
      'u_light_params',
      'u_light_depth',
      'u_light_cast',
    ]) {
      this.uniforms.set(name, gl.getUniformLocation(program, name));
    }
  }

  /** Whether WebGL2 exists at all in this environment. */
  static isSupported(): boolean {
    return typeof WebGL2RenderingContext !== 'undefined';
  }

  get width(): number {
    return this.canvas.width;
  }

  get height(): number {
    return this.canvas.height;
  }

  /** Size of the current plate in pixels, 0 until setPlate. */
  get plateSize(): { width: number; height: number } {
    return { width: this.plateWidth, height: this.plateHeight };
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  private assertAlive(): void {
    if (this.disposed)
      throw new Error('SilhouetteRenderer: used after dispose()');
  }

  private makeTexture(): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture();
    if (!texture)
      throw new Error('SilhouetteRenderer: could not create a texture');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return texture;
  }

  private uploadPixels(
    texture: WebGLTexture,
    width: number,
    height: number,
    rgba: Uint8Array,
  ): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      width,
      height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      rgba,
    );
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private uploadSource(texture: WebGLTexture, source: TexImageSource): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private uploadDepthBytes(
    bytes: Uint8Array,
    width: number,
    height: number,
  ): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.depthTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    // R8: 8 bits of depth is plenty for a lighting response, and unlike
    // float textures it filters linearly everywhere.
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      width,
      height,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      bytes,
    );
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /**
   * The footage being lit: an image, canvas, bitmap or video frame.
   * Call again per frame for video; the texture is re-uploaded whole.
   */
  setPlate(image: TexImageSource): void {
    this.assertAlive();
    const bag = image as unknown as Record<string, unknown>;
    this.plateWidth =
      typeof bag.naturalWidth === 'number' && bag.naturalWidth > 0
        ? bag.naturalWidth
        : typeof bag.displayWidth === 'number'
          ? bag.displayWidth
          : typeof bag.width === 'number'
            ? bag.width
            : 0;
    this.plateHeight =
      typeof bag.naturalHeight === 'number' && bag.naturalHeight > 0
        ? bag.naturalHeight
        : typeof bag.displayHeight === 'number'
          ? bag.displayHeight
          : typeof bag.height === 'number'
            ? bag.height
            : 0;
    this.uploadSource(this.plateTexture, image);
  }

  /**
   * The depth map, 0 = back wall, 1 = closest to camera, row-major
   * from the top-left — exactly what a DepthProvider returns. Accepts
   * a DepthMap or bare data with its dimensions. Stored at 8 bits;
   * the lighting response cannot tell, and neither can you.
   */
  setDepth(map: DepthMap): void;
  setDepth(data: Float32Array, width: number, height: number): void;
  setDepth(
    mapOrData: DepthMap | Float32Array,
    width?: number,
    height?: number,
  ): void {
    this.assertAlive();
    const isMap = !(mapOrData instanceof Float32Array);
    const data = isMap ? mapOrData.data : mapOrData;
    const w = isMap ? mapOrData.width : (width ?? 0);
    const h = isMap ? mapOrData.height : (height ?? 0);
    if (!(w > 0) || !(h > 0) || data.length < w * h) {
      throw new Error(`SilhouetteRenderer.setDepth: bad depth size ${w}x${h}`);
    }
    const bytes = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i += 1) {
      bytes[i] = Math.round(clamp01(data[i] ?? 0) * 255);
    }
    this.uploadDepthBytes(bytes, w, h);
  }

  /**
   * An explicit gobo texture for projection lights: bright, opaque
   * areas let light through. Overrides any projected text until
   * cleared with setGobo(null). One gobo texture serves the whole rig;
   * if several projections carry different text, the first one's text
   * is what gets thrown — a real projector has one slide in it too.
   */
  setGobo(source: TexImageSource | null): void {
    this.assertAlive();
    if (source === null) {
      this.hasExplicitGobo = false;
      this.goboText = null;
      this.uploadPixels(
        this.goboTexture,
        1,
        1,
        new Uint8Array([255, 255, 255, 255]),
      );
      return;
    }
    this.hasExplicitGobo = true;
    this.uploadSource(this.goboTexture, source);
  }

  /** Render projected text to the gobo texture, cached by the string. */
  private ensureTextGobo(text: string): boolean {
    if (this.hasExplicitGobo) return true;
    if (this.goboText === text) return true;
    if (typeof document === 'undefined') return false;

    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Shrink to fit one line; type you can almost read is lighting.
    let size = 300;
    const font = (px: number): string =>
      `600 ${px}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
    ctx.font = font(size);
    while (size > 24 && ctx.measureText(text).width > canvas.width * 0.92) {
      size -= 12;
      ctx.font = font(size);
    }
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
    this.uploadSource(this.goboTexture, canvas);
    this.goboText = text;
    return true;
  }

  /**
   * Size the drawing buffer. With no arguments, matches the canvas's
   * displayed size at the device pixel ratio (capped at 2 — beyond
   * that you are lighting pixels nobody can see). Returns the size.
   */
  resize(width?: number, height?: number): { width: number; height: number } {
    this.assertAlive();
    if (width !== undefined && height !== undefined) {
      this.canvas.width = Math.max(1, Math.floor(width));
      this.canvas.height = Math.max(1, Math.floor(height));
    } else {
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
      const w = this.canvas.clientWidth || this.canvas.width;
      const h = this.canvas.clientHeight || this.canvas.height;
      this.canvas.width = Math.max(1, Math.round(w * dpr));
      this.canvas.height = Math.max(1, Math.round(h * dpr));
    }
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    return { width: this.canvas.width, height: this.canvas.height };
  }

  /**
   * Draw the rig over the plate at `time` seconds. Keyframed moves
   * belong to rig.ts: sample the preset at t (sampleRig) and hand the
   * resulting rig here. `time` additionally drives a light's optional
   * built-in sweep (sun drift, headlight crossing) for rigs that carry
   * one, so scrubbing either way is free: render at any t, any order.
   */
  render(rig: Rig | readonly Light[], time = 0): void {
    this.assertAlive();
    const gl = this.gl;
    const lights = normalizeRig(rig);

    // Projected text: first projection with words in it loads the slide.
    let goboReady = this.hasExplicitGobo;
    if (!goboReady) {
      const projection = lights.find(
        (l) => l.kind === 'projection' && l.text !== null,
      );
      if (projection?.text) goboReady = this.ensureTextGobo(projection.text);
    }

    const pos = new Float32Array(MAX_LIGHTS * 4);
    const color = new Float32Array(MAX_LIGHTS * 4);
    const params = new Float32Array(MAX_LIGHTS * 4);
    const depthInfo = new Float32Array(MAX_LIGHTS * 4);
    const cast = new Float32Array(MAX_LIGHTS * 2);

    lights.forEach((light, i) => {
      const { x, y, presence } = lightPositionAt(light, time);
      pos.set([x, y, light.w, light.h], i * 4);
      color.set(
        [
          light.color[0],
          light.color[1],
          light.color[2],
          light.intensity * presence,
        ],
        i * 4,
      );
      params.set(
        [light.angle, light.softness, light.blinds, KIND_CODE[light.kind]],
        i * 4,
      );
      depthInfo.set(
        [
          light.focusDepth ?? 0,
          light.focusDepth === null ? 0 : 1,
          light.parallax,
          light.kind === 'projection' && goboReady ? 1 : 0,
        ],
        i * 4,
      );
      const dir = castDirection(light);
      cast.set([dir.x, dir.y], i * 2);
    });

    const rigBag = Array.isArray(rig)
      ? {}
      : (rig as unknown as Record<string, unknown>);
    const parallax =
      rigBag.parallax !== undefined
        ? parallaxVector(rigBag.parallax)
        : this.defaultParallax;
    const ambient = ambientOf(rig);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.plateTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.depthTexture);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.goboTexture);

    const loc = (name: string): WebGLUniformLocation | null =>
      this.uniforms.get(name) ?? null;
    gl.uniform1i(loc('u_plate'), 0);
    gl.uniform1i(loc('u_depth'), 1);
    gl.uniform1i(loc('u_gobo'), 2);
    gl.uniform1i(loc('u_light_count'), lights.length);
    gl.uniform3f(loc('u_ambient'), ambient[0], ambient[1], ambient[2]);
    gl.uniform2f(loc('u_parallax'), parallax.x, parallax.y);
    gl.uniform4fv(loc('u_light_pos'), pos);
    gl.uniform4fv(loc('u_light_color'), color);
    gl.uniform4fv(loc('u_light_params'), params);
    gl.uniform4fv(loc('u_light_depth'), depthInfo);
    gl.uniform2fv(loc('u_light_cast'), cast);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** Release GPU resources. The renderer cannot be used afterwards. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    gl.deleteTexture(this.plateTexture);
    gl.deleteTexture(this.depthTexture);
    gl.deleteTexture(this.goboTexture);
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    // Deliberately not losing the context: the canvas may be handed to
    // a fresh renderer, and a lost context cannot be un-lost reliably.
  }
}
