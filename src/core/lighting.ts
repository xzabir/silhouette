// The light maths: how much of a light lands at a point, how strongly a
// layer at a given depth answers it, and how the result blends over the
// plate. Pure functions, no DOM, no dependencies.
//
// This file is the CPU reference for the fragment shader in
// renderer.ts. The formulas and constants below are mirrored there
// line for line (rect signed distance, blinds wave, depth response,
// screen blend), so a pixel composited here matches the GPU to within
// texture filtering. If you change one, change the other.
//
// Conventions, shared with the rest of the project:
// - Frame coordinates are normalised: 0,0 top-left, 1,1 bottom-right.
// - Depth is normalised: 0 back wall, 1 closest to camera.
// - Colours here are [r, g, b] in 0..1. The Light contract carries
//   0..255 triples; normalizeLight converts once, at the edge.
//
// The honest part: this is 2.5D. A light is a shape in the frame plus a
// depth response. There is no geometry, no self-shadowing around a
// cheekbone, no bounce. Nearer layers catch more light (or layers near
// a light's focus plane do), the pattern shifts a little with depth so
// it parallaxes against the plate, and that difference is what sells
// the depth. Spill is a floor, not physics.

import type { Light, LightKind, LightSweep, Rig } from './types';

export type { LightKind };

/** How many lights the shader carries. Extra lights are ignored there. */
export const MAX_LIGHTS = 8;

export type Vec3 = readonly [number, number, number];

/** A light with every default resolved; what the maths actually reads. */
export interface NormalizedLight {
  readonly id: string | null;
  readonly kind: LightKind;
  /** Centre in normalised frame coordinates. */
  readonly x: number;
  readonly y: number;
  /** Size as fractions of the frame. */
  readonly w: number;
  readonly h: number;
  /** Tilt in radians. */
  readonly angle: number;
  /** Feather width on the shape's edge, normalised units. 0 is hard. */
  readonly softness: number;
  /** Venetian slats across a window/projection. 0 is open glass. */
  readonly blinds: number;
  /** Gel colour, 0..1 per channel. */
  readonly color: Vec3;
  /** Dimmer. 0 off, 1 full, above 1 overdrives toward white. */
  readonly intensity: number;
  /** Focus plane in depth, or null for "nearer catches more". */
  readonly focusDepth: number | null;
  /** How far the pattern shifts with depth (shadow/parallax), 0..~0.2. */
  readonly parallax: number;
  /** Projected text, for projection lights. Rendered to a texture. */
  readonly text: string | null;
  /** Optional CPU-side gobo mask sampler, u/v in 0..1 across the shape. */
  readonly gobo: ((u: number, v: number) => number) | null;
  readonly sweep: NormalizedSweep | null;
}

/** A LightSweep with every default resolved. */
export type NormalizedSweep = Readonly<Required<LightSweep>>;

export const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;

export const clamp01 = (v: number): number => clamp(v, 0, 1);

/** Smooth 0..1 ramp; the workhorse behind every soft edge. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// --- reading a rig -------------------------------------------------------
//
// Rigs arrive from the editor, from presets, from JSON someone saved
// last month. The contract is one Light shape (see types.ts);
// normalizeLight is the one place that forgives hand-edited variation
// on top of it (a hex colour, blinds: true, a missing size) so the
// maths below can stay strict and simple. Nothing else in the codebase
// should speak the forgiven spellings.

type Bag = Record<string, unknown>;

const asBag = (value: unknown): Bag =>
  typeof value === 'object' && value !== null ? (value as Bag) : {};

const num = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** Parse "#rgb", "#rrggbb", [r,g,b] (0..1 or 0..255) or {r,g,b}. */
export function parseColor(value: unknown, fallback: Vec3 = [1, 1, 1]): Vec3 {
  if (typeof value === 'string') {
    let hex = value.trim().replace(/^#/, '');
    if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
    if (/^[0-9a-fA-F]{6}$/.test(hex)) {
      return [
        parseInt(hex.slice(0, 2), 16) / 255,
        parseInt(hex.slice(2, 4), 16) / 255,
        parseInt(hex.slice(4, 6), 16) / 255,
      ];
    }
    return fallback;
  }
  if (Array.isArray(value)) {
    const rgb = [num(value[0], 0), num(value[1], 0), num(value[2], 0)];
    // A triple with any channel above 1 is a 0..255 triple.
    const scale = rgb.some((c) => c > 1) ? 1 / 255 : 1;
    return [
      clamp01((rgb[0] ?? 0) * scale),
      clamp01((rgb[1] ?? 0) * scale),
      clamp01((rgb[2] ?? 0) * scale),
    ];
  }
  const bag = asBag(value);
  if ('r' in bag || 'g' in bag || 'b' in bag) {
    return parseColor([bag.r, bag.g, bag.b], fallback);
  }
  return fallback;
}

function parseKind(value: unknown): LightKind {
  switch (value) {
    case 'sun':
    case 'sunlight':
    case 'sun-patch':
      return 'sun';
    case 'headlights':
    case 'headlight':
    case 'car':
      return 'headlights';
    case 'projection':
    case 'gobo':
    case 'text':
      return 'projection';
    case 'spot':
    case 'practical':
      return 'sun';
    default:
      return 'window';
  }
}

function parseSweep(
  value: unknown,
  kind: LightKind,
  x: number,
  y: number,
): NormalizedSweep | null {
  if (value === undefined || value === null || value === false) return null;
  const bag = value === true ? {} : asBag(value);
  // Defaults are the two moves the tool is built around: headlights
  // cross the wall and leave (about two and a half seconds), sunlight
  // drifts slowly enough to feel rather than see.
  const headlights = kind === 'headlights';
  return {
    fromX: num(bag.fromX, headlights ? -0.25 : x - 0.18),
    toX: num(bag.toX, headlights ? 1.25 : x + 0.18),
    fromY: num(bag.fromY, y),
    toY: num(bag.toY, y),
    duration: Math.max(0.01, num(bag.duration, headlights ? 2.5 : 24)),
    delay: Math.max(0, num(bag.delay, 0)),
    pingPong: typeof bag.pingPong === 'boolean' ? bag.pingPong : !headlights,
  };
}

/** Resolve a rig light into the strict shape the maths reads. */
export function normalizeLight(light: Light): NormalizedLight {
  const bag = asBag(light);
  const kind = parseKind(bag.kind ?? bag.type);
  const x = num(bag.x, 0.5);
  const y = num(bag.y, 0.5);
  const blindsRaw = bag.blinds;
  const focusRaw = bag.focusDepth ?? bag.depth;
  const goboRaw = bag.gobo;

  const rawColor = bag.color ?? bag.colour;
  return {
    id: typeof bag.id === 'string' ? bag.id : null,
    kind,
    x,
    y,
    w: Math.max(0, num(bag.w ?? bag.width, kind === 'headlights' ? 0.9 : 0.45)),
    h: Math.max(
      0,
      num(bag.h ?? bag.height, kind === 'headlights' ? 0.45 : 0.65),
    ),
    angle: num(bag.angle, 0),
    softness: Math.max(0, num(bag.softness, kind === 'window' ? 0.12 : 0.25)),
    blinds: blindsRaw === true ? 6 : Math.max(0, Math.floor(num(blindsRaw, 0))),
    // The contract colour is a 0..255 triple; a hex string in a
    // hand-edited file is forgiven, but an array is never read as 0..1.
    color: Array.isArray(rawColor)
      ? [
          clamp01(num(rawColor[0], 0) / 255),
          clamp01(num(rawColor[1], 0) / 255),
          clamp01(num(rawColor[2], 0) / 255),
        ]
      : parseColor(rawColor),
    intensity: clamp(num(bag.intensity ?? bag.opacity, 1), 0, 2),
    focusDepth:
      typeof focusRaw === 'number' && Number.isFinite(focusRaw)
        ? clamp01(focusRaw)
        : null,
    parallax: clamp(num(bag.parallax, 0.06), 0, 0.25),
    text: typeof bag.text === 'string' && bag.text !== '' ? bag.text : null,
    gobo:
      typeof goboRaw === 'function'
        ? (goboRaw as (u: number, v: number) => number)
        : null,
    sweep: parseSweep(bag.sweep, kind, x, y),
  };
}

/** The lights of a rig (or a bare array), normalised and capped. */
export function normalizeRig(rig: Rig | readonly Light[]): NormalizedLight[] {
  const lights = Array.isArray(rig)
    ? rig
    : (asBag(rig).lights as readonly Light[] | undefined);
  return (lights ?? []).slice(0, MAX_LIGHTS).map(normalizeLight);
}

/** Ambient of a rig as an RGB multiplier on the plate. 1 = untouched. */
export function ambientOf(rig: Rig | readonly Light[]): Vec3 {
  if (Array.isArray(rig)) return [1, 1, 1];
  const ambient = asBag(rig).ambient;
  if (typeof ambient === 'number') {
    const level = clamp(ambient, 0, 2);
    return [level, level, level];
  }
  if (ambient === undefined || ambient === null) return [1, 1, 1];
  // A colour ambient is a tint at full level, e.g. a cool room tone.
  return parseColor(ambient, [1, 1, 1]);
}

// --- animation -----------------------------------------------------------

/**
 * Where a light's centre is at time `t` (seconds), and how present it
 * is. Animated moves are evaluated here, on the CPU, and handed to the
 * shader as uniforms — so the GPU and this reference can never disagree
 * about where the sun is. A light with no sweep sits still at full
 * presence. Headlights fade in and out at the ends of their crossing;
 * a ping-ponging sun eases at each turn instead of snapping back.
 */
export function lightPositionAt(
  light: NormalizedLight,
  time: number,
): { x: number; y: number; presence: number } {
  const sweep = light.sweep;
  if (!sweep) return { x: light.x, y: light.y, presence: 1 };

  const elapsed = Math.max(0, time - sweep.delay);
  let progress = elapsed / sweep.duration;
  if (sweep.pingPong) {
    const cycle = progress % 2;
    progress = cycle <= 1 ? cycle : 2 - cycle;
    // Ease the turnarounds; the middle of the drift stays near-linear.
    progress = progress * progress * (3 - 2 * progress);
    return {
      x: sweep.fromX + (sweep.toX - sweep.fromX) * progress,
      y: sweep.fromY + (sweep.toY - sweep.fromY) * progress,
      presence: time < sweep.delay ? 0 : 1,
    };
  }

  progress = clamp01(progress);
  const presence =
    time < sweep.delay
      ? 0
      : smoothstep(0, 0.18, progress) * (1 - smoothstep(0.82, 1, progress));
  return {
    x: sweep.fromX + (sweep.toX - sweep.fromX) * progress,
    y: sweep.fromY + (sweep.toY - sweep.fromY) * progress,
    presence,
  };
}

// --- shape masks ---------------------------------------------------------

/**
 * Radial falloff: 1 well inside `radius`, feathering to 0 across
 * `softness` centred on the radius. The disc behind sun patches, point
 * lights and each headlight lobe.
 */
export function radialFalloff(
  distance: number,
  radius: number,
  softness = 0.1,
): number {
  if (!(radius > 0)) return 0;
  if (softness <= 0) return distance <= radius ? 1 : 0;
  return 1 - smoothstep(radius - softness / 2, radius + softness / 2, distance);
}

/**
 * Venetian blinds: how much light gets through at `t`, where t runs
 * 0..1 across the window's height. A bright band sits through the
 * middle and the slats never quite reach black — blinds leak, and the
 * 0.08 floor is that leak. 0 slats is open glass.
 */
export function blindsMask(t: number, slats: number): number {
  if (!(slats > 0)) return 1;
  const wave = 0.5 + 0.5 * Math.cos((t - 0.5) * slats * Math.PI * 2);
  return 0.08 + 0.92 * Math.pow(wave, 1.6);
}

/**
 * A gobo (projected shape or text) sampled at u/v across the light,
 * 0..1. Outside the shape there is no light; the border feathers over
 * `feather` so projected type melts at the edges the way a real
 * projector's does. With no mask supplied the gobo is open — a plain
 * rectangle of light. The renderer supplies the same mask as a texture.
 */
export function goboMask(
  u: number,
  v: number,
  mask?: ((u: number, v: number) => number) | null,
  feather = 0.04,
): number {
  if (u < 0 || u > 1 || v < 0 || v > 1) return 0;
  const border =
    smoothstep(0, feather, u) *
    (1 - smoothstep(1 - feather, 1, u)) *
    smoothstep(0, feather, v) *
    (1 - smoothstep(1 - feather, 1, v));
  const shape = mask ? clamp01(mask(u, v)) : 1;
  return border * shape;
}

/** Point in the light's own frame: origin at centre, axes unrotated. */
function toLocal(
  x: number,
  y: number,
  cx: number,
  cy: number,
  angle: number,
): { lx: number; ly: number } {
  const dx = x - cx;
  const dy = y - cy;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { lx: dx * cos + dy * sin, ly: -dx * sin + dy * cos };
}

/**
 * The shape of a light at a frame point, 0..1, before depth and
 * intensity: a feathered rectangle (window/projection, cut by blinds
 * and gobo), an elliptical patch (sun/point), or twin lobes with a
 * faint wash between them (headlights). `cx`/`cy` override the centre,
 * which is how sweeps and depth shadow offsets move the shape without
 * mutating the light.
 */
export function shapeMask(
  x: number,
  y: number,
  light: NormalizedLight,
  cx: number = light.x,
  cy: number = light.y,
): number {
  if (!(light.w > 0) || !(light.h > 0)) return 0;
  const { lx, ly } = toLocal(x, y, cx, cy, light.angle);

  switch (light.kind) {
    case 'sun': {
      // Elliptical distance: 1 on the rim of the patch.
      const d = Math.hypot(lx / (light.w / 2), ly / (light.h / 2));
      return radialFalloff(d, 1, light.softness / Math.max(light.w, light.h));
    }
    case 'headlights': {
      // Two lobes side by side, each a soft ellipse, plus a weak wide
      // wash so the wall between them is lit but never as bright.
      const separation = light.w * 0.5;
      const lobe = (offset: number): number => {
        const d = Math.hypot(
          (lx - offset) / (light.w * 0.2),
          ly / (light.h / 2),
        );
        return radialFalloff(d, 1, light.softness / Math.max(light.w, light.h));
      };
      const washD = Math.hypot(lx / (light.w / 2), ly / (light.h / 2));
      const wash =
        0.28 *
        radialFalloff(washD, 1, light.softness / Math.max(light.w, light.h));
      const left = lobe(-separation / 2);
      const right = lobe(separation / 2);
      // Screen-combine so overlapping lobes brighten without clipping.
      return clamp01(1 - (1 - left) * (1 - right) * (1 - wash));
    }
    case 'window':
    case 'projection':
    default: {
      // Signed distance to the rectangle: negative inside.
      const qx = Math.abs(lx) - light.w / 2;
      const qy = Math.abs(ly) - light.h / 2;
      const dist =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
        Math.min(Math.max(qx, qy), 0);
      let mask =
        light.softness <= 0
          ? dist <= 0
            ? 1
            : 0
          : 1 - smoothstep(-light.softness / 2, light.softness / 2, dist);
      if (mask <= 0) return 0;
      if (light.blinds > 0) {
        mask *= blindsMask(ly / light.h + 0.5, light.blinds);
      }
      if (light.kind === 'projection') {
        mask *= goboMask(lx / light.w + 0.5, ly / light.h + 0.5, light.gobo);
      }
      return clamp01(mask);
    }
  }
}

/**
 * How much of a light reaches a point, 0..1.
 *
 * Two forms: `lightFalloff(x, y, light)` is the shape mask above (the
 * direct descendant of v0.1's windowLightAt, now for every light kind);
 * `lightFalloff(distance, radius, softness)` is the bare radial
 * falloff the elliptical shapes are built from.
 */
export function lightFalloff(
  x: number,
  y: number,
  light: NormalizedLight,
): number;
export function lightFalloff(
  distance: number,
  radius: number,
  softness?: number,
): number;
export function lightFalloff(
  a: number,
  b: number,
  c: NormalizedLight | number = 0.1,
): number {
  if (typeof c === 'object') return shapeMask(a, b, c);
  return radialFalloff(a, b, c);
}

// --- depth ---------------------------------------------------------------

/**
 * How strongly a layer at `depth` answers a light, 0..1.
 *
 * With no focus plane, nearer layers catch more and the back wall keeps
 * a floor of spill — the same window reads brighter across a face than
 * on the wall behind it, and that difference sells the depth. With a
 * focus plane (a projection focussed on clothing, headlights focussed
 * on the wall behind the subject), layers near that plane answer most
 * and the rest fall away either side, keeping the same spill floor.
 */
export function depthResponse(depth: number, light: NormalizedLight): number {
  const d = clamp01(depth);
  if (light.focusDepth !== null) {
    const spread = 0.38;
    const delta = d - light.focusDepth;
    const proximity = Math.exp(-(delta * delta) / (2 * spread * spread));
    return clamp01(0.3 + 0.7 * proximity);
  }
  return clamp01(0.38 + 0.62 * d);
}

/** Alias kept for readers coming from v0.1's depthFalloff. */
export const depthFalloff = depthResponse;

/**
 * Where a light's pattern shifts for a surface at `depth`, in frame
 * units. Light rakes across a room at an angle, so the window shape on
 * a near subject sits displaced from the same shape on the far wall —
 * that displacement is the cheapest shadow cue 2.5D has. The cast
 * direction runs from the light's centre toward frame centre (a window
 * camera-left throws its pattern right and down); a centred light casts
 * down-right. Depth 0.5 is the reference plane and does not move.
 */
/** Unit direction a light casts its pattern: centre toward frame centre. */
export function castDirection(light: NormalizedLight): {
  x: number;
  y: number;
} {
  const dx = 0.5 - light.x;
  const dy = 0.5 - light.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-4) return { x: 0.55, y: 0.84 };
  return { x: dx / length, y: dy / length };
}

export function shadowOffset(
  depth: number,
  light: NormalizedLight,
): { x: number; y: number } {
  const dir = castDirection(light);
  const shift = (clamp01(depth) - 0.5) * light.parallax;
  return { x: dir.x * shift, y: dir.y * shift };
}

// --- compositing ---------------------------------------------------------

/**
 * Screen-blend coloured light over a pixel: light only ever brightens,
 * lifts shadows toward the gel colour, and never pushes a channel past
 * white. `amount` is shape × depth × intensity; above 1 it overdrives
 * toward white like a blown-out practical.
 */
export function screenBlend(base: Vec3, color: Vec3, amount: number): Vec3 {
  const k = clamp(amount, 0, 2);
  return [
    1 - (1 - clamp01(base[0])) * (1 - clamp01(color[0] * k)),
    1 - (1 - clamp01(base[1])) * (1 - clamp01(color[1] * k)),
    1 - (1 - clamp01(base[2])) * (1 - clamp01(color[2] * k)),
  ];
}

/**
 * Composite one pixel: ambient first, then every light screened over
 * the plate in rig order. This is the shader, on the CPU — same shape
 * masks, same depth response, same shadow offset, same blend.
 *
 * `base` is [r, g, b] in 0..1 (a 0..255 triple is detected and
 * answered in kind). `lights` is a rig or a bare light array.
 * `ambient` is a level (1 leaves the plate alone, lower is a dimmer
 * room for the lights to work against) or an RGB tint. The point being
 * lit is (x, y) in normalised frame coordinates, defaulting to frame
 * centre; `time` in seconds drives sweeps.
 */
export function compositePixel(
  base: Vec3,
  depth: number,
  lights: Rig | readonly Light[],
  ambient?: number | Vec3,
  x = 0.5,
  y = 0.5,
  time = 0,
): Vec3 {
  const scale255 = base.some((c) => c > 1);
  const plate: Vec3 = scale255
    ? [clamp01(base[0] / 255), clamp01(base[1] / 255), clamp01(base[2] / 255)]
    : [clamp01(base[0]), clamp01(base[1]), clamp01(base[2])];

  const ambientRgb: Vec3 =
    ambient === undefined
      ? ambientOf(lights)
      : typeof ambient === 'number'
        ? [clamp(ambient, 0, 2), clamp(ambient, 0, 2), clamp(ambient, 0, 2)]
        : parseColor(ambient, [1, 1, 1]);

  let out: Vec3 = [
    clamp01(plate[0] * ambientRgb[0]),
    clamp01(plate[1] * ambientRgb[1]),
    clamp01(plate[2] * ambientRgb[2]),
  ];

  for (const light of normalizeRig(lights)) {
    const { x: cx, y: cy, presence } = lightPositionAt(light, time);
    if (presence <= 0 || light.intensity <= 0) continue;
    const offset = shadowOffset(depth, light);
    // The pattern sits displaced by the offset, so sample the shape at
    // the point minus the displacement.
    const shape = shapeMask(x - offset.x, y - offset.y, light, cx, cy);
    if (shape <= 0) continue;
    const amount =
      shape * depthResponse(depth, light) * light.intensity * presence;
    out = screenBlend(out, light.color, amount);
  }

  return scale255 ? [out[0] * 255, out[1] * 255, out[2] * 255] : out;
}
