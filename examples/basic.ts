/**
 * Silhouette, end to end: a rig, a depth map, a lit plate.
 *
 * Run with a TypeScript-aware runtime, e.g. `npx tsx examples/basic.ts`,
 * or drop `renderPlate` into a page. The library is dependency-free ES
 * modules; this file is a sketch, not a build step.
 */

import {
  compositePixel,
  createLight,
  defaultRig,
  headlightsPass,
  sampleRig,
  type Rig,
} from '../src/index';

/** Pseudo-depth at a normalised point: 0 back wall, 1 closest to camera. */
export type DepthAt = (x: number, y: number) => number;

/**
 * Light a plate in place on the CPU. `plate` is canvas ImageData;
 * `depthAt` is your painted layers, an estimated depth map, or
 * LayeredDepthProvider's output — compositePixel cannot tell the
 * difference, and shouldn't have to. For video, SilhouetteRenderer
 * does the same maths on the GPU.
 */
export function renderPlate(
  plate: ImageData,
  depthAt: DepthAt,
  rig: Rig,
): ImageData {
  const { data, width, height } = plate;
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const x = px / width;
      const y = py / height;
      const i = (py * width + px) * 4;
      const [r, g, b] = compositePixel(
        [data[i]!, data[i + 1]!, data[i + 2]!],
        depthAt(x, y),
        rig,
        undefined,
        x,
        y,
      );
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }
  }
  return plate;
}

// --- Staging it -------------------------------------------------------
// A locked-off interview: wall at 0.1, subject at 0.85. In a real
// session depthAt reads painted masks or an estimated map; here a rough
// ellipse stands in for the subject so the example runs anywhere.

const interviewDepth: DepthAt = (x, y) => {
  const dx = (x - 0.5) / 0.22;
  const dy = (y - 0.55) / 0.42;
  return dx * dx + dy * dy < 1 ? 0.85 : 0.1;
};

/** Late sun through blinds, focussed near the subject. */
export const afternoon: Rig = {
  // Ambient is a multiplier on the plate: 0.85 keeps the room readable
  // where the window does not reach.
  ambient: 0.85,
  lights: [
    createLight('window', {
      x: 0.42,
      y: 0.4,
      width: 0.5,
      height: 0.75,
      angle: 0.06,
      softness: 0.14,
      blinds: 6,
      focusDepth: 0.8,
      color: [255, 217, 153],
      intensity: 0.55,
    }),
  ],
};

// The two moves the tool is built around are presets: sample the rig at
// any second and hand it to the renderer. Headlights peak mid-crossing
// and are gone by the end; focussed on the wall, they pass behind the
// subject instead of flattening their face.
const pass = headlightsPass();
for (const t of [0, pass.duration / 2, pass.duration]) {
  const rig = sampleRig(pass.rig, pass.keyframes, t);
  const light = rig.lights[0]!;
  console.log(
    `t=${t.toFixed(2)}s  headlights x=${light.x.toFixed(2)}  ` +
      `intensity=${light.intensity.toFixed(2)}`,
  );
}

console.log('default rig ambient', defaultRig().ambient);

// In a page:
//   const ctx = canvas.getContext('2d')!;
//   const plate = ctx.getImageData(0, 0, canvas.width, canvas.height);
//   ctx.putImageData(renderPlate(plate, interviewDepth, afternoon), 0, 0);
export { interviewDepth };
