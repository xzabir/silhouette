// Presets: a rig and its keyframes, as a JSON file you can keep.
//
// A preset is the lighting setup without the footage — the window you
// drew for one interview, saved so the next interview can start from it
// instead of from a blank frame. Coordinates are normalised, so the
// same preset survives a change of resolution.
//
// The file is an envelope around the rig, not the rig itself, so it can
// say what it is and which version wrote it. Inside the envelope the
// shapes are exactly the core contract (see ../core/types): a Light is
// width/height, an [r, g, b] triple in 0..255, a blinds slat count, an
// angle in radians, an optional focusDepth; a keyframe is a time in
// seconds and a `light` patch naming the light it moves. One shape,
// everywhere — a preset that parses here samples in sampleRig as-is.
//
//   {
//     "format": "silhouette-preset",
//     "version": 1,
//     "exportedAt": "2026-12-23T05:12:00.000Z",
//     "name": "Passing headlights",
//     "duration": 2.5,
//     "rig": {
//       "ambient": 0.55,
//       "lights": [
//         { "id": "headlights", "kind": "headlights", "x": -0.45, ... }
//       ]
//     },
//     "keyframes": [
//       { "time": 0, "easing": "easeInOut",
//         "light": { "id": "headlights", "x": -0.45, "intensity": 0 } }
//     ]
//   }
//
// Parsing validates the shape before anything downstream trusts it:
// required fields present, finite numbers where numbers belong, sizes
// positive, focusDepth between the back wall and the camera, colours
// are 0..255 triples. Unknown fields are rejected rather than carried
// — a preset is a contract, and silently keeping a misspelled field
// is how a saved look quietly stops being the look.

import type {
  Easing,
  Light,
  LightKeyframe,
  LightKind,
  LightSweep,
  Rig,
  RigPreset,
  Rgb,
} from '../core/types';

export const PRESET_FORMAT = 'silhouette-preset';
export const PRESET_VERSION = 1;

/** A parsed, validated preset file. Keyframes are core LightKeyframes:
 *  time in seconds, `light` a patch naming the light it moves. */
export interface Preset {
  format: typeof PRESET_FORMAT;
  version: number;
  exportedAt?: string;
  name?: string;
  description?: string;
  duration?: number;
  rig: Rig;
  keyframes: LightKeyframe[];
}

/** Thrown when a preset file is not what it claims to be. */
export class PresetError extends Error {
  constructor(message: string) {
    super(`Invalid Silhouette preset: ${message}`);
    this.name = 'PresetError';
  }
}

type Record_ = { [key: string]: unknown };

const LIGHT_KINDS: readonly LightKind[] = [
  'window',
  'sun',
  'headlights',
  'projection',
];

const LIGHT_FIELDS = new Set([
  'id',
  'kind',
  'x',
  'y',
  'angle',
  'width',
  'height',
  'intensity',
  'color',
  'softness',
  'blinds',
  'focusDepth',
  'parallax',
  'text',
  'sweep',
]);

const SWEEP_FIELDS = new Set([
  'fromX',
  'toX',
  'fromY',
  'toY',
  'duration',
  'delay',
  'pingPong',
]);

function isRecord(value: unknown): value is Record_ {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(message: string): never {
  throw new PresetError(message);
}

function checkNoUnknownFields(
  owner: Record_,
  allowed: Set<string>,
  where: string,
): void {
  for (const field of Object.keys(owner)) {
    if (!allowed.has(field)) {
      fail(
        `${where}.${field} is not a field this version understands ` +
          `(known fields: ${[...allowed].join(', ')})`,
      );
    }
  }
}

function finiteNumber(
  owner: Record_,
  field: string,
  where: string,
  required: boolean,
): number | undefined {
  const value = owner[field];
  if (value === undefined) {
    if (required) fail(`${where}.${field} is required`);
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(
      `${where}.${field} must be a finite number, got ${JSON.stringify(value)}`,
    );
  }
  return value;
}

function checkColor(value: unknown, where: string): Rgb {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    value.some(
      (c) => typeof c !== 'number' || !Number.isFinite(c) || c < 0 || c > 255,
    )
  ) {
    fail(
      `${where} must be an [r, g, b] triple with channels in 0–255, ` +
        `got ${JSON.stringify(value)}`,
    );
  }
  const [r, g, b] = value as [number, number, number];
  return [r, g, b];
}

function checkSweep(value: unknown, where: string): LightSweep {
  if (!isRecord(value)) fail(`${where} must be an object`);
  checkNoUnknownFields(value, SWEEP_FIELDS, where);
  const sweep: LightSweep = {};
  for (const field of [
    'fromX',
    'toX',
    'fromY',
    'toY',
    'duration',
    'delay',
  ] as const) {
    const n = finiteNumber(value, field, where, false);
    if (n !== undefined) sweep[field] = n;
  }
  if (sweep.duration !== undefined && sweep.duration <= 0) {
    fail(`${where}.duration must be greater than 0, got ${sweep.duration}`);
  }
  if (sweep.delay !== undefined && sweep.delay < 0) {
    fail(`${where}.delay must not be negative, got ${sweep.delay}`);
  }
  if (value.pingPong !== undefined) {
    if (typeof value.pingPong !== 'boolean') {
      fail(`${where}.pingPong must be true or false`);
    }
    sweep.pingPong = value.pingPong;
  }
  return sweep;
}

/**
 * Validate one light, or a keyframe patch (`partial`: every field
 * optional, the patch is resolved over the rig's light at sample
 * time). Returns a clean Light/Partial<Light> with only known fields.
 */
function checkLight(
  value: unknown,
  where: string,
  partial: boolean,
): Partial<Light> {
  if (!isRecord(value)) fail(`${where} must be an object`);
  checkNoUnknownFields(value, LIGHT_FIELDS, where);
  const required = !partial;
  const light: Partial<Light> = {};

  if (value.id !== undefined || required) {
    if (typeof value.id !== 'string' || value.id === '') {
      fail(`${where}.id must be a non-empty string`);
    }
    light.id = value.id;
  }
  if (value.kind !== undefined || required) {
    if (!LIGHT_KINDS.includes(value.kind as LightKind)) {
      fail(
        `${where}.kind must be one of ${LIGHT_KINDS.join(', ')}, ` +
          `got ${JSON.stringify(value.kind)}`,
      );
    }
    light.kind = value.kind as LightKind;
  }
  for (const field of ['x', 'y', 'angle', 'intensity', 'softness'] as const) {
    const n = finiteNumber(value, field, where, required);
    if (n !== undefined) light[field] = n;
  }
  if (light.intensity !== undefined && light.intensity < 0) {
    fail(`${where}.intensity must not be negative, got ${light.intensity}`);
  }
  if (light.softness !== undefined && light.softness < 0) {
    fail(`${where}.softness must not be negative, got ${light.softness}`);
  }
  for (const field of ['width', 'height'] as const) {
    const n = finiteNumber(value, field, where, required);
    if (n !== undefined) {
      if (n <= 0) fail(`${where}.${field} must be greater than 0, got ${n}`);
      light[field] = n;
    }
  }
  if (value.color !== undefined || required) {
    light.color = checkColor(value.color, `${where}.color`);
  }
  const blinds = finiteNumber(value, 'blinds', where, false);
  if (blinds !== undefined) {
    if (blinds < 0) {
      fail(`${where}.blinds must be a slat count of 0 or more, got ${blinds}`);
    }
    light.blinds = blinds;
  }
  const focusDepth = finiteNumber(value, 'focusDepth', where, false);
  if (focusDepth !== undefined) {
    if (focusDepth < 0 || focusDepth > 1) {
      fail(
        `${where}.focusDepth must be between 0 (back wall) and 1 (camera), ` +
          `got ${focusDepth}`,
      );
    }
    light.focusDepth = focusDepth;
  }
  const parallax = finiteNumber(value, 'parallax', where, false);
  if (parallax !== undefined) light.parallax = parallax;
  if (value.text !== undefined) {
    if (typeof value.text !== 'string') fail(`${where}.text must be a string`);
    light.text = value.text;
  }
  if (value.sweep !== undefined) {
    light.sweep = checkSweep(value.sweep, `${where}.sweep`);
  }
  return light;
}

function checkRig(value: unknown): Rig {
  if (!isRecord(value)) fail('rig must be an object');
  checkNoUnknownFields(
    value,
    new Set(['lights', 'ambient', 'parallax']),
    'rig',
  );
  if (!Array.isArray(value.lights)) fail('rig.lights must be an array');
  const lights = value.lights.map(
    (light, i) => checkLight(light, `rig.lights[${i}]`, false) as Light,
  );
  const ids = new Set<string>();
  for (const light of lights) {
    if (ids.has(light.id))
      fail(`rig.lights has two lights named "${light.id}"`);
    ids.add(light.id);
  }
  const ambient = finiteNumber(value, 'ambient', 'rig', true) as number;
  if (ambient < 0 || ambient > 1) {
    fail(
      `rig.ambient must be between 0 (black room) and 1 (plate untouched), ` +
        `got ${ambient}`,
    );
  }
  const rig: Rig = { lights, ambient };
  if (value.parallax !== undefined) {
    if (typeof value.parallax === 'number') {
      if (!Number.isFinite(value.parallax)) {
        fail('rig.parallax must be a finite number');
      }
      rig.parallax = value.parallax;
    } else if (isRecord(value.parallax)) {
      const x = finiteNumber(
        value.parallax,
        'x',
        'rig.parallax',
        true,
      ) as number;
      const y = finiteNumber(
        value.parallax,
        'y',
        'rig.parallax',
        true,
      ) as number;
      rig.parallax = { x, y };
    } else {
      fail('rig.parallax must be a number or an {x, y} object');
    }
  }
  return rig;
}

function checkKeyframes(value: unknown): LightKeyframe[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail('keyframes must be an array');
  const keyframes = value.map((frame, i) => {
    const where = `keyframes[${i}]`;
    if (!isRecord(frame)) fail(`${where} must be an object`);
    checkNoUnknownFields(frame, new Set(['time', 'light', 'easing']), where);
    const time = finiteNumber(frame, 'time', where, true) as number;
    if (time < 0) {
      fail(
        `${where}.time must not be negative (seconds into the clip), got ${time}`,
      );
    }
    if (frame.light === undefined) {
      fail(`${where}.light is required (a patch naming the light it moves)`);
    }
    const keyframe: LightKeyframe = {
      time,
      light: checkLight(frame.light, `${where}.light`, true),
    };
    if (frame.easing !== undefined) {
      if (frame.easing !== 'linear' && frame.easing !== 'easeInOut') {
        fail(
          `${where}.easing must be "linear" or "easeInOut", ` +
            `got ${JSON.stringify(frame.easing)}`,
        );
      }
      keyframe.easing = frame.easing as Easing;
    }
    return keyframe;
  });
  // Hand-edited files are rarely in order; playback wants them sorted.
  return keyframes.sort((a, b) => a.time - b.time);
}

function checkOptionalString(
  owner: Record_,
  field: string,
  where: string,
): string | undefined {
  const value = owner[field];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') fail(`${where}.${field} must be a string`);
  return value;
}

/**
 * Serialise a rig and its keyframes to preset JSON, ready to download
 * or store. Keyframes are written in time order. Accepts either a
 * RigPreset or a rig plus keyframes. Throws PresetError if the rig or
 * keyframes would not survive a round trip through parsePreset —
 * better to find out here than on someone else's machine.
 */
export function exportPresetJSON(preset: RigPreset): string;
export function exportPresetJSON(
  rig: Rig,
  keyframes?: readonly LightKeyframe[],
  meta?: { name?: string; description?: string; duration?: number },
): string;
export function exportPresetJSON(
  rigOrPreset: Rig | RigPreset,
  keyframes: readonly LightKeyframe[] = [],
  meta: { name?: string; description?: string; duration?: number } = {},
): string {
  const isPreset = 'rig' in rigOrPreset;
  const rig = isPreset ? rigOrPreset.rig : rigOrPreset;
  const frames = isPreset ? rigOrPreset.keyframes : keyframes;
  const name = isPreset ? rigOrPreset.name : meta.name;
  const description = isPreset ? rigOrPreset.description : meta.description;
  const duration = isPreset ? rigOrPreset.duration : meta.duration;
  if (duration !== undefined && (!Number.isFinite(duration) || duration < 0)) {
    fail(`duration must be a non-negative number of seconds, got ${duration}`);
  }
  const preset: Preset = {
    format: PRESET_FORMAT,
    version: PRESET_VERSION,
    exportedAt: new Date().toISOString(),
    ...(name !== undefined ? { name } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(duration !== undefined ? { duration } : {}),
    rig: checkRig(rig),
    keyframes: checkKeyframes([...frames]),
  };
  return `${JSON.stringify(preset, null, 2)}\n`;
}

/**
 * Parse and validate preset JSON. Accepts the envelope exportPresetJSON
 * writes, and also a bare rig object ({ "lights": [...], "ambient": … })
 * for files written by hand. Throws PresetError with the offending
 * field named when the file is malformed, from another tool, or from
 * a newer version than this build understands.
 */
export function parsePreset(json: string): Preset {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    fail('file is not valid JSON');
  }
  if (!isRecord(data)) fail('top level must be an object');

  // A bare rig has lights but no envelope; wrap it and carry on.
  if (
    data.format === undefined &&
    data.rig === undefined &&
    Array.isArray(data.lights)
  ) {
    return {
      format: PRESET_FORMAT,
      version: PRESET_VERSION,
      rig: checkRig(data),
      keyframes: [],
    };
  }

  checkNoUnknownFields(
    data,
    new Set([
      'format',
      'version',
      'exportedAt',
      'name',
      'description',
      'duration',
      'rig',
      'keyframes',
    ]),
    'preset',
  );
  if (data.format !== undefined && data.format !== PRESET_FORMAT) {
    fail(`format is ${JSON.stringify(data.format)}, not "${PRESET_FORMAT}"`);
  }
  const version = data.version === undefined ? PRESET_VERSION : data.version;
  if (
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    version < 1
  ) {
    fail(
      `version must be a positive integer, got ${JSON.stringify(data.version)}`,
    );
  }
  if (version > PRESET_VERSION) {
    fail(
      `version ${version} is newer than this build understands (${PRESET_VERSION}); update Silhouette to open it`,
    );
  }
  const exportedAt = checkOptionalString(data, 'exportedAt', 'preset');
  const name = checkOptionalString(data, 'name', 'preset');
  const description = checkOptionalString(data, 'description', 'preset');
  const duration = finiteNumber(data, 'duration', 'preset', false);
  if (duration !== undefined && duration < 0) {
    fail(`preset.duration must not be negative, got ${duration}`);
  }
  if (data.rig === undefined) fail('rig is missing');

  return {
    format: PRESET_FORMAT,
    version,
    ...(exportedAt !== undefined ? { exportedAt } : {}),
    ...(name !== undefined ? { name } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(duration !== undefined ? { duration } : {}),
    rig: checkRig(data.rig),
    keyframes: checkKeyframes(data.keyframes),
  };
}
