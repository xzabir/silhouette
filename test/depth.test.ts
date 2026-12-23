// Depth: the layered provider's range and shape, and the response
// curve that decides how hard each layer answers a light.
//
// The provider is a heuristic — luminance plus the vertical gradient,
// blurred and pulled toward a few layers — so these tests pin the
// contract the compositor relies on (one float per pixel, row-major,
// 0 at the back wall and 1 at the camera) and the staging direction
// (bright and low in frame reads nearer), not the exact numbers.

import { describe, expect, it } from 'vitest';

import {
  LayeredDepthProvider,
  boxBlurDepth,
  depthAt,
  flatDepth,
  pseudoDepthFromPixels,
} from '../src/core/depth';
import { depthResponse, normalizeLight } from '../src/core/lighting';
import type { Light } from '../src/core/types';

/** An RGBA plate from a per-pixel grey value, 0..255. */
function plate(
  width: number,
  height: number,
  grey: (x: number, y: number) => number,
): { width: number; height: number; data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const value = grey(x, y);
      data[i] = value;
      data[i + 1] = value;
      data[i + 2] = value;
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

function expectInRange(data: Float32Array): void {
  for (const value of data) {
    expect(Number.isFinite(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(1);
  }
}

describe('LayeredDepthProvider', () => {
  it('returns one float per pixel, row-major, in 0..1', async () => {
    const provider = new LayeredDepthProvider();
    const source = plate(16, 9, (x, y) => (x * 16 + y * 8) % 256);

    const data = await provider.estimate(source);
    expect(data).toBeInstanceOf(Float32Array);
    expect(data).toHaveLength(16 * 9);
    expectInRange(data);

    const map = await provider.estimateMap(source);
    expect(map.width).toBe(16);
    expect(map.height).toBe(9);
    expect(map.data).toHaveLength(16 * 9);
    expectInRange(map.data);
  });

  it('reads a bright subject as nearer than the dark wall beside it', async () => {
    // Left half black wall, right half lit subject, same rows — only
    // luminance separates them.
    const provider = new LayeredDepthProvider({ blurRadius: 0 });
    const map = await provider.estimateMap(
      plate(8, 8, (x) => (x < 4 ? 0 : 255)),
    );
    const wall = map.data[0] ?? 0;
    const subject = map.data[7] ?? 0;
    expect(subject).toBeGreaterThan(wall + 0.3);
  });

  it('reads lower in frame as nearer, the ground-plane cue', async () => {
    // A flat grey plate: luminance says nothing, so the vertical
    // gradient is the only signal and the floor must come forward.
    const provider = new LayeredDepthProvider({ blurRadius: 0 });
    const map = await provider.estimateMap(plate(4, 8, () => 128));
    const top = map.data[0] ?? 0;
    const bottom = map.data[7 * 4] ?? 0;
    expect(bottom).toBeGreaterThan(top + 0.2);
  });

  it('invert flips the reading for a bright background', async () => {
    const source = plate(8, 8, (x) => (x < 4 ? 0 : 255));
    const normal = await new LayeredDepthProvider({
      blurRadius: 0,
    }).estimate(source);
    const inverted = await new LayeredDepthProvider({
      blurRadius: 0,
      invert: true,
    }).estimate(source);
    expect(inverted[0]).toBeGreaterThan(inverted[7] ?? 0);
    for (let i = 0; i < normal.length; i += 1) {
      expect((normal[i] ?? 0) + (inverted[i] ?? 0)).toBeCloseTo(1, 5);
    }
  });

  it('survives a single pixel', async () => {
    const provider = new LayeredDepthProvider();
    const data = await provider.estimate(plate(1, 1, () => 200));
    expect(data).toHaveLength(1);
    expectInRange(data);
  });
});

describe('pseudoDepthFromPixels', () => {
  it('keeps the shape and range of the plate it was given', () => {
    const source = plate(12, 5, (x, y) => x * 20 + y * 10);
    const data = pseudoDepthFromPixels(source.data, 12, 5);
    expect(data).toHaveLength(60);
    expectInRange(data);
  });

  it('refuses a size or buffer that cannot be a plate', () => {
    expect(() =>
      pseudoDepthFromPixels(new Uint8ClampedArray(16), 0, 4),
    ).toThrow();
    expect(() =>
      pseudoDepthFromPixels(new Uint8ClampedArray(8), 4, 4),
    ).toThrow();
  });

  it('layers pull the field apart without leaving the range', () => {
    const source = plate(8, 8, (x) => (x < 4 ? 30 : 220));
    const smooth = pseudoDepthFromPixels(source.data, 8, 8, {
      layers: 0,
      blurRadius: 0,
    });
    const layered = pseudoDepthFromPixels(source.data, 8, 8, {
      layers: 4,
      blurRadius: 0,
    });
    expectInRange(layered);
    // Both readings agree on the staging; layering must not flip it.
    expect(layered[7]).toBeGreaterThan(layered[0] ?? 0);
    expect(smooth[7]).toBeGreaterThan(smooth[0] ?? 0);
  });
});

describe('depth helpers', () => {
  it('flatDepth is one value everywhere, clamped to range', () => {
    const map = flatDepth(4, 3, 0.85);
    expect(map.data).toHaveLength(12);
    for (const value of map.data) expect(value).toBeCloseTo(0.85);
    expect(flatDepth(2, 2, 4).data[0]).toBe(1);
    expect(flatDepth(2, 2, -1).data[0]).toBe(0);
  });

  it('depthAt samples bilinearly and holds the edge outside the frame', () => {
    const map = {
      data: new Float32Array([0, 1, 0, 1]),
      width: 2,
      height: 2,
    };
    expect(depthAt(map, 0, 0)).toBe(0);
    expect(depthAt(map, 1, 0)).toBe(1);
    expect(depthAt(map, 0.5, 0.5)).toBeCloseTo(0.5);
    // Outside the frame the edge value holds, like a clamped texture.
    expect(depthAt(map, -2, 0)).toBe(0);
    expect(depthAt(map, 3, 1)).toBe(1);
  });

  it('box blur spreads an impulse and leaves a flat field flat', () => {
    const impulse = new Float32Array(25);
    impulse[12] = 1;
    const blurred = boxBlurDepth(impulse, 5, 5, 1);
    expectInRange(blurred);
    expect(blurred[12]).toBeLessThan(1);
    expect(blurred[11]).toBeGreaterThan(0);
    expect(blurred[0]).toBe(0);

    const flat = new Float32Array(12).fill(0.4);
    for (const value of boxBlurDepth(flat, 4, 3, 2)) {
      expect(value).toBeCloseTo(0.4);
    }
  });
});

describe('depth response', () => {
  const base: Light = {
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
  };

  it('unfocussed: nearer layers answer harder, wall keeps spill', () => {
    const light = normalizeLight(base);
    const wall = depthResponse(0, light);
    const mid = depthResponse(0.5, light);
    const subject = depthResponse(1, light);
    expect(subject).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(wall);
    expect(subject).toBeCloseTo(1);
    expect(wall).toBeGreaterThan(0);
    expect(wall).toBeLessThan(0.6);
  });

  it('focussed: full strength on its plane, falling away either side', () => {
    const light = normalizeLight({ ...base, depth: 0.5 } as Light);
    expect(depthResponse(0.5, light)).toBeCloseTo(1);
    expect(depthResponse(0.5, light)).toBeGreaterThan(depthResponse(0, light));
    expect(depthResponse(0.5, light)).toBeGreaterThan(depthResponse(1, light));
    // Gradual with distance from the plane, not a cliff.
    const near = depthResponse(0.65, light);
    const far = depthResponse(0.9, light);
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
  });

  it('stays in 0..1 whatever depth it is handed', () => {
    const lights = [
      normalizeLight(base),
      normalizeLight({ ...base, depth: 0 } as Light),
      normalizeLight({ ...base, depth: 1 } as Light),
    ];
    for (const light of lights) {
      for (let depth = -0.2; depth <= 1.2; depth += 0.05) {
        const value = depthResponse(depth, light);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });
});
