// Rigs over time, and presets on disk.
//
// sampleRig is what turns a saved setup into the light at a given
// second: keyframes interpolate, the ends hold, easing bends the
// move without moving its ends. The preset round-trip goes through
// the exporter — what exportPresetJSON writes, parsePreset must read
// back as the same rig, or a setup saved for one interview will not
// open on the next.

import { describe, expect, it } from 'vitest';

import {
  addLight,
  createLight,
  defaultRig,
  headlightsPass,
  sampleRig,
  windowAfternoon,
} from '../src/core/rig';
import type { Light, LightKeyframe, Rig } from '../src/core/types';
import {
  PRESET_FORMAT,
  PRESET_VERSION,
  PresetError,
  exportPresetJSON,
  parsePreset,
} from '../src/exporters/preset';

function firstLight(rig: Rig): Light {
  const light = rig.lights[0];
  if (!light) throw new Error('rig has no lights');
  return light;
}

function lightById(rig: Rig, id: string): Light {
  const light = rig.lights.find((candidate) => candidate.id === id);
  if (!light) throw new Error(`no light named ${id}`);
  return light;
}

describe('building a rig', () => {
  it('the default rig is one warm window over a readable plate', () => {
    const rig = defaultRig();
    expect(rig.lights).toHaveLength(1);
    expect(firstLight(rig).kind).toBe('window');
    // Ambient is a plate multiplier (1 = untouched): the default rig
    // dims the room a little, it does not black it out.
    expect(rig.ambient).toBeGreaterThan(0.5);
    expect(rig.ambient).toBeLessThan(1);
  });

  it('addLight leaves the old rig alone and keeps ids unique', () => {
    const rig = defaultRig();
    const bigger = addLight(addLight(rig, 'window'), 'headlights');
    expect(rig.lights).toHaveLength(1);
    expect(bigger.lights).toHaveLength(3);
    const ids = bigger.lights.map((light) => light.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('createLight resolves a kind, then applies overrides', () => {
    const sun = createLight('sun', { x: 0.2, intensity: 0.4 });
    expect(sun.kind).toBe('sun');
    expect(sun.x).toBe(0.2);
    expect(sun.intensity).toBe(0.4);
    expect(sun.width).toBeGreaterThan(0);
  });
});

describe('sampleRig interpolation', () => {
  const rig: Rig = {
    lights: [
      createLight('window', {
        x: 0.2,
        y: 0.4,
        intensity: 0,
        color: [0, 0, 0],
      }),
    ],
    ambient: 0.2,
  };
  const move: LightKeyframe[] = [
    {
      time: 0,
      light: { id: 'window', x: 0.2, intensity: 0, color: [0, 0, 0] },
    },
    {
      time: 2,
      light: { id: 'window', x: 0.8, intensity: 1, color: [200, 100, 50] },
    },
  ];

  it('interpolates position, intensity and colour between keyframes', () => {
    const halfway = firstLight(sampleRig(rig, move, 1));
    expect(halfway.x).toBeCloseTo(0.5);
    expect(halfway.intensity).toBeCloseTo(0.5);
    expect(halfway.color[0]).toBeCloseTo(100, 0);
    expect(halfway.color[1]).toBeCloseTo(50, 0);

    const quarter = firstLight(sampleRig(rig, move, 0.5));
    expect(quarter.x).toBeCloseTo(0.35);
    expect(quarter.intensity).toBeCloseTo(0.25);
  });

  it('holds the nearest state before the first and after the last keyframe', () => {
    expect(firstLight(sampleRig(rig, move, -5)).x).toBeCloseTo(0.2);
    expect(firstLight(sampleRig(rig, move, 0)).intensity).toBeCloseTo(0);
    expect(firstLight(sampleRig(rig, move, 2)).x).toBeCloseTo(0.8);
    expect(firstLight(sampleRig(rig, move, 99)).intensity).toBeCloseTo(1);
  });

  it('easeInOut bends the move without moving its ends', () => {
    const eased: LightKeyframe[] = [
      { ...move[0], easing: 'easeInOut' } as LightKeyframe,
      move[1] as LightKeyframe,
    ];
    // A quarter of the way through the time, an eased move has
    // travelled less than a linear one; halfway they agree.
    const linearQuarter = firstLight(sampleRig(rig, move, 0.5)).x;
    const easedQuarter = firstLight(sampleRig(rig, eased, 0.5)).x;
    expect(easedQuarter).toBeLessThan(linearQuarter);
    expect(firstLight(sampleRig(rig, eased, 1)).x).toBeCloseTo(0.5);
    expect(firstLight(sampleRig(rig, eased, 0)).x).toBeCloseTo(0.2);
    expect(firstLight(sampleRig(rig, eased, 2)).x).toBeCloseTo(0.8);
  });

  it('sorts keyframes by time instead of trusting the order given', () => {
    const shuffled = [move[1], move[0]] as LightKeyframe[];
    expect(firstLight(sampleRig(rig, shuffled, 1)).x).toBeCloseTo(0.5);
  });

  it('a keyframe only moves the light it names', () => {
    const twoLights = addLight(rig, 'headlights');
    const sweep: LightKeyframe[] = [
      { time: 0, light: { id: 'headlights', x: -0.4, intensity: 0 } },
      { time: 2, light: { id: 'headlights', x: 1.4, intensity: 0 } },
    ];
    const sampled = sampleRig(twoLights, sweep, 1);
    expect(lightById(sampled, 'headlights').x).toBeCloseTo(0.5);
    expect(lightById(sampled, 'window').x).toBeCloseTo(
      lightById(twoLights, 'window').x,
    );
  });

  it('an unnamed keyframe lands on the first light', () => {
    const unnamed: LightKeyframe[] = [
      { time: 0, light: { x: 0.1 } },
      { time: 1, light: { x: 0.9 } },
    ];
    expect(firstLight(sampleRig(rig, unnamed, 0.5)).x).toBeCloseTo(0.5);
  });

  it('angles travel the short way round', () => {
    const turning: LightKeyframe[] = [
      { time: 0, light: { id: 'window', angle: 3.0 } },
      { time: 2, light: { id: 'window', angle: -3.0 } },
    ];
    // Halfway the tilt sits near a half turn, not back through zero.
    const halfway = firstLight(sampleRig(rig, turning, 1)).angle;
    expect(Math.abs(halfway)).toBeGreaterThan(3.0);
  });

  it('no keyframes, no change — and the input rig is never mutated', () => {
    const before = JSON.stringify(rig);
    const sampled = sampleRig(rig, [], 3);
    expect(firstLight(sampled).x).toBeCloseTo(firstLight(rig).x);
    expect(sampled.ambient).toBeCloseTo(rig.ambient);

    sampleRig(rig, move, 1);
    expect(JSON.stringify(rig)).toBe(before);
  });

  it('the bundled presets sample the moves they describe', () => {
    const afternoon = windowAfternoon();
    const start = firstLight(sampleRig(afternoon.rig, afternoon.keyframes, 0));
    const end = firstLight(
      sampleRig(afternoon.rig, afternoon.keyframes, afternoon.duration),
    );
    // Late sun drifts across the frame and dims as it goes.
    expect(end.x).toBeGreaterThan(start.x);
    expect(end.intensity).toBeLessThan(start.intensity);

    const pass = headlightsPass();
    const peak = firstLight(
      sampleRig(pass.rig, pass.keyframes, pass.duration / 2),
    );
    const gone = firstLight(sampleRig(pass.rig, pass.keyframes, pass.duration));
    // Headlights arrive, peak mid-crossing, and leave.
    expect(peak.intensity).toBeGreaterThan(0.5);
    expect(gone.intensity).toBeCloseTo(0);
    expect(gone.x).toBeGreaterThan(1);
  });
});

describe('preset round-trip through the exporter', () => {
  const rig: Rig = {
    lights: [
      createLight('window', { blinds: 6, color: [255, 205, 150] }),
      createLight('headlights', { x: -0.45, intensity: 0 }),
    ],
    ambient: 0.18,
  };
  // Core keyframes, as everywhere: time in seconds, a `light` patch
  // naming the light it moves.
  const keyframes: LightKeyframe[] = [
    { time: 2.5, light: { id: 'headlights', x: 1.45, intensity: 0 } },
    { time: 0, light: { id: 'headlights', x: -0.45, intensity: 0 } },
    { time: 1.25, light: { id: 'headlights', x: 0.52, intensity: 0.9 } },
  ];

  it('what exportPresetJSON writes, parsePreset reads back', () => {
    const parsed = parsePreset(exportPresetJSON(rig, keyframes));
    expect(parsed.format).toBe(PRESET_FORMAT);
    expect(parsed.version).toBe(PRESET_VERSION);
    expect(parsed.rig).toEqual(rig);
    // Keyframes come back in time order, patches intact.
    expect(parsed.keyframes.map((frame) => frame.time)).toEqual([0, 1.25, 2.5]);
    expect(parsed.keyframes[1]?.light).toEqual({
      id: 'headlights',
      x: 0.52,
      intensity: 0.9,
    });
    // And the parsed preset samples exactly like the original move.
    const sampled = sampleRig(parsed.rig, parsed.keyframes, 1.25);
    expect(lightById(sampled, 'headlights').intensity).toBeCloseTo(0.9);
  });

  it('a second round-trip is stable', () => {
    const once = parsePreset(exportPresetJSON(rig, keyframes));
    const twice = parsePreset(exportPresetJSON(once.rig, once.keyframes));
    expect(twice.rig).toEqual(once.rig);
    expect(twice.keyframes).toEqual(once.keyframes);
  });

  it('a rig with no keyframes still round-trips', () => {
    const parsed = parsePreset(exportPresetJSON(rig));
    expect(parsed.rig).toEqual(rig);
    expect(parsed.keyframes).toEqual([]);
  });

  it('a bare rig object loads as a preset with no keyframes', () => {
    const parsed = parsePreset(JSON.stringify(rig));
    expect(parsed.rig).toEqual(rig);
    expect(parsed.keyframes).toEqual([]);
  });

  it('refuses files that are not presets', () => {
    expect(() => parsePreset('not json')).toThrow(PresetError);
    expect(() => parsePreset('{"format":"something-else","rig":{}}')).toThrow(
      PresetError,
    );
    expect(() =>
      parsePreset(
        JSON.stringify({
          format: PRESET_FORMAT,
          version: PRESET_VERSION + 1,
          rig,
          keyframes: [],
        }),
      ),
    ).toThrow(PresetError);
    expect(() =>
      parsePreset(
        JSON.stringify({
          format: PRESET_FORMAT,
          version: PRESET_VERSION,
          rig,
          keyframes: [{ time: -1, light: { id: 'window', x: 0.5 } }],
        }),
      ),
    ).toThrow(PresetError);
  });

  it('a bundled preset round-trips whole, name and duration included', () => {
    const pass = headlightsPass();
    const parsed = parsePreset(exportPresetJSON(pass));
    expect(parsed.name).toBe(pass.name);
    expect(parsed.duration).toBe(pass.duration);
    expect(parsed.rig).toEqual(pass.rig);
    expect(parsed.keyframes).toEqual(pass.keyframes);
  });

  it('rejects the old spellings instead of quietly misreading them', () => {
    // w/h, hex colour, boolean blinds, lightId/patch keyframes: none of
    // these are the contract, and a preset carrying them is refused
    // with the field named.
    const oldLight = {
      id: 'window',
      kind: 'window',
      x: 0.5,
      y: 0.4,
      angle: 0,
      w: 0.45,
      h: 0.7,
      intensity: 0.8,
      color: '#ffd9a0',
      softness: 0.18,
      blinds: true,
    };
    expect(() =>
      parsePreset(JSON.stringify({ lights: [oldLight], ambient: 0.8 })),
    ).toThrow(PresetError);
    expect(() =>
      parsePreset(
        JSON.stringify({
          format: PRESET_FORMAT,
          version: PRESET_VERSION,
          rig,
          keyframes: [{ time: 1250, lightId: 'window', patch: { x: 0.5 } }],
        }),
      ),
    ).toThrow(PresetError);
  });
});
