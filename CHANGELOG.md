# Changelog

Notable changes, newest first. Versions are small and honest; a
number goes up when the light behaves differently, not when the
README does.

## Unreleased

- Rebuilt in TypeScript: a typed core (`src/core`), exporters
  (`src/exporters`), and a studio playground, built with Vite. The
  public API is `src/index.ts`; `npm run build` emits `dist/index.js`
  with declarations, `npm run build:demo` emits the studio GitHub
  Pages deploys.
- One `Light` shape everywhere: `width`/`height`, `[r, g, b]` colour
  in 0–255, blinds as a slat count, angle in radians, optional
  `focusDepth`, `parallax`, `text`, and `sweep`. Keyframes are
  `{time, light, easing}` with time in seconds.
- Rigs and presets: `createLight`, `defaultRig` (ambient `0.85` — a
  plate multiplier, not a black room), `addLight`, `sampleRig`, and
  the bundled looks (`goldenHour`, `noirBlinds`, `moonlight`,
  `neonPractical`, `sundayMorning`) alongside the keyframed moves
  (`windowAfternoon`, `headlightsPass`), all in `presets`.
- `SilhouetteRenderer`: the rig composited over a plate in WebGL2,
  mirroring the CPU reference (`compositePixel`) formula for formula.
- Depth behind an interface: `DepthProvider`, with the bundled
  `LayeredDepthProvider` pseudo-depth heuristic and its failure modes
  documented.
- Exporters: preset JSON (`exportPresetJSON`/`parsePreset`, validated
  against the core contract — old spellings are refused with the field
  named), WebM recording (`recordWebM`), download helpers, and
  `ffmpegCommand` for the MP4 transcode.
- CI (typecheck, lint, format, tests, both builds on Node 22) and
  GitHub Pages deploying the built studio.

## 0.1.0 — 2026-12-23

First light.

- Core maths in plain JavaScript, no dependencies: `windowLightAt`
  (rotated window shape, feathered edge, blinds), `depthFalloff`
  (nearer layers catch more; optional focus plane), `blendLight`
  (screen blend, colours as array, object, or hex).
- Browser demo: a drawn interview in pseudo-depth layers with a
  draggable window, blinds, colour, softness, projected text, a
  sunlight sweep, passing headlights — and your own still as a plate.
- `examples/interview-headlights.md`: the headlight recipe, timed.
- Tests pinning the behaviour a lighting tool has to get right:
  centre bright, corners dark, softness feathers rather than shifts,
  blinds stripe, no channel past white.

Known limits, on purpose and in the open: this is 2.5D. Depth layers
are painted or assigned, not estimated; there is no video import or
export, no self-shadowing, and occlusion is only as good as your
masks. Monocular depth and video plates are the road — see the
roadmap in the README.
