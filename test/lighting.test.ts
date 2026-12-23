// Ground truth for the CPU compositor.
//
// compositePixel is the reference the shader is checked against, so
// these tests pin the staging behaviour, not the exact constants:
// ambient alone just dims the plate, a window is bright inside and
// dark outside, blinds actually stripe, nearer depth answers harder,
// the pattern shifts the way a cast shadow should, and headlights
// arrive as two lobes with a dip between them. No DOM, no WebGL —
// if it needs a canvas, it does not belong in here.

import { describe, expect, it } from 'vitest';

import {
  castDirection,
  compositePixel,
  normalizeLight,
  shadowOffset,
  shapeMask,
  type Vec3,
} from '../src/core/lighting';
import type { Light, Rig } from '../src/core/types';

const PLATE: Vec3 = [0.1, 0.1, 0.1];
const BLACK: Vec3 = [0, 0, 0];

function light(overrides: Partial<Light> = {}): Light {
  return {
    id: 'window',
    kind: 'window',
    x: 0.5,
    y: 0.5,
    angle: 0,
    width: 0.4,
    height: 0.6,
    intensity: 0.8,
    color: [255, 214, 170],
    softness: 0.1,
    blinds: 0,
    ...overrides,
  };
}

/** Rough brightness; enough to say which of two pixels is lit harder. */
function brightness(pixel: Vec3): number {
  return pixel[0] + pixel[1] + pixel[2];
}

describe('ambient only', () => {
  it('scales the plate and adds nothing of its own', () => {
    const rig: Rig = { lights: [], ambient: 0.5 };
    expect(compositePixel([0.4, 0.2, 0.1], 0.5, rig)).toEqual([0.2, 0.1, 0.05]);
  });

  it('ambient 1 leaves the plate untouched, ambient 0 is a black room', () => {
    expect(compositePixel(PLATE, 0.5, [], 1)).toEqual([...PLATE]);
    expect(compositePixel(PLATE, 0.5, [], 0)).toEqual([0, 0, 0]);
  });

  it('takes the ambient from the rig unless one is passed in', () => {
    const rig: Rig = { lights: [], ambient: 0.25 };
    expect(brightness(compositePixel(PLATE, 0.5, rig))).toBeCloseTo(
      brightness(PLATE) * 0.25,
    );
    // An explicit ambient wins over the rig's.
    expect(compositePixel(PLATE, 0.5, rig, 1)).toEqual([...PLATE]);
  });

  it('a light at intensity 0 is the same as no light at all', () => {
    const off = compositePixel(PLATE, 0.5, [light({ intensity: 0 })], 0.6);
    expect(off).toEqual(compositePixel(PLATE, 0.5, [], 0.6));
  });
});

describe('window light', () => {
  it('is bright inside the window and dark outside it', () => {
    const inside = compositePixel(PLATE, 0.5, [light()], 1, 0.5, 0.5);
    const corner = compositePixel(PLATE, 0.5, [light()], 1, 0.02, 0.02);
    expect(brightness(inside)).toBeGreaterThan(brightness(corner) + 0.5);
    // The far corner keeps only the ambient plate.
    expect(corner).toEqual([...PLATE]);
  });

  it('feathers across the edge instead of stepping', () => {
    const soft = light({ softness: 0.3 });
    let previous = Infinity;
    for (let x = 0.5; x <= 0.98; x += 0.04) {
      const value = brightness(compositePixel(BLACK, 0.5, [soft], 1, x, 0.5));
      expect(value).toBeLessThanOrEqual(previous + 1e-9);
      previous = value;
    }
    // On the edge itself (x = 0.7) the light is roughly half strength:
    // clearly lit, clearly not the full window.
    const centre = brightness(compositePixel(BLACK, 0.5, [soft], 1, 0.5, 0.5));
    const edge = brightness(compositePixel(BLACK, 0.5, [soft], 1, 0.7, 0.5));
    expect(edge).toBeGreaterThan(centre * 0.25);
    expect(edge).toBeLessThan(centre * 0.75);
  });

  it('never darkens the plate and never leaves 0..1', () => {
    const rig: Rig = {
      lights: [
        light({ intensity: 2 }),
        light({ id: 'sun', kind: 'sun', x: 0.4, intensity: 1.5 }),
      ],
      ambient: 1,
    };
    for (let x = 0; x <= 1; x += 0.1) {
      for (let y = 0; y <= 1; y += 0.1) {
        const pixel = compositePixel(PLATE, 0.8, rig, 1, x, y);
        for (let channel = 0; channel < 3; channel += 1) {
          expect(pixel[channel]).toBeGreaterThanOrEqual(PLATE[channel] ?? 0);
          expect(pixel[channel]).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('answers in 0..255 when the plate arrives in 0..255', () => {
    const pixel = compositePixel([26, 26, 26], 0.5, [light()], 1, 0.5, 0.5);
    expect(brightness(pixel)).toBeGreaterThan(26 * 3);
    for (const channel of pixel) {
      expect(channel).toBeLessThanOrEqual(255);
    }
  });

  it('the gel colours the light: warm light leads with red', () => {
    const pixel = compositePixel(BLACK, 0.5, [light()], 1, 0.5, 0.5);
    expect(pixel[0]).toBeGreaterThan(pixel[1]);
    expect(pixel[1]).toBeGreaterThan(pixel[2]);
  });
});

describe('blinds', () => {
  const blinded = light({
    width: 0.6,
    height: 0.8,
    softness: 0.04,
    blinds: 6,
  });

  function scanDownWindow(candidate: Light): number[] {
    const values: number[] = [];
    for (let y = 0.15; y <= 0.851; y += 0.01) {
      values.push(
        brightness(compositePixel(BLACK, 0.5, [candidate], 1, 0.5, y)),
      );
    }
    return values;
  }

  it('stripes alternate bright gaps and dark slats', () => {
    const values = scanDownWindow(blinded);
    const brightest = Math.max(...values);
    const darkest = Math.min(...values);
    expect(brightest).toBeGreaterThan(1);
    expect(darkest).toBeLessThan(brightest * 0.3);

    // Several alternations down the window, not one broad shadow.
    const mid = (brightest + darkest) / 2;
    let crossings = 0;
    for (let i = 1; i < values.length; i += 1) {
      if (((values[i - 1] ?? mid) - mid) * ((values[i] ?? mid) - mid) < 0) {
        crossings += 1;
      }
    }
    expect(crossings).toBeGreaterThanOrEqual(4);
  });

  it('slats only ever take light away from the open window', () => {
    const open = scanDownWindow({ ...blinded, blinds: 0 });
    const striped = scanDownWindow(blinded);
    striped.forEach((value, i) => {
      expect(value).toBeLessThanOrEqual((open[i] ?? 0) + 1e-9);
    });
    // And the open window itself has no striping to speak of.
    expect(Math.min(...open)).toBeGreaterThan(Math.max(...open) * 0.9);
  });
});

describe('depth in the composite', () => {
  it('nearer depth catches more of the same window', () => {
    const wide = light({ width: 0.9, height: 0.9 });
    const depths = [0, 0.25, 0.5, 0.75, 1];
    const values = depths.map((depth) =>
      brightness(compositePixel(BLACK, depth, [wide], 1, 0.5, 0.5)),
    );
    for (let i = 1; i < values.length; i += 1) {
      expect(values[i]).toBeGreaterThan(values[i - 1] ?? 0);
    }
    // The wall still keeps a floor of spill; it does not go black.
    expect(values[0]).toBeGreaterThan(0);
  });

  it('a focussed light lands on its plane and falls away either side', () => {
    // Headlights focussed on the back wall pass behind the subject.
    const focussed = {
      ...light({ kind: 'headlights', width: 0.9, height: 0.5 }),
      depth: 0.1,
    } as Light;
    const wall = brightness(
      compositePixel(BLACK, 0.1, [focussed], 1, 0.5, 0.5),
    );
    const subject = brightness(
      compositePixel(BLACK, 0.85, [focussed], 1, 0.5, 0.5),
    );
    expect(wall).toBeGreaterThan(subject * 1.5);
  });
});

describe('shadow offset', () => {
  // A window camera-left throws its pattern toward frame centre, so
  // to the right. Near surfaces take the pattern further that way
  // than far ones; depth 0.5 is the reference plane and stays put.
  const leftWindow = normalizeLight(light({ x: 0.3, y: 0.5 }));

  it('casts away from the light, toward frame centre', () => {
    const direction = castDirection(leftWindow);
    expect(direction.x).toBeGreaterThan(0.9);
    expect(Math.abs(direction.y)).toBeLessThan(0.1);

    expect(shadowOffset(1, leftWindow).x).toBeGreaterThan(0);
    expect(shadowOffset(0, leftWindow).x).toBeLessThan(0);
    expect(shadowOffset(0.5, leftWindow)).toEqual({ x: 0, y: 0 });
  });

  it('a window camera-right casts the other way', () => {
    const rightWindow = normalizeLight(light({ x: 0.7, y: 0.5 }));
    expect(castDirection(rightWindow).x).toBeLessThan(-0.9);
    expect(shadowOffset(1, rightWindow).x).toBeLessThan(0);
    expect(shadowOffset(0, rightWindow).x).toBeGreaterThan(0);
  });

  it('moves the composited pattern: near depth reaches further right', () => {
    // Narrow, hard-edged window centred at x = 0.3, so its edges sit
    // at 0.2 and 0.4 before depth moves them.
    const narrow = light({
      x: 0.3,
      width: 0.2,
      softness: 0.01,
      intensity: 1,
      color: [255, 255, 255],
    });

    // Just past the right edge: only the near surface, whose pattern
    // has shifted right, is lit.
    const rightNear = brightness(
      compositePixel(BLACK, 1, [narrow], 1, 0.415, 0.5),
    );
    const rightFar = brightness(
      compositePixel(BLACK, 0, [narrow], 1, 0.415, 0.5),
    );
    expect(rightNear).toBeGreaterThan(rightFar + 0.5);

    // Just past the left edge the reverse: the far pattern, shifted
    // left, still covers the point; the near one has moved off it.
    // This is the direction check — depth response alone would make
    // the near pixel brighter on both sides.
    const leftNear = brightness(
      compositePixel(BLACK, 1, [narrow], 1, 0.185, 0.5),
    );
    const leftFar = brightness(
      compositePixel(BLACK, 0, [narrow], 1, 0.185, 0.5),
    );
    expect(leftFar).toBeGreaterThan(leftNear + 0.5);
  });
});

describe('headlights', () => {
  // Two lobes side by side. Soft enough that they melt into the wall,
  // separate enough that the dip between them still reads.
  const headlights = light({
    id: 'headlights',
    kind: 'headlights',
    width: 0.35,
    height: 0.2,
    intensity: 0.6,
    color: [190, 215, 255],
    softness: 0.35,
    blinds: 0,
  });

  it('arrives as twin peaks with a dip between them', () => {
    const at = (x: number): number =>
      brightness(compositePixel(BLACK, 0.5, [headlights], 1, x, 0.5));

    const leftPeak = at(0.4265);
    const rightPeak = at(0.5735);
    const dip = at(0.5);
    expect(leftPeak).toBeGreaterThan(dip * 1.3);
    expect(rightPeak).toBeGreaterThan(dip * 1.3);
    // The pair is symmetric, and the wall between them is still lit —
    // a wash, not a gap.
    expect(leftPeak).toBeCloseTo(rightPeak, 6);
    expect(dip).toBeGreaterThan(0);
    // Away from the pair the wall goes back to ambient.
    expect(at(0.05)).toBe(0);
    expect(at(0.95)).toBe(0);
  });

  it('the shape mask itself has two maxima, not one plateau', () => {
    const normalized = normalizeLight(headlights);
    const samples: number[] = [];
    for (let x = 0.2; x <= 0.801; x += 0.005) {
      samples.push(shapeMask(x, 0.5, normalized));
    }
    let maxima = 0;
    for (let i = 1; i < samples.length - 1; i += 1) {
      const value = samples[i] ?? 0;
      if (value > (samples[i - 1] ?? 0) && value >= (samples[i + 1] ?? 0)) {
        maxima += 1;
      }
    }
    expect(maxima).toBe(2);
    for (const value of samples) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('is cool: blue leads red, the opposite of the window gel', () => {
    const pixel = compositePixel(BLACK, 0.5, [headlights], 1, 0.4265, 0.5);
    expect(pixel[2]).toBeGreaterThan(pixel[0]);
  });
});
