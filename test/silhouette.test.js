// Contract tests for the core light maths.
//
// windowLightAt(x, y, light) -> 0..1
//   x, y are normalised frame coordinates (0,0 top-left; 1,1 bottom-right).
//   light: { x, y, w, h, softness, blinds, angle }
//     x, y     centre of the window, normalised
//     w, h     window width and height, as fractions of the frame
//     softness feather width on the edge, in normalised coordinates;
//              0 is a hard edge
//     blinds   number of horizontal slats cutting the window (or true
//              for a default set); 0 / absent is open glass
//     angle    tilt of the window, in radians
//   The centre of an open window is fully lit (1); far from the window
//   the value falls to 0. Blinds only ever take light away.
//
// depthFalloff(depth, light?) -> 0..1
//   depth is a layer's pseudo-depth: 0 is the back wall, 1 is closest
//   to camera. With no focus plane on the light, nearer layers catch
//   more light and the background keeps a floor of spill. If the light
//   carries a `depth` of its own, layers near that plane answer most
//   and the rest fall away either side of it.
//
// blendLight(base, lightColour, intensity) -> colour, same shape as base
//   Colours are [r, g, b] triples of 0..255 (also {r, g, b} or
//   "#rrggbb"). Screen blend: adding light only ever brightens, and no
//   channel ever leaves 0..255. Intensity 0 is no light, 1 is full;
//   values above 1 overdrive toward white.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { windowLightAt, depthFalloff, blendLight } from '../src/silhouette.js';

const EPS = 1e-9;

function between(value, low, high, message) {
  assert.ok(
    value >= low - EPS && value <= high + EPS,
    message ?? `expected ${value} to be between ${low} and ${high}`,
  );
}

const WINDOW = {
  x: 0.5,
  y: 0.5,
  w: 0.4,
  h: 0.6,
  softness: 0.1,
  blinds: 0,
  angle: 0,
};

// --- windowLightAt: the shape of the light -------------------------------

test('the centre of the window is fully lit', () => {
  assert.ok(windowLightAt(0.5, 0.5, WINDOW) > 0.95);
});

test('far from the window is dark', () => {
  assert.ok(windowLightAt(0, 0, WINDOW) < 0.05);
  assert.ok(windowLightAt(1, 1, WINDOW) < 0.05);
  assert.ok(windowLightAt(0.02, 0.98, WINDOW) < 0.05);
});

test('inside the window is brighter than outside it', () => {
  const inside = windowLightAt(0.5, 0.5, WINDOW);
  const outside = windowLightAt(0.95, 0.5, WINDOW);
  assert.ok(inside > outside + 0.5, `inside ${inside}, outside ${outside}`);
});

test('a wider window lights points a narrow one misses', () => {
  const narrow = { ...WINDOW, w: 0.2, softness: 0.03 };
  const wide = { ...WINDOW, w: 0.8, softness: 0.03 };
  // x = 0.78 is well outside the narrow window, well inside the wide one.
  assert.ok(windowLightAt(0.78, 0.5, narrow) < 0.1);
  assert.ok(windowLightAt(0.78, 0.5, wide) > 0.9);
});

test('an untilted window is symmetric left to right', () => {
  for (const dx of [0.05, 0.15, 0.25, 0.4]) {
    const left = windowLightAt(0.5 - dx, 0.42, WINDOW);
    const right = windowLightAt(0.5 + dx, 0.42, WINDOW);
    assert.ok(Math.abs(left - right) < 1e-6, `dx ${dx}: ${left} vs ${right}`);
  }
});

test('tilting the window by a quarter turn swaps its axes', () => {
  const tall = { ...WINDOW, w: 0.2, h: 0.8, softness: 0.03 };
  const turned = { ...tall, angle: Math.PI / 2 };

  // Above the centre: inside the tall window, outside the turned one.
  assert.ok(windowLightAt(0.5, 0.2, tall) > 0.9);
  assert.ok(windowLightAt(0.5, 0.2, turned) < 0.1);
  // Beside the centre: the reverse.
  assert.ok(windowLightAt(0.8, 0.5, tall) < 0.1);
  assert.ok(windowLightAt(0.8, 0.5, turned) > 0.9);
});

test('window light stays within 0..1 everywhere', () => {
  const lights = [
    WINDOW,
    { ...WINDOW, softness: 0 },
    { ...WINDOW, softness: 0.6 },
    { ...WINDOW, blinds: 9 },
    { ...WINDOW, blinds: true },
    { ...WINDOW, angle: 0.7, blinds: 4, softness: 0.25 },
    { x: 0.1, y: 0.9, w: 1.4, h: 0.3, softness: 0.2, blinds: 3, angle: -0.4 },
  ];
  for (const light of lights) {
    for (let x = -0.1; x <= 1.1; x += 0.05) {
      for (let y = -0.1; y <= 1.1; y += 0.05) {
        between(windowLightAt(x, y, light), 0, 1);
      }
    }
  }
});

// --- windowLightAt: softness feathers the edge ---------------------------

test('softness spills light just past the edge', () => {
  // The window's right edge sits at x = 0.7.
  const hard = { ...WINDOW, softness: 0 };
  const soft = { ...WINDOW, softness: 0.3 };
  assert.ok(windowLightAt(0.78, 0.5, hard) < 0.05);
  assert.ok(
    windowLightAt(0.78, 0.5, soft) > windowLightAt(0.78, 0.5, hard) + 0.05,
    'a feathered edge should reach past the hard edge',
  );
});

test('softness also takes light away just inside the edge', () => {
  const hard = { ...WINDOW, softness: 0 };
  const soft = { ...WINDOW, softness: 0.3 };
  assert.ok(windowLightAt(0.62, 0.5, hard) > 0.95);
  assert.ok(windowLightAt(0.62, 0.5, soft) < windowLightAt(0.62, 0.5, hard));
});

test('the feather is a gradient, not a step or a cliff', () => {
  const soft = { ...WINDOW, softness: 0.3 };
  let previous = Infinity;
  for (let x = 0.5; x <= 0.98; x += 0.04) {
    const value = windowLightAt(x, 0.5, soft);
    assert.ok(value <= previous + EPS, `rose again at x=${x.toFixed(2)}`);
    previous = value;
  }
  // Mid-feather, on the edge itself, the light is roughly half strength.
  between(windowLightAt(0.7, 0.5, soft), 0.2, 0.8);
});

// --- windowLightAt: blinds stripe the light ------------------------------

test('blinds cut the window into bright gaps and dark slats', () => {
  const open = { ...WINDOW, w: 0.6, h: 0.8, softness: 0.04, blinds: 0 };
  const blinded = { ...open, blinds: 6 };

  const samples = [];
  for (let y = 0.15; y <= 0.85; y += 0.01) {
    samples.push(windowLightAt(0.5, y, blinded));
    // A slat can only block light, never add to the open window.
    assert.ok(
      windowLightAt(0.5, y, blinded) <= windowLightAt(0.5, y, open) + EPS,
      `blinds added light at y=${y.toFixed(2)}`,
    );
  }

  const brightest = Math.max(...samples);
  const darkest = Math.min(...samples);
  assert.ok(brightest > 0.9, `gaps should stay bright, got ${brightest}`);
  assert.ok(darkest < 0.55, `slats should cut deep, got ${darkest}`);

  // And it should actually stripe — several alternations down the window,
  // not one broad shadow.
  const mid = (brightest + darkest) / 2;
  let crossings = 0;
  for (let i = 1; i < samples.length; i += 1) {
    if ((samples[i - 1] - mid) * (samples[i] - mid) < 0) crossings += 1;
  }
  assert.ok(crossings >= 4, `expected striping, saw ${crossings} crossings`);
});

test('an open window has no striping', () => {
  const open = { ...WINDOW, w: 0.6, h: 0.8, softness: 0.04, blinds: 0 };
  for (let y = 0.2; y <= 0.8; y += 0.05) {
    assert.ok(windowLightAt(0.5, y, open) > 0.9, `dip at y=${y.toFixed(2)}`);
  }
});

// --- depthFalloff: layers answer the light by depth ----------------------

test('nearer layers catch more light than the back wall', () => {
  // No focus plane: the face in front takes the full hit, the wall
  // behind keeps only spill. That difference is what sells the depth.
  const wall = depthFalloff(0);
  const midground = depthFalloff(0.5);
  const subject = depthFalloff(1);
  assert.ok(subject > midground, `subject ${subject}, mid ${midground}`);
  assert.ok(midground > wall, `mid ${midground}, wall ${wall}`);
  assert.ok(Math.abs(subject - 1) < 0.01);
  assert.ok(wall > 0, 'the background keeps a floor of spill');
  assert.ok(wall < 0.6, `wall should sit well down, got ${wall}`);
});

test('a focussed light is at full strength on its own plane', () => {
  assert.ok(Math.abs(depthFalloff(0.8, { depth: 0.8 }) - 1) < 0.01);
  assert.ok(Math.abs(depthFalloff(0.1, { depth: 0.1 }) - 1) < 0.01);
});

test('a focussed light falls away either side of its plane', () => {
  // Headlights focussed on the back wall: the subject in front of it
  // answers far less, so the sweep passes behind them.
  const wall = depthFalloff(0.1, { depth: 0.1 });
  const subject = depthFalloff(0.85, { depth: 0.1 });
  assert.ok(subject < wall - 0.4, `subject ${subject}, wall ${wall}`);

  // And the falloff is gradual with distance from the plane.
  const depths = [0.5, 0.65, 0.8, 1.0];
  const values = depths.map((depth) => depthFalloff(depth, { depth: 0.5 }));
  for (let i = 1; i < values.length; i += 1) {
    assert.ok(
      values[i] < values[i - 1],
      `depth ${depths[i]} (${values[i]}) not darker than ${depths[i - 1]} (${values[i - 1]})`,
    );
  }
});

test('depth falloff stays within 0..1', () => {
  const lights = [undefined, {}, { depth: 0 }, { depth: 0.5 }, { depth: 1 }];
  for (const light of lights) {
    for (let depth = -0.2; depth <= 1.2; depth += 0.05) {
      between(depthFalloff(depth, light), 0, 1);
    }
  }
});

// --- blendLight: adding light to a pixel ---------------------------------

test('intensity 0 leaves the plate untouched', () => {
  const base = [51, 115, 179];
  assert.deepEqual(blendLight(base, [255, 255, 255], 0), base);
});

test('full white light at full intensity reaches white', () => {
  assert.deepEqual(blendLight([0, 0, 0], [255, 255, 255], 1), [255, 255, 255]);
});

test('adding light to mid-grey brightens it', () => {
  // Screen behaviour: light on light gets brighter, it does not average.
  const lit = blendLight([128, 128, 128], [128, 128, 128], 1);
  for (const channel of lit) assert.ok(channel > 160, `got ${channel}`);
});

test('light never darkens the plate', () => {
  const bases = [
    [0, 0, 0],
    [77, 26, 153],
    [230, 217, 204],
    [255, 255, 255],
  ];
  const lights = [
    [0, 0, 0],
    [255, 217, 153],
    [102, 153, 255],
  ];
  for (const base of bases) {
    for (const light of lights) {
      const lit = blendLight(base, light, 0.7);
      lit.forEach((channel, i) => {
        assert.ok(channel >= base[i], `${lit} darker than ${base}`);
      });
    }
  }
});

test('the dimmer is monotonic: more intensity, more light', () => {
  const base = [38, 38, 38];
  const light = [255, 230, 191];
  let previous = -Infinity;
  for (const intensity of [0, 0.25, 0.5, 0.75, 1]) {
    const [red] = blendLight(base, light, intensity);
    assert.ok(red >= previous, `dimmed at intensity ${intensity}`);
    previous = red;
  }
  assert.ok(previous > base[0] + 80);
});

test('warm light warms: channels follow the gel', () => {
  const lit = blendLight([0, 0, 0], [255, 128, 0], 0.8);
  assert.ok(lit[0] > lit[1], `red ${lit[0]} should lead green ${lit[1]}`);
  assert.ok(lit[1] > lit[2], `green ${lit[1]} should lead blue ${lit[2]}`);
  assert.equal(lit[2], 0, 'no blue in the gel, no blue in the light');
});

test('blending is bounded, whatever it is fed', () => {
  const cases = [
    [[230, 51, 0], [255, 255, 255], 1],
    [[230, 51, 0], [255, 255, 255], 5],
    [[255, 255, 255], [255, 0, 0], 2],
    [[128, 128, 128], [255, 255, 255], 1.5],
  ];
  for (const [base, light, intensity] of cases) {
    for (const channel of blendLight(base, light, intensity)) {
      between(channel, 0, 255);
    }
  }
  // Overdrive is clamped, not extrapolated past white.
  const base = [51, 77, 102];
  assert.deepEqual(blendLight(base, [255, 255, 255], -1), base);
  assert.deepEqual(
    blendLight(base, [255, 255, 255], 5),
    blendLight(base, [255, 255, 255], 2),
  );
});

test('colours come back in the shape they went in', () => {
  assert.equal(blendLight('#000000', '#ffffff', 1), '#ffffff');
  assert.deepEqual(
    blendLight({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }, 1),
    { r: 255, g: 255, b: 255 },
  );
});

test('blending does not mutate its inputs', () => {
  const base = [51, 77, 102];
  const light = [255, 217, 153];
  blendLight(base, light, 0.8);
  assert.deepEqual(base, [51, 77, 102]);
  assert.deepEqual(light, [255, 217, 153]);
});
