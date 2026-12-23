// Depth for Silhouette: where things sit between the back wall and the
// camera, as a single float per pixel.
//
// Depth is normalised everywhere in this project: 0 is the back wall,
// 1 is closest to camera. A depth map is row-major, top row first, the
// same order as ImageData, so it lines up with the plate pixel for pixel.
//
// The honest part: nothing in this file measures geometry. The bundled
// provider is a pseudo-depth heuristic (see LayeredDepthProvider) that
// is good enough to make a window of light land harder on a subject than
// on the wall behind them. The DepthProvider interface is the seam where
// a real monocular depth model plugs in later; the lights, the shader
// and the controls do not care where the numbers came from.

/** Anything the bundled provider can read pixels from. */
export type DepthSource =
  | ImageData
  | HTMLCanvasElement
  | HTMLImageElement
  | ImageBitmap
  | {
      readonly width: number;
      readonly height: number;
      readonly data: Uint8ClampedArray;
    };

/** A depth map with its dimensions attached. `data` is row-major. */
export interface DepthMap {
  readonly data: Float32Array;
  readonly width: number;
  readonly height: number;
}

/**
 * Something that can turn a plate into a depth map.
 *
 * `estimate` resolves to width*height floats in 0..1 (0 = back wall,
 * 1 = closest to camera), row-major from the top-left. The dimensions
 * are the source's; callers that need them kept with the data should
 * prefer a provider that also offers `estimateMap`, as the bundled one
 * does.
 */
export interface DepthProvider {
  estimate(image: DepthSource): Promise<Float32Array>;
}

export interface LayeredDepthOptions {
  /**
   * How many pseudo-depth layers to quantise toward — wall, set,
   * subject, foreground is 4. 0 or 1 disables quantising and keeps the
   * smooth field. Default 4.
   */
  readonly layers?: number;
  /** Weight of luminance in the raw field, 0..1. Default 0.55. */
  readonly luminanceWeight?: number;
  /** Weight of the vertical (ground-plane) gradient, 0..1. Default 0.45. */
  readonly verticalWeight?: number;
  /**
   * Box-blur radius in pixels, applied before quantising so layer edges
   * follow shapes instead of sensor noise. Default: ~0.6% of the width,
   * at least 1.
   */
  readonly blurRadius?: number;
  /**
   * Flip the result. For plates where the bright, low part of frame is
   * the background (a lit cyclorama behind a dark subject, say).
   */
  readonly invert?: boolean;
}

const clamp01 = (v: number): number =>
  Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;

/**
 * Pseudo-depth from raw RGBA pixels. Pure and synchronous, so it can be
 * tested (and run in a worker) without a DOM.
 *
 * Two cues, both crude and both usually right for an interview frame:
 *
 * - Luminance: the lit subject is generally brighter than the wall
 *   behind them, so brighter reads nearer. A bright window in shot will
 *   read as foreground. That is the known failure mode, and `invert`
 *   plus hand-painted layers are the answer, not more cleverness here.
 * - Vertical gradient: lower in frame is nearer, the ground-plane cue
 *   every painter uses. It stops a dark jacket from sinking into the
 *   wall and gives the floor somewhere to be.
 *
 * The field is blurred, then pulled part-way toward a small number of
 * discrete layers. Fully quantised depth bands visibly when light moves
 * across it; fully smooth depth looks like fog. Part-way reads as
 * layers with soft edges, which is what the drawn scene in the demo
 * does by hand.
 */
export function pseudoDepthFromPixels(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  options: LayeredDepthOptions = {},
): Float32Array {
  if (!(width > 0) || !(height > 0)) {
    throw new Error(`pseudoDepthFromPixels: bad size ${width}x${height}`);
  }
  if (pixels.length < width * height * 4) {
    throw new Error(
      `pseudoDepthFromPixels: expected ${width * height * 4} bytes, got ${pixels.length}`,
    );
  }

  const lumW = clamp01(options.luminanceWeight ?? 0.55);
  const vertW = clamp01(options.verticalWeight ?? 0.45);
  const total = lumW + vertW || 1;

  const raw = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    // 0 at the top of frame (far), 1 at the bottom (near).
    const vertical = height === 1 ? 0.5 : y / (height - 1);
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const r = (pixels[i] ?? 0) / 255;
      const g = (pixels[i + 1] ?? 0) / 255;
      const b = (pixels[i + 2] ?? 0) / 255;
      // Rec. 709 luma, the same weights the shader would use.
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      raw[y * width + x] = (lumW * luminance + vertW * vertical) / total;
    }
  }

  const radius = options.blurRadius ?? Math.max(1, Math.round(width * 0.006));
  const blurred = radius > 0 ? boxBlurDepth(raw, width, height, radius) : raw;

  const layers = Math.floor(options.layers ?? 4);
  const out = new Float32Array(width * height);
  for (let i = 0; i < blurred.length; i += 1) {
    const v = blurred[i] ?? 0;
    let depth = v;
    if (layers > 1) {
      // Layer centres spread across the range; keep 35% of the smooth
      // field so edges feather instead of stepping.
      const step = 1 / (layers - 1);
      const centre = Math.round(v / step) * step;
      depth = 0.65 * centre + 0.35 * v;
    }
    out[i] = clamp01(options.invert ? 1 - depth : depth);
  }
  return out;
}

/**
 * Separable box blur over a depth field, edges clamped. Two passes
 * (horizontal, vertical) with a sliding window, so cost is linear in
 * pixels whatever the radius.
 */
export function boxBlurDepth(
  data: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const r = Math.max(0, Math.floor(radius));
  if (r === 0 || width === 0 || height === 0) return new Float32Array(data);

  const tmp = new Float32Array(width * height);
  const out = new Float32Array(width * height);

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let sum = 0;
    for (let x = -r; x <= r; x += 1) {
      sum += data[row + Math.min(width - 1, Math.max(0, x))] ?? 0;
    }
    for (let x = 0; x < width; x += 1) {
      tmp[row + x] = sum / (2 * r + 1);
      const leaving = data[row + Math.max(0, x - r)] ?? 0;
      const entering = data[row + Math.min(width - 1, x + r + 1)] ?? 0;
      sum += entering - leaving;
    }
  }

  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    for (let y = -r; y <= r; y += 1) {
      sum += tmp[Math.min(height - 1, Math.max(0, y)) * width + x] ?? 0;
    }
    for (let y = 0; y < height; y += 1) {
      out[y * width + x] = sum / (2 * r + 1);
      const leaving = tmp[Math.max(0, y - r) * width + x] ?? 0;
      const entering = tmp[Math.min(height - 1, y + r + 1) * width + x] ?? 0;
      sum += entering - leaving;
    }
  }
  return out;
}

/** A depth map at one flat value — a single plate, no separation. */
export function flatDepth(
  width: number,
  height: number,
  value = 0.5,
): DepthMap {
  const data = new Float32Array(Math.max(0, width * height));
  data.fill(clamp01(value));
  return { data, width, height };
}

/**
 * Bilinear depth sample at normalised frame coordinates (0,0 top-left;
 * 1,1 bottom-right). Outside the frame the edge value holds, the way a
 * clamped texture behaves in the shader.
 */
export function depthAt(map: DepthMap, x: number, y: number): number;
export function depthAt(
  data: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number,
): number;
export function depthAt(
  mapOrData: DepthMap | Float32Array,
  widthOrX: number,
  heightOrY: number,
  maybeX?: number,
  maybeY?: number,
): number {
  const isMap = !(mapOrData instanceof Float32Array);
  const data = isMap ? mapOrData.data : mapOrData;
  const width = isMap ? mapOrData.width : widthOrX;
  const height = isMap ? mapOrData.height : heightOrY;
  const x = isMap ? widthOrX : (maybeX ?? 0);
  const y = isMap ? heightOrY : (maybeY ?? 0);
  if (width <= 0 || height <= 0 || data.length === 0) return 0;

  const fx = clamp01(x) * (width - 1);
  const fy = clamp01(y) * (height - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const top =
    (data[y0 * width + x0] ?? 0) * (1 - tx) + (data[y0 * width + x1] ?? 0) * tx;
  const bottom =
    (data[y1 * width + x0] ?? 0) * (1 - tx) + (data[y1 * width + x1] ?? 0) * tx;
  return clamp01(top * (1 - ty) + bottom * ty);
}

function isPixelSource(
  image: DepthSource,
): image is { width: number; height: number; data: Uint8ClampedArray } {
  return (
    typeof image === 'object' &&
    image !== null &&
    'data' in image &&
    image.data instanceof Uint8ClampedArray
  );
}

function readPixels(image: DepthSource): {
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
} {
  if (isPixelSource(image)) {
    return { pixels: image.data, width: image.width, height: image.height };
  }

  const width =
    'naturalWidth' in image && image.naturalWidth > 0
      ? image.naturalWidth
      : image.width;
  const height =
    'naturalHeight' in image && image.naturalHeight > 0
      ? image.naturalHeight
      : image.height;
  if (!(width > 0) || !(height > 0)) {
    throw new Error(
      'LayeredDepthProvider: source has no size yet (image not loaded?)',
    );
  }
  if (typeof document === 'undefined') {
    throw new Error(
      'LayeredDepthProvider: reading pixels from an image or canvas needs a DOM; ' +
        'pass ImageData (or {width, height, data}) outside the browser',
    );
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('LayeredDepthProvider: could not get a 2D context');
  ctx.drawImage(image as CanvasImageSource, 0, 0, width, height);
  const frame = ctx.getImageData(0, 0, width, height);
  return { pixels: frame.data, width, height };
}

/**
 * The bundled depth provider: layered pseudo-depth from luminance and
 * the vertical gradient, blurred and pulled toward a few discrete
 * layers. It separates a lit subject from a darker wall and a floor
 * from both, which is most of what the lighting needs. It does not know
 * what a face is, and a bright background will fool it — see the notes
 * on pseudoDepthFromPixels. Treat its output as a starting layering to
 * correct, not a measurement.
 */
export class LayeredDepthProvider implements DepthProvider {
  private readonly options: LayeredDepthOptions;

  constructor(options: LayeredDepthOptions = {}) {
    this.options = options;
  }

  async estimate(image: DepthSource): Promise<Float32Array> {
    return (await this.estimateMap(image)).data;
  }

  /** As `estimate`, but keeps the dimensions with the data. */
  async estimateMap(image: DepthSource): Promise<DepthMap> {
    const { pixels, width, height } = readPixels(image);
    const data = pseudoDepthFromPixels(pixels, width, height, this.options);
    return { data, width, height };
  }
}
