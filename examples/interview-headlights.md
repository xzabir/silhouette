# Passing headlights in a static interview

The shot: a locked-off interview against a plain wall. Perfectly usable,
completely inert. The subject is saying something that matters and the
frame is doing nothing to help.

The fix is not a cutaway. It is weather — life happening off camera. A car
passes outside, its headlights sweep the wall behind the subject, and for
two and a half seconds the room exists in a street, at night, in a world.
Then it is gone and the interview continues. Used once, it is atmosphere.
Used every twenty seconds, it is a screensaver. Once.

This is the bundled `headlightsPass()` preset. What follows is why it is
built the way it is, and how to stage your own version.

## Setup

Depth first: subject near camera, wall far from it.

- **Subject** — depth `0.85`
- **Back wall** — depth `0.1`

The headlights are focussed on the wall's plane (`focusDepth: 0.12`), so
the subject answers far less of them. That separation is the whole trick:
real headlights through a real window would rake the wall and catch the
edge of a shoulder, not flatten the face you are trying to listen to. The
subject still keeps a floor of spill — no layer goes fully untouched,
which is as it should be in a real room — so keep the peak modest and let
the wall do the acting. Ambient sits at `0.55`: the room is dimmed to a
little over half so the sweep has somewhere to go, but the plate is
still readable before the car arrives.

## The light

| Field        | Value             | Why                                                                              |
| ------------ | ----------------- | -------------------------------------------------------------------------------- |
| `kind`       | `'headlights'`    | Twin lobes with a faint wash — a car, not a rectangle.                           |
| `width`      | `0.9`             | Wide — headlights through glass spread.                                          |
| `height`     | `0.3`             | Shorter than it is wide, like a window band.                                     |
| `softness`   | `0.4`             | Very feathered. No hard rectangle, ever.                                         |
| `angle`      | `-0.06` → `0.06`  | A whisper of tilt that levels as the car passes, so the sweep is not mechanical. |
| `focusDepth` | `0.12`            | Focussed on the wall, behind the subject.                                        |
| `color`      | `[190, 215, 255]` | Cool, slightly blue. Streetlight through glass.                                  |
| `intensity`  | keyframed         | See below. Peak `0.9` at the wall; the subject sees a fraction of it.            |

## The move

Keyframes, time in seconds, each a `light` patch naming the headlights.
Headlights do not fade in politely; they arrive, peak as the car passes
the window, and leave.

| Time  | `x`     | `y`    | intensity | Note                            |
| ----- | ------- | ------ | --------- | ------------------------------- |
| 0.0s  | `-0.45` | `0.62` | `0`       | Off frame. Nothing yet.         |
| 0.6s  | `0.18`  | `0.58` | `0.55`    | First spill on the wall's edge. |
| 1.25s | `0.52`  | `0.55` | `0.9`     | Peak. The car is at the window. |
| 1.9s  | `0.86`  | `0.58` | `0.55`    | Leaving, and dropping faster.   |
| 2.5s  | `1.45`  | `0.62` | `0`       | Gone. The room is a room again. |

Easing is `easeInOut` between keyframes: a linear move reads as a
graphic, an eased one reads as a car. The light also sinks slightly as
it crosses (`y` 0.62 → 0.55 → 0.62) — headlights sit a little above the
subject's shoulder line, and the arc keeps the sweep from feeling
railed.

If you have production sound, a faint pass-by under the dialogue sells it
more than another `0.1` of intensity ever will. If you don't, keep the
peak lower. Light with no sound source is a claim; make it a modest one.

## Making it sit in the plate

- **Match the existing key.** If the interview is lit warm from camera
  left, cool headlights from camera right give you contrast for free.
  If they fight the practicals in frame, the audience feels it before
  they see it.
- **Protect the blacks.** Ambient dims the plate and the blend only
  brightens, so the wall's shadow side stays put — good. But if the
  plate's blacks are lifted and milky, the sweep will look pasted on.
  Set the plate's black point first.
- **Grain last.** Add or match grain after the lighting pass, over the
  whole frame, so the added light and the original plate share a
  texture. This is the cheapest believability there is.
- **One pass, one moment.** Put it under a line that turns — an
  admission, a pause before an answer. Light that arrives on a thought
  looks like intention. Light that arrives on a schedule looks like a
  plugin.

## Variation: the same wall, morning

Swap the recipe, keep the depth. The `windowAfternoon()` preset is the
morning version: warm colour (`[255, 205, 150]`), blinds at `7`,
softness `0.16`, ambient `0.8`, and the move stretched to sixteen
seconds so the stripes crawl rather than sweep. The interview has not
changed. The time of day has.

## The recipe as code

```ts
import {
  SilhouetteRenderer,
  exportPresetJSON,
  headlightsPass,
  sampleRig,
} from '../src/index';

const pass = headlightsPass(); // rig + keyframes + duration (2.5s)

const renderer = new SilhouetteRenderer(canvas, {
  preserveDrawingBuffer: true,
});
renderer.setPlate(image);
renderer.setDepth(depthMap); // wall 0.1, subject 0.85

function frame(t: number) {
  // Sampled, not stepped: any second, either direction.
  renderer.render(sampleRig(pass.rig, pass.keyframes, t), t);
}

// Keep the setup for the next interview:
const saved = exportPresetJSON(pass);
```

Or stage your own car with `createLight('headlights', { focusDepth:
0.12, ... })` and keyframes of your own — the table above is the whole
animation. A CPU renderer loop is in [`basic.ts`](basic.ts); why the
subject keeps a floor of spill instead of none is in
[`../docs/depth.md`](../docs/depth.md).
