# Passing headlights in a static interview

The shot: a locked-off interview against a plain wall. Perfectly usable,
completely inert. The subject is saying something that matters and the
frame is doing nothing to help.

The fix is not a cutaway. It is weather — life happening off camera. A car
passes outside, its headlights sweep the wall behind the subject, and for
two and a half seconds the room exists in a street, at night, in a world.
Then it is gone and the interview continues. Used once, it is atmosphere.
Used every twenty seconds, it is a screensaver. Once.

## Setup

Split the plate into two pseudo-depth layers:

- **Subject** — depth `0.85` (near camera)
- **Back wall** — depth `0.1`

The headlights are focussed on the wall's plane, so the subject answers
far less of them. That separation is the whole trick: real headlights
through a real window would rake the wall and catch the edge of a
shoulder, not flatten the face you are trying to listen to. The subject
still keeps a floor of spill — no layer goes fully untouched, which is
as it should be in a real room — so keep the peak modest and let the
wall do the acting.

## The light

| Control    | Value        | Why                                              |
|------------|--------------|--------------------------------------------------|
| `w`        | `0.55`       | Wide — headlights through glass spread.          |
| `h`        | `0.45`       | Shorter than it is wide, like a window band.     |
| `softness` | `0.22`       | Very feathered. No hard rectangle, ever.         |
| `blinds`   | `0`          | Open glass. Slats would make it a different film. |
| `angle`    | `-0.05`      | A whisper of tilt, so the sweep is not mechanical. |
| `depth`    | `0.1`        | Focussed on the wall, behind the subject.        |
| colour     | `[191, 217, 255]` | Cool, slightly blue. Streetlight through glass. |
| intensity  | keyframed    | See below. Peak around `0.55`, not `1`.          |

## The move

Animate `x` across the frame and the intensity as an envelope, over about
2.5 seconds. Headlights do not fade in politely; they arrive, peak as the
car passes the window, and leave faster than they came.

| Time  | `x`    | intensity | Note                                 |
|-------|--------|----------|---------------------------------------|
| 0.0s  | `-0.2` | `0`      | Off frame. Nothing yet.               |
| 0.6s  | `0.15` | `0.25`   | First spill on the wall's edge.       |
| 1.2s  | `0.5`  | `0.55`   | Peak. The car is at the window.       |
| 1.8s  | `0.85` | `0.3`    | Leaving, and dropping faster.         |
| 2.5s  | `1.2`  | `0`      | Gone. The room is a room again.       |

Keep `y` fixed around `0.42` — headlights sit a little above the
subject's shoulder line in frame. Ease the position so the sweep slows
slightly at peak; a linear move reads as a graphic, an eased one reads
as a car.

If you have production sound, a faint pass-by under the dialogue sells it
more than another `0.1` of intensity ever will. If you don't, keep the peak
lower. Light with no sound source is a claim; make it a modest one.

## Making it sit in the plate

- **Match the existing key.** If the interview is lit warm from camera
  left, cool headlights from camera right give you contrast for free.
  If they fight the practicals in frame, the audience feels it before
  they see it.
- **Protect the blacks.** The blend only brightens, so the wall's shadow
  side stays put — good. But if the plate's blacks are lifted and milky,
  the sweep will look pasted on. Set the plate's black point first.
- **Grain last.** Add or match grain after the lighting pass, over the
  whole frame, so the added light and the original plate share a texture.
  This is the cheapest believability there is.
- **One pass, one moment.** Put it under a line that turns — an admission,
  a pause before an answer. Light that arrives on a thought looks like
  intention. Light that arrives on a schedule looks like a plugin.

## Variation: the same wall, morning

Swap the recipe, keep the layers. Warm colour (`[255, 217, 153]`), blinds
at `6`, softness down to `0.08`, intensity peaking at `0.4`, and stretch
the move to twenty seconds so the stripes crawl rather than sweep. The
interview has not changed. The time of day has.
