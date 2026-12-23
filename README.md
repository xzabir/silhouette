# Silhouette

[![CI](https://github.com/xzabir/silhouette/actions/workflows/ci.yml/badge.svg)](https://github.com/xzabir/silhouette/actions/workflows/ci.yml) [![MIT](https://img.shields.io/badge/license-MIT-e8e0d0.svg)](LICENSE)

Light is the cheapest production design there is. A bare wall, a window
frame thrown across it, and suddenly the room has a time of day.

Silhouette is a virtual lighting studio for footage you already have. The
interview is shot, the subject has gone home, and the frame is flatter than
you remember it. So you draw the window that should have been there. You
move a patch of late sun across a face. You project type onto a jacket.
You let a pair of headlights sweep the wall behind someone mid-sentence,
and the static shot stops feeling static.

It is a depth-aware relighting compositor: lights are shapes placed in the
frame, given a focus plane in depth, keyframed over time, and blended over
your plate. Nothing is re-shot and nothing is re-rendered from a 3D scene.
It is lighting as a layer, the way a colourist would want it — reversible,
keyframable, and honest about what it is.

## The looks

Nobody opens a tool to stare at sliders, so the studio opens with looks —
full rigs, gelled and levelled, ready to drag around:

- **Golden hour** — late sun, blinds half open. The opening look.
- **Noir blinds** — hard stripes, no mercy, the room pulled down so the
  slats do the acting.
- **Moonlight** — a cool window and a quiet room; the practical keeps
  the warmth.
- **Neon practical** — a sign outside the window, pink on the wall.
- **Window, afternoon** — one window drifting over sixteen seconds,
  slowly enough that the audience feels it rather than sees it.
- **Passing headlights** — a wide, cool sweep that crosses the wall
  behind the subject and leaves. Two and a half seconds, in and out. See
  [`examples/interview-headlights.md`](examples/interview-headlights.md)
  for the recipe.
- **Sunday morning** — soft stripes, tea going cold.

Underneath, four kinds of light: `window` (a feathered rectangle, cut by
blinds), `sun` (a smaller, warmer, harder elliptical patch),
`headlights` (twin lobes with a faint wash between them), and
`projection` (a gobo — a shape or a word thrown across clothing or a
wall; type you can read is a graphic, type you almost can't is lighting).

## Try it

**[Open the demo](https://xzabir.github.io/silhouette/)** — drag the key
window across the drawn interview, cut it with blinds, press play and let
the sun drift before the headlights pass. Or run it locally:

```sh
npm install
npm run dev     # the studio, with hot reload
npm run build   # library -> dist/index.js, with types
```

The demo is a drawn interview scene in pseudo-depth layers — wall, set,
subject, foreground — lit by a four-light rig you can grab: key window,
sun patch, headlights, practical. Dimmer board, gel drawer, looks, an
eight-second timeline, a depth view, PNG frame export, WebM recording.
You can also upload a still as the plate and light that instead; its
depth is estimated by the bundled pseudo-depth heuristic (brighter and
lower reads nearer), which is exactly the part real depth estimation
has to earn — see the roadmap.

Not on npm yet. Clone it, build it, import `src/index.ts` (or the built
`dist/index.js`). No runtime dependencies.

## The honest part: this is 2.5D

Silhouette does not know the geometry of your shot. There is no mesh of
the face, no ray tracing, no shadow that wraps around a nose because the
nose is really there. It works like this:

Depth is one number per pixel, normalised: `0` is the back wall, `1` is
closest to camera. It comes from a `DepthProvider` — painted layers, the
bundled pseudo-depth heuristic, or a real depth model behind the same
interface later. Each light is a shape in the frame plus a depth
response. By default, nearer layers catch more of a light and the
background keeps only a floor of spill — the same window reads brighter
across a face than on the wall behind it, and that difference is what
sells the depth. A light can also carry a focus plane (`focusDepth`):
layers near that depth answer most, and the rest fall away either side
of it. Focus the headlights on the back wall and they sweep behind the
subject while the subject answers far less — no blown-out forehead.
Focus a projector on the subject's depth and the type lands on their
clothing while the wall behind stays down.

The pattern also shifts a little with depth (`parallax`), so it rakes
across layers the way a real window shape would. That, plus the depth
response, is the whole trick. It is a good trick. It is not physics.

What it cannot do, yet:

- **Occlusion is only as good as your depth map.** A soft, fringed
  subject edge will halo the moment a bright shape crosses it.
  Rotoscoping discipline still applies.
- **No self-shadowing.** Light does not model around a cheekbone. It
  adds brightness in a shape; the modelling already in the plate has to
  carry the rest. This is why Silhouette works best as an accent over a
  decently lit shot, not as a rescue for a badly lit one.
- **Spill is a floor, not physics.** Every layer keeps a little of every
  light, the way a real room never quite lets a wall go black — but
  there is no true bounce. If you want light wrapping up off the floor,
  you add a second, weaker, warmer light and pretend. (Everyone
  pretends. That's lighting.)
- **Pseudo-depth is a heuristic.** Luminance plus a vertical gradient,
  blurred toward layers. A bright window in shot will read as
  foreground. The interface is ready for a real estimator; the bundled
  one is a stand-in with its failure modes written down in
  [`docs/depth.md`](docs/depth.md).

## Controls

Every light is a shape with a position in the frame and, optionally, a
plane in depth. Coordinates are normalised: `0,0` is top-left, `1,1` is
bottom-right, so a setup survives a change of resolution. One `Light`
shape everywhere — core, studio, presets on disk:

| Field             | What it does                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `id`, `kind`      | Name, and one of `window`, `sun`, `headlights`, `projection`.                                       |
| `x`, `y`          | Centre of the light in the frame. May sit off-frame — headlights have to come from somewhere.       |
| `width`, `height` | Size of the shape, as fractions of the frame.                                                       |
| `angle`           | Tilt, in radians. A few degrees reads as afternoon.                                                 |
| `intensity`       | The dimmer. `0` off, `1` full, above `1` overdrives toward white like a blown-out practical.        |
| `color`           | The gel, as `[r, g, b]` in 0–255. Warm for sun, cool for headlights, whatever the gel drawer holds. |
| `softness`        | Feather on the edge — diffusion. `0` is a hard cut of light; higher values melt the edge.           |
| `blinds`          | Slat count cutting the shape into stripes. Absent or `0` is open glass.                             |
| `focusDepth`      | Optional focus plane, `0` (back wall) to `1` (camera). Absent: nearer layers simply catch more.     |
| `parallax`        | How far the pattern shifts with depth. Default `0.06`.                                              |
| `text`            | The word a projection throws.                                                                       |
| `sweep`           | A built-in move: centre travels over `duration` seconds, once or ping-ponging.                      |

A rig is `{ lights, ambient }`. `ambient` is a multiplier on the plate
itself, applied before any light: `1` leaves the plate untouched, `0`
is a black room. The default rig uses `0.85` — the shot stays readable
where the window does not reach, and the light reads as an event on top
of it. Pull it toward `0.45` for a night interior where the window
should do most of the work.

A note on softness, from experience: real windows are never as hard as
people draw them, and never as soft as people feather them. Start harder
than feels right, then add diffusion until the edge stops announcing
itself.

## The maths, briefly

Per pixel, the render is one line — shape × depth × dimmer, screened
over the ambient-dimmed plate:

```ts
import {
  compositePixel,
  createLight,
  normalizeLight,
  shapeMask,
  depthResponse,
} from './src/index';

const light = createLight('window', {
  x: 0.5,
  y: 0.4, // centre of the window
  width: 0.45,
  height: 0.7,
  softness: 0.18, // feathered edge
  blinds: 6, // six slats
  angle: 0.06, // a slight tilt, radians
  focusDepth: 0.8, // focussed near the subject
  color: [255, 217, 153], // late sun
  intensity: 0.8,
});

const normalised = normalizeLight(light);
shapeMask(0.5, 0.4, normalised); // 1 — centre of the window
depthResponse(0.85, normalised); // ~0.99 — the subject answers
depthResponse(0.1, normalised); // ~0.43 — the wall keeps spill

// Or the whole pixel at once: ambient, every light, screen blend.
compositePixel(
  [26, 26, 26],
  0.85,
  { lights: [light], ambient: 0.85 },
  undefined,
  0.5,
  0.4,
);
// -> roughly [136, 119, 91]: the dark plate, warmed by the window
```

`compositePixel` is the CPU reference. `SilhouetteRenderer` runs the
same formulas in a fragment shader — same masks, same depth response,
same blend — so a pixel composited either way matches. The thinking is
in [`docs/lighting-model.md`](docs/lighting-model.md) and
[`docs/depth.md`](docs/depth.md).

## Quickstart: light a plate yourself

```ts
import { SilhouetteRenderer, headlightsPass, sampleRig } from './src/index';

const renderer = new SilhouetteRenderer(canvas, {
  preserveDrawingBuffer: true, // so exports read the frame you drew
});
renderer.setPlate(image); // image, canvas, bitmap, video
renderer.setDepth(depthMap); // Float32Array or DepthMap

const pass = headlightsPass();
function frame(t: number) {
  // Keyframes are sampled, not stepped: ask what the rig looks like
  // at any second — scrubbing either way is free.
  renderer.render(sampleRig(pass.rig, pass.keyframes, t), t);
}
```

No WebGL2, or one pixel at a time? `compositePixel` over an ImageData
loop is the same compositor; [`examples/basic.ts`](examples/basic.ts)
is that loop, typed.

Keyframes are `{ time, light, easing? }`: time in **seconds**, `light`
a patch naming the light it moves (`light.id`), resolved over the rig's
light and interpolated between. Angles travel the short way round.
Presets bundle a rig with its keyframes and duration; `presets` is the
full menu, `windowAfternoon()` and `headlightsPass()` the two moves.

## Saving and printing

```ts
import {
  exportPresetJSON,
  parsePreset,
  recordWebM,
  downloadBlob,
  ffmpegCommand,
} from './src/index';

const json = exportPresetJSON(headlightsPass()); // a file you can keep
const preset = parsePreset(json); // validated, or PresetError

const take = await recordWebM(canvas, 8000, (elapsedMs) => {
  frame(elapsedMs / 1000); // paint as it records
});
downloadBlob(take, 'relit.webm');

ffmpegCommand('relit.webm', 'relit.mp4'); // the transcode, spelled out
```

Preset files carry the core shapes exactly — seconds, `light` patches,
`width`/`height`, `[r, g, b]` — and parsing refuses anything else with
the field named, rather than quietly misreading a saved look.

## API

Everything public is exported from `src/index.ts`.

| Area        | Exports                                                                                                                                                                                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Rigs        | `createLight`, `defaultRig`, `addLight`, `sampleRig`, `presets`, `goldenHour`, `noirBlinds`, `moonlight`, `neonPractical`, `sundayMorning`, `windowAfternoon`, `headlightsPass`                                                                                                |
| Renderer    | `SilhouetteRenderer` (`setPlate`, `setDepth`, `setGobo`, `resize`, `render`, `dispose`), `WebGL2UnavailableError`                                                                                                                                                              |
| Light maths | `compositePixel`, `normalizeLight`, `normalizeRig`, `shapeMask`, `lightFalloff`, `depthResponse` (alias `depthFalloff`), `screenBlend`, `blindsMask`, `goboMask`, `radialFalloff`, `lightPositionAt`, `shadowOffset`, `castDirection`, `ambientOf`, `parseColor`, `MAX_LIGHTS` |
| Depth       | `LayeredDepthProvider`, `pseudoDepthFromPixels`, `boxBlurDepth`, `flatDepth`, `depthAt`, and the `DepthProvider` interface to implement your own                                                                                                                               |
| Exporters   | `exportPresetJSON`, `parsePreset`, `PresetError`, `recordWebM`, `isWebMRecordingSupported`, `downloadBlob`, `downloadText`, `ffmpegCommand` — also grouped under `exporters`                                                                                                   |
| Types       | `Light`, `Rig`, `LightKeyframe`, `RigPreset`, `LightKind`, `LightSweep`, `Rgb`, `DepthMap`, …                                                                                                                                                                                  |

Coordinates are normalised to the frame, depths to `0..1`, times to
seconds. The maths clamps rather than throws — a light dragged off-frame
should fade out, not crash the render. Preset parsing is the exception:
a file that is not what it claims to be gets refused, loudly.

## Running the tests

```sh
npm install
npm run typecheck
npm test
npm run lint
npm run build        # library -> dist/
npm run build:demo   # studio -> dist-demo/ (what Pages deploys)
```

The tests pin down the behaviour a lighting tool has to get right: the
centre of the window is bright, the far corner keeps only ambient,
blinds actually stripe, nearer depth answers harder, keyframes
interpolate and hold, and a preset round-trips as the same rig it was.

## Roadmap

In the order the work earns its keep:

1. **Monocular depth estimation** — a real depth model behind the
   `DepthProvider` interface, so depth is read from the plate instead
   of estimated by luminance and hope. The heuristic becomes a fallback.
2. **Video plates as a first-class path** — temporal consistency so the
   light doesn't crawl between frames, and frame-sequence export next
   to the WebM take.
3. **Normal estimation** — surface direction, so light can model around
   a face instead of just landing on it, and a window to camera-left
   genuinely falls off across a cheek.
4. **Richer gobos** — arbitrary mask images per projection light, not
   one slide for the whole rig.

## Status

Early, and deliberately small. The core is typed and tested: rigs,
keyframes, presets, a WebGL2 renderer with a CPU reference, pseudo-depth,
and exporters for preset JSON, WebM, and the ffmpeg transcode. The
studio demo stages all of it. Depth is estimated, not measured; video
export is a canvas recording, not a render pipeline. If you want to
relight a still or a short take today, the demo will do it. If you want
to relight an interview properly, that is the road above, and it is
being walked.

## License

MIT © 2026 Zabir Hossain. See [LICENSE](LICENSE).

Light something well with it.
