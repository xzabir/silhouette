// Building rigs, adding lights to them, and asking what a rig looks
// like at a given second.
//
// Everything here is pure and immutable: functions return new rigs
// and lights rather than mutating the ones they were handed, so a
// preset can be sampled, tweaked, and thrown away without the
// original noticing. No DOM, no rendering — the compositor asks
// these questions, it does not live here.

import type {
  Easing,
  Light,
  LightKeyframe,
  LightKind,
  RigPreset,
  Rig,
  Rgb,
} from './types';

const clamp = (value: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, value));

const finiteOr = (value: number, fallback: number): number =>
  Number.isFinite(value) ? value : fallback;

function clampColor(color: Rgb): Rgb {
  return [
    Math.round(clamp(finiteOr(color[0], 0), 0, 255)),
    Math.round(clamp(finiteOr(color[1], 0), 0, 255)),
    Math.round(clamp(finiteOr(color[2], 0), 0, 255)),
  ];
}

/**
 * Bring a light back inside the ranges the compositor can draw.
 * Position is deliberately left alone — a light off the edge of the
 * frame is a light on its way in.
 */
function normalise(light: Light): Light {
  const next: Light = {
    ...light,
    x: finiteOr(light.x, 0.5),
    y: finiteOr(light.y, 0.5),
    angle: finiteOr(light.angle, 0),
    width: Math.max(0.01, finiteOr(light.width, 0.4)),
    height: Math.max(0.01, finiteOr(light.height, 0.4)),
    intensity: Math.max(0, finiteOr(light.intensity, 0)),
    color: clampColor(light.color),
    softness: Math.max(0, finiteOr(light.softness, 0)),
  };
  if (light.blinds !== undefined) {
    next.blinds = Math.max(0, Math.round(finiteOr(light.blinds, 0)));
  }
  if (light.focusDepth !== undefined) {
    next.focusDepth = clamp(finiteOr(light.focusDepth, 0.5), 0, 1);
  }
  if (light.parallax !== undefined) {
    next.parallax = clamp(finiteOr(light.parallax, 0.06), 0, 0.25);
  }
  if (light.sweep !== undefined) {
    next.sweep = { ...light.sweep };
  }
  return next;
}

function cloneLight(light: Light): Light {
  return normalise({ ...light, color: [...light.color] });
}

/**
 * The starting point for each kind of light, before anyone touches a
 * slider. A window is tall and warm with slats in it; headlights are
 * wide, cool, and soft, because they are never in focus on the wall
 * they sweep.
 */
const KIND_DEFAULTS: Record<LightKind, Omit<Light, 'id' | 'kind'>> = {
  window: {
    x: 0.62,
    y: 0.42,
    angle: -0.12,
    width: 0.46,
    height: 0.72,
    intensity: 0.75,
    color: [255, 214, 170],
    softness: 0.18,
    blinds: 6,
  },
  sun: {
    x: 0.58,
    y: 0.4,
    angle: -0.35,
    width: 0.34,
    height: 0.44,
    intensity: 0.9,
    color: [255, 190, 120],
    softness: 0.08,
  },
  headlights: {
    x: 0.5,
    y: 0.58,
    angle: 0,
    width: 0.9,
    height: 0.3,
    intensity: 0.85,
    color: [190, 215, 255],
    softness: 0.4,
    // Focussed on the back wall by default, so the sweep passes
    // behind the subject instead of flattening their face.
    focusDepth: 0.12,
  },
  projection: {
    x: 0.5,
    y: 0.45,
    angle: -0.04,
    width: 0.55,
    height: 0.35,
    intensity: 0.8,
    color: [240, 240, 255],
    softness: 0.06,
    // Focussed near the subject: type lands on clothing, wall stays down.
    focusDepth: 0.8,
    text: 'silhouette',
  },
};

/**
 * Make one light of a kind, with any fields overridden.
 *
 * The id defaults to the kind (`window`, `sun`, …). `addLight`
 * renames on collision, so ids stay readable in a saved preset
 * instead of turning into uuids.
 */
export function createLight(
  kind: LightKind,
  overrides: Partial<Light> = {},
): Light {
  const defaults = KIND_DEFAULTS[kind];
  return normalise({
    ...defaults,
    color: [...defaults.color],
    ...overrides,
    id: overrides.id ?? kind,
    kind: overrides.kind ?? kind,
  });
}

/**
 * The rig you get before you have an opinion: one warm window with
 * blinds, late in the day. Ambient is a multiplier on the plate
 * (1 = untouched), so 0.85 keeps the shot readable where the window
 * does not reach and lets the light read as an event on top of it —
 * not a black room with a rectangle in it.
 */
export function defaultRig(): Rig {
  return {
    lights: [createLight('window')],
    ambient: 0.85,
  };
}

/**
 * Add a light to a rig and return the new rig; the old one is left
 * as it was. Pass a kind for that kind's defaults, a partial light
 * to override fields, or nothing for another window.
 *
 * If the new light's id is already taken in the rig it gets a
 * suffix — `window`, then `window-2`, `window-3` — so keyframes and
 * saved presets keep pointing at the light they meant.
 */
export function addLight(
  rig: Rig,
  light: LightKind | Partial<Light> = 'window',
): Rig {
  const partial: Partial<Light> =
    typeof light === 'string' ? { kind: light } : light;
  const created = createLight(partial.kind ?? 'window', partial);

  const taken = new Set(rig.lights.map((existing) => existing.id));
  let id = created.id;
  for (let n = 2; taken.has(id); n += 1) {
    id = `${created.id}-${n}`;
  }

  return {
    lights: [...rig.lights.map(cloneLight), { ...created, id }],
    ambient: clamp(finiteOr(rig.ambient, 0), 0, 1),
    ...(rig.parallax !== undefined ? { parallax: rig.parallax } : {}),
  };
}

// --- Sampling a rig over time -------------------------------------------

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Angles travel the short way round, not the long way through pi. */
function lerpAngle(a: number, b: number, t: number): number {
  const turn = Math.PI * 2;
  const delta = ((((b - a) % turn) + turn * 1.5) % turn) - Math.PI;
  return a + delta * t;
}

function applyEasing(easing: Easing | undefined, t: number): number {
  // A linear sweep reads as a graphic; an eased one reads as a car.
  return easing === 'easeInOut' ? t * t * (3 - 2 * t) : t;
}

/**
 * Blend two resolved states of the same light. Numbers and colour
 * interpolate; kind and text hold the earlier value until the later
 * keyframe arrives, because there is no halfway word.
 */
function blendLights(a: Light, b: Light, t: number): Light {
  const blended: Light = {
    id: a.id,
    kind: t < 1 ? a.kind : b.kind,
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    angle: lerpAngle(a.angle, b.angle, t),
    width: lerp(a.width, b.width, t),
    height: lerp(a.height, b.height, t),
    intensity: lerp(a.intensity, b.intensity, t),
    color: [
      lerp(a.color[0], b.color[0], t),
      lerp(a.color[1], b.color[1], t),
      lerp(a.color[2], b.color[2], t),
    ],
    softness: lerp(a.softness, b.softness, t),
  };

  if (a.blinds !== undefined || b.blinds !== undefined) {
    blended.blinds = Math.round(lerp(a.blinds ?? 0, b.blinds ?? 0, t));
  }
  if (a.focusDepth !== undefined || b.focusDepth !== undefined) {
    blended.focusDepth = lerp(a.focusDepth ?? 0.5, b.focusDepth ?? 0.5, t);
  }
  if (a.parallax !== undefined || b.parallax !== undefined) {
    blended.parallax = lerp(a.parallax ?? 0.06, b.parallax ?? 0.06, t);
  }
  const sweep = t < 1 ? a.sweep : b.sweep;
  if (sweep !== undefined) {
    blended.sweep = { ...sweep };
  }
  const text = t < 1 ? a.text : b.text;
  if (text !== undefined) {
    blended.text = text;
  }
  return normalise(blended);
}

/** Which light a keyframe belongs to; unnamed patches hit the first. */
function keyframeTarget(rig: Rig, keyframe: LightKeyframe): string | undefined {
  return keyframe.light.id ?? rig.lights[0]?.id;
}

function sampleLight(
  base: Light,
  keyframes: LightKeyframe[],
  time: number,
): Light {
  if (keyframes.length === 0) {
    return cloneLight(base);
  }

  // Resolve each patch over the base light, so a keyframe that only
  // moves x still has a full state to interpolate from.
  const states = keyframes.map((keyframe) => ({
    time: keyframe.time,
    easing: keyframe.easing,
    light: normalise({
      ...base,
      ...keyframe.light,
      id: base.id,
      color: keyframe.light.color ? [...keyframe.light.color] : [...base.color],
    }),
  }));

  const first = states[0];
  const last = states[states.length - 1];
  if (!first || !last) {
    return cloneLight(base);
  }
  // Outside the keyframed range the nearest state holds. A light
  // that should enter from darkness needs a keyframe saying so.
  if (time <= first.time) {
    return cloneLight(first.light);
  }
  if (time >= last.time) {
    return cloneLight(last.light);
  }

  for (let i = 0; i < states.length - 1; i += 1) {
    const from = states[i];
    const to = states[i + 1];
    if (!from || !to || time < from.time || time > to.time) {
      continue;
    }
    const span = to.time - from.time;
    const raw = span > 0 ? (time - from.time) / span : 1;
    return blendLights(from.light, to.light, applyEasing(from.easing, raw));
  }

  return cloneLight(last.light);
}

/**
 * What the rig looks like at `time` seconds.
 *
 * Keyframes are grouped by the light they name (see
 * `LightKeyframe`), sorted by time, and interpolated between;
 * before the first and after the last, the nearest state holds.
 * Lights with no keyframes pass through unchanged, and the input
 * rig is never mutated.
 */
export function sampleRig(
  rig: Rig,
  keyframes: LightKeyframe[],
  time: number,
): Rig {
  const at = finiteOr(time, 0);
  const byLight = new Map<string, LightKeyframe[]>();

  for (const keyframe of keyframes) {
    if (!Number.isFinite(keyframe.time)) {
      continue;
    }
    const target = keyframeTarget(rig, keyframe);
    if (target === undefined) {
      continue;
    }
    const group = byLight.get(target) ?? [];
    group.push(keyframe);
    byLight.set(target, group);
  }
  for (const group of byLight.values()) {
    group.sort((a, b) => a.time - b.time);
  }

  return {
    lights: rig.lights.map((light) =>
      sampleLight(light, byLight.get(light.id) ?? [], at),
    ),
    ambient: clamp(finiteOr(rig.ambient, 0), 0, 1),
    ...(rig.parallax !== undefined ? { parallax: rig.parallax } : {}),
  };
}

// --- Presets --------------------------------------------------------------

/**
 * Late sun through blinds, drifting slowly enough that the audience
 * feels it rather than sees it. Sixteen seconds of almost nothing
 * happening, which is the point.
 */
export function windowAfternoon(): RigPreset {
  const rig: Rig = {
    lights: [
      createLight('window', {
        x: 0.58,
        y: 0.42,
        angle: -0.16,
        width: 0.48,
        height: 0.74,
        intensity: 0.72,
        color: [255, 205, 150],
        softness: 0.16,
        blinds: 7,
      }),
    ],
    ambient: 0.8,
  };

  return {
    name: 'Window, afternoon',
    description: 'late sun through blinds, drifting',
    duration: 16,
    rig,
    keyframes: [
      {
        time: 0,
        easing: 'easeInOut',
        light: { id: 'window', x: 0.58, angle: -0.16, intensity: 0.72 },
      },
      {
        time: 16,
        light: { id: 'window', x: 0.66, angle: -0.1, intensity: 0.62 },
      },
    ],
  };
}

/**
 * A car passing outside a static interview: a wide, cool sweep
 * crosses the wall and leaves. Two and a half seconds, in and out,
 * peaking just past the middle. Put it under a line that turns.
 */
export function headlightsPass(): RigPreset {
  const rig: Rig = {
    lights: [
      createLight('headlights', {
        x: -0.45,
        y: 0.62,
        angle: -0.06,
        intensity: 0,
      }),
    ],
    ambient: 0.55,
  };

  const sweep: Array<Partial<Light> & { time: number }> = [
    { time: 0, x: -0.45, y: 0.62, angle: -0.06, intensity: 0 },
    { time: 0.6, x: 0.18, y: 0.58, angle: -0.03, intensity: 0.55 },
    { time: 1.25, x: 0.52, y: 0.55, angle: 0, intensity: 0.9 },
    { time: 1.9, x: 0.86, y: 0.58, angle: 0.03, intensity: 0.55 },
    { time: 2.5, x: 1.45, y: 0.62, angle: 0.06, intensity: 0 },
  ];

  return {
    name: 'Passing headlights',
    description: 'a car sweeps the wall behind the subject',
    duration: 2.5,
    rig,
    keyframes: sweep.map(({ time, ...light }) => ({
      time,
      easing: 'easeInOut' as const,
      light: { id: 'headlights', ...light },
    })),
  };
}

// --- Looks ------------------------------------------------------------------
//
// Full rigs for the studio's dimmer board: a key window, a sun patch,
// headlights waiting off-frame, and a practical. Each look gels and
// levels all four, so applying one never leaves a stray light from the
// last look burning in the corner. Ambient stays a plate multiplier —
// noir pulls the room down, Sunday morning barely touches it.

function studioRig(
  ambient: number,
  key: Partial<Light>,
  sun: Partial<Light>,
  practical: Partial<Light>,
): Rig {
  return {
    ambient,
    lights: [
      createLight('window', {
        id: 'key',
        x: 0.72,
        y: 0.42,
        width: 0.46,
        height: 0.66,
        focusDepth: 0.78,
        ...key,
      }),
      createLight('sun', {
        id: 'sun',
        x: 0.3,
        y: 0.44,
        width: 0.3,
        height: 0.44,
        focusDepth: 0.8,
        ...sun,
      }),
      createLight('headlights', {
        id: 'headlights',
        x: -0.25,
        y: 0.44,
        width: 0.58,
        height: 0.4,
        angle: -0.05,
        intensity: 0,
        softness: 0.24,
        color: [191, 217, 255],
      }),
      createLight('sun', {
        id: 'practical',
        x: 0.94,
        y: 0.56,
        width: 0.2,
        height: 0.3,
        angle: 0,
        softness: 0.3,
        focusDepth: 0.5,
        ...practical,
      }),
    ],
  };
}

function look(name: string, description: string, rig: Rig): RigPreset {
  return { name, description, duration: 8, rig, keyframes: [] };
}

/** Late sun, blinds half open. The opening look. */
export function goldenHour(): RigPreset {
  return look(
    'Golden hour',
    'late sun, blinds half open',
    studioRig(
      0.85,
      {
        angle: -0.19,
        intensity: 1.05,
        softness: 0.12,
        blinds: 7,
        color: [255, 179, 107],
      },
      { angle: -0.28, intensity: 0.6, softness: 0.07, color: [255, 217, 160] },
      { intensity: 0.25, color: [255, 201, 138] },
    ),
  );
}

/** Hard stripes, no mercy. The room pulled down so the slats act. */
export function noirBlinds(): RigPreset {
  return look(
    'Noir blinds',
    'hard stripes, no mercy',
    studioRig(
      0.45,
      {
        angle: -0.31,
        intensity: 1.25,
        softness: 0.025,
        blinds: 11,
        color: [232, 226, 212],
      },
      { intensity: 0 },
      { intensity: 0.12, color: [255, 201, 138] },
    ),
  );
}

/** A cool window and a quiet room; the practical keeps the warmth. */
export function moonlight(): RigPreset {
  return look(
    'Moonlight',
    'cool window, quiet room',
    studioRig(
      0.5,
      {
        angle: 0.1,
        intensity: 0.7,
        softness: 0.3,
        blinds: 0,
        color: [168, 196, 255],
      },
      { intensity: 0 },
      { intensity: 0.55, color: [255, 201, 138] },
    ),
  );
}

/** A sign outside the window, pink on the wall, cyan practical. */
export function neonPractical(): RigPreset {
  return look(
    'Neon practical',
    'sign outside, pink on the wall',
    studioRig(
      0.6,
      {
        angle: -0.1,
        intensity: 0.85,
        softness: 0.2,
        blinds: 5,
        color: [255, 122, 184],
      },
      { intensity: 0 },
      { intensity: 0.5, color: [122, 224, 255] },
    ),
  );
}

/** Soft stripes, tea going cold. Ambient barely touches the plate. */
export function sundayMorning(): RigPreset {
  return look(
    'Sunday morning',
    'soft stripes, tea going cold',
    studioRig(
      0.9,
      {
        angle: -0.07,
        intensity: 0.8,
        softness: 0.34,
        blinds: 6,
        color: [255, 227, 179],
      },
      { angle: -0.2, intensity: 0.45, softness: 0.18, color: [255, 240, 208] },
      { intensity: 0 },
    ),
  );
}

/**
 * Every bundled preset, in menu order: the studio looks first, then
 * the two keyframed moves. Callers get fresh rigs each access is not
 * guaranteed — treat these as starting points to sample or clone
 * (sampleRig and addLight never mutate their input).
 */
export const presets: RigPreset[] = [
  goldenHour(),
  noirBlinds(),
  moonlight(),
  neonPractical(),
  windowAfternoon(),
  headlightsPass(),
  sundayMorning(),
];
