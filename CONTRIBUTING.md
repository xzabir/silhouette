# Contributing

Silhouette is small on purpose: a rig, a depth map, a blend, and
strong opinions about light. Contributions that keep it that way are
the ones that land.

## Running it

```sh
npm install
npm run dev          # the studio, with hot reload
npm run typecheck    # strict, covering src, studio, tests, examples
npm test             # Vitest
npm run lint
npm run format:check
npm run build        # library -> dist/
npm run build:demo   # studio -> dist-demo/
```

Node 20+. No runtime dependencies — the core running anywhere
JavaScript runs is rather the point. Dev tooling (TypeScript, Vite,
Vitest, ESLint, Prettier) is already here; a new dependency needs a
very good reason.

## What a good change looks like

- **A look, with a recipe.** A new shape of light earns its place by
  being stageable: what shot it fixes, what the controls do, where it
  breaks. `examples/interview-headlights.md` is the shape of that.
- **Behaviour pinned by a test.** If the light should do something,
  write the test that would catch it stopping. Centre bright, corners
  keep only ambient, blinds stripe, keyframes hold at the ends, a
  preset round-trips as the same rig — that register. Tests live in
  `test/`.
- **CPU and GPU in step.** `compositePixel` is the reference the
  fragment shader mirrors. Change a formula or a constant in
  `src/core/lighting.ts` and the same change belongs in
  `src/core/renderer.ts`, in the same commit.
- **One Light shape.** Core, studio, presets, and docs all speak the
  contract in `src/core/types.ts` — seconds, radians, `width`/`height`,
  `[r, g, b]`. Tolerance for hand-edited variation lives in
  `normalizeLight` and nowhere else.
- **Honest limits, upfront.** This tool is 2.5D and says so in the
  first screenful. A feature that only works when the depth map is
  perfect should say that where a user will read it, not in a
  footnote after they've exported.
- **Small.** One idea per change. A new blend mode and a timeline
  editor in the same pull request helps nobody review either.

## Where help is most wanted

In roadmap order: monocular depth estimation behind the
`DepthProvider` interface; temporal consistency for video plates, so
estimated depth doesn't crawl between frames; normals, so light can
model around a face. If you're picking one up, open an issue first
and say how you'd stage it — the discussion about what the light
should _do_ matters more than the implementation.

## Style

TypeScript, strict. Comments that explain why rather than restate
what, names a cinematographer would recognise. Prettier decides
formatting; run `npm run format` before pushing.
