// How expensive is the CPU reference, per frame?
//
// compositePixel over a grid, the way a software render would call
// it: every pixel, depth varying across the frame so the shadow
// offset and depth response do their work, lights screened in rig
// order. The shader does this per pixel on the GPU; this bench is
// the number to watch before anyone renders a plate on the CPU, and
// the floor a worker or a fallback path has to live with.
//
// Run with: npx vitest bench

import { bench, describe } from 'vitest';

import { compositePixel, type Vec3 } from '../src/core/lighting';
import { createLight } from '../src/core/rig';
import type { Rig } from '../src/core/types';

// A small preview frame. Big enough that per-pixel cost dominates
// setup, small enough that a bench iteration stays snappy.
const WIDTH = 160;
const HEIGHT = 90;

// A plate with some variation in it, and a depth field that puts a
// subject in the middle distance against a far wall.
const plate: Vec3[] = [];
const depths = new Float32Array(WIDTH * HEIGHT);
for (let y = 0; y < HEIGHT; y += 1) {
  for (let x = 0; x < WIDTH; x += 1) {
    plate.push([0.08 + (x / WIDTH) * 0.1, 0.09, 0.11 - (y / HEIGHT) * 0.04]);
    const dx = (x / WIDTH - 0.5) / 0.22;
    const dy = (y / HEIGHT - 0.55) / 0.42;
    depths[y * WIDTH + x] = dx * dx + dy * dy < 1 ? 0.85 : 0.1;
  }
}

const ambientOnly: Rig = { lights: [], ambient: 0.4 };

const oneWindow: Rig = {
  lights: [createLight('window', { blinds: 6 })],
  ambient: 0.22,
};

const fullRig: Rig = {
  lights: [
    createLight('window', { blinds: 6 }),
    createLight('sun', { x: 0.35, y: 0.35 }),
    createLight('headlights', { x: 0.5, y: 0.58 }),
  ],
  ambient: 0.18,
};

/**
 * Composite the whole grid once. The checksum is returned (and
 * accumulated by the bench) so the work cannot be optimised away.
 */
function compositeGrid(rig: Rig): number {
  let checksum = 0;
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const i = y * WIDTH + x;
      const base = plate[i] ?? [0, 0, 0];
      const pixel = compositePixel(
        base,
        depths[i] ?? 0.5,
        rig,
        undefined,
        (x + 0.5) / WIDTH,
        (y + 0.5) / HEIGHT,
      );
      checksum += pixel[0] + pixel[1] + pixel[2];
    }
  }
  return checksum;
}

describe(`compositePixel over a ${WIDTH}x${HEIGHT} grid`, () => {
  bench('ambient only', () => {
    compositeGrid(ambientOnly);
  });

  bench('one window with blinds', () => {
    compositeGrid(oneWindow);
  });

  bench('window, sun and headlights', () => {
    compositeGrid(fullRig);
  });
});
