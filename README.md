# Silhouette

Light is the cheapest production design there is. A bare wall, a window
frame thrown across it, and suddenly the room has a time of day.

Silhouette is a virtual lighting studio for footage you already have. The
interview is shot, the subject has gone home, and the frame is flatter than
you remember it. So you draw the window that should have been there. You
move a patch of late sun across a face. You project type onto a jacket.
You let a pair of headlights sweep the wall behind someone mid-sentence,
and the static shot stops feeling static.

It is a depth-aware relighting compositor: lights are shapes placed in the
frame, given a depth, and blended over your plate. Nothing is re-shot and
nothing is re-rendered from a 3D scene. It is lighting as a layer, the way
a colourist would want it — reversible, keyframable, and honest about what
it is.

## The looks

Five starting points, because nobody opens a tool to stare at sliders:

- **Window light** — a soft rectangle with a direction. The workhorse.
  Feather it until it stops looking like a rectangle.
- **Blinds** — the same window, cut into slats. Hard stripes for noir,
  soft stripes for a Sunday morning. The stripe count and the softness
  do most of the acting.
- **Sun patch** — a smaller, warmer, harder-edged window that drifts.
  Animate the position slowly enough that the audience feels it rather
  than sees it.
- **Passing headlights** — a wide, cool sweep that crosses the background
  and leaves. Two and a half seconds, in and out. See
  [`examples/interview-headlights.md`](examples/interview-headlights.md)
  for the recipe.
- **Projected type** — a gobo, in the theatre sense: any shape or word
  used as the light's mask, thrown across clothing or a wall. Type you
  can read is a graphic; type you almost can't is lighting.

## Try it

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

The demo is a drawn interview scene in pseudo-depth layers — wall, set,
subject, foreground — with a window of light you can drag around it.
Blinds, colour, softness, projected text, a sunlight sweep, passing
headlights. You can also upload a still as the plate and light that
instead; an uploaded still is a single plate, so the layer separation
the drawn scene shows off is exactly what real depth estimation has to
earn (see the roadmap).

## The honest part: this is 2.5D

Silhouette does not know the geometry of your shot. There is no mesh of
the face, no ray tracing, no shadow that wraps around a nose because the
nose is really there. Version 0.1 is 2.5D, and it works like this:

You split the plate into **pseudo-depth layers** — typically subject,
midground, background wall. Each layer is a mask with a depth value
between `0` (the back wall) and `1` (closest to camera). By default,
nearer layers catch more of a light and the background keeps only a
floor of spill — the same window reads brighter and sharper across a
face than on the wall behind it, and that difference is what sells the
depth. A light can also carry a focus plane of its own: layers near
that depth answer most, and the rest fall away either side of it.

That one idea buys most of the effect. Focus the headlights on the back
wall, and they sweep behind the subject while the subject answers far
less — no blown-out forehead. Focus a projector on the subject's depth,
and the type lands on their clothing while the wall behind stays down,
the way it would if the projector were real and focussed there.

What it cannot do, yet:

- **Occlusion is only as good as your masks.** If the subject mask has a
  soft, fringed edge, the light will find it. Rotoscoping discipline
  still applies.
- **No self-shadowing.** Light does not model around a cheekbone. It
  adds brightness in a shape; the modelling already in the plate has to
  carry the rest. This is why Silhouette works best as an accent over a
  decently lit shot, not as a rescue for a badly lit one.
- **Spill is a floor, not physics.** Every layer keeps a little of every
  light, the way a real room never quite lets a wall go black — but
  there is no true bounce. If you want light wrapping up off the floor,
  you add a second, weaker, warmer light and pretend. (Everyone
  pretends. That's lighting.)

Real depth estimation is on the roadmap below. When it lands, the layers
stop being something you paint and start being something the tool reads
from the plate. The lights, controls, and blends stay the same — only
the depth map gets smarter.

## Controls

Every light is a shape with a position in the frame and a position in
depth. Coordinates are normalised: `0,0` is top-left, `1,1` is
bottom-right, so a setup survives a change of resolution.

| Control    | What it does                                                        |
|------------|---------------------------------------------------------------------|
| `x`, `y`   | Centre of the light in the frame. Keyframe these to move the sun.   |
| `w`, `h`   | Width and height of the window, as fractions of the frame.          |
| `angle`    | Tilt of the window, in radians. A few degrees reads as afternoon.  |
| `softness` | Feather on the edge — diffusion, in other words. `0` is a hard cut of light; higher values melt the edge. |
| `blinds`   | Number of slats cutting the window into stripes. `0` is open glass. |
| `depth`    | Optional focus plane, `0` (back wall) to `1` (camera). Leave it off and nearer layers simply catch more light. |
| colour     | The colour of the light, as `[r, g, b]` in 0–255, `{r, g, b}`, or `"#rrggbb"`. Warm for sun, cool for headlights, whatever the gel drawer holds. |
| intensity  | Overall strength of the blend. `0` is off, `1` is full, above `1` overdrives toward white like a blown-out practical. The dimmer. |

A note on softness, from experience: real windows are never as hard as
people draw them, and never as soft as people feather them. Start harder
than feels right, then add diffusion until the edge stops announcing
itself.

## The maths, briefly

Three small functions carry the whole effect, in
[`src/silhouette.js`](src/silhouette.js):

```js
import { windowLightAt, depthFalloff, blendLight } from './src/silhouette.js';

const light = {
  x: 0.5, y: 0.4,        // centre of the window
  w: 0.45, h: 0.7,       // size, as fractions of the frame
  softness: 0.18,        // feathered edge
  blinds: 6,             // six slats
  angle: 0.06,           // a slight tilt
  depth: 0.8,            // focussed near the subject
};

// How much of this window's light lands at a point in the frame? 0–1.
const shape = windowLightAt(0.5, 0.4, light);

// How much of it does a layer at this depth answer? Nearer layers
// catch more; a focussed light falls away either side of its plane.
const depth = depthFalloff(layerDepth, light);

// Add coloured light to a pixel. Screen blend: light only ever
// brightens, and no channel is pushed past white.
const lit = blendLight(pixel, [255, 217, 153], shape * depth * intensity);
```

Per pixel, that is the whole render: shape × depth × intensity, screened
over the plate. It runs anywhere JavaScript runs, which is rather the
point — a lighting pass you can do in a browser tab on set, not a render
farm job.

## Running the tests

```sh
node --test
```

The tests pin down the behaviour a lighting tool has to get right: the
centre of the window is bright, the far corner is dark, softness feathers
rather than shifts the edge, blinds actually stripe, and no blend ever
pushes a channel past white.

## Roadmap

In the order the work earns its keep:

1. **Monocular depth estimation** — read a depth map from a single plate
   instead of painting layers by hand. The pseudo-depth layers become a
   fallback and an override, not the main path.
2. **Video plates** — everything here is frame-shaped already; video
   means temporal consistency, so the light doesn't crawl between frames,
   plus keyframed light moves (the sun drift, the headlight sweep) as
   first-class animation rather than per-frame values.
3. **Normal estimation** — surface direction, so light can model around
   a face instead of just landing on it, and a window to camera-left
   genuinely falls off across a cheek.
4. **Gobo masks** — arbitrary shapes and projected typography as light
   masks, not just rectangles with slats.
5. **A fuller editor** — the demo has one draggable window; a real
   session wants several lights, a keyframe timeline, and a depth view
   for painting and checking the layers.

## Status

Early, and deliberately small. v0.1 is the core light maths — window
shape, depth falloff, blending — with tests, plus the browser demo: a
drawn layered scene, one draggable light, and stills you can upload as
plates. There is no video import or export yet, and depth layers are
drawn or assigned, not estimated for you. If you want to relight a
still today, the demo will do it. If you want to relight an interview,
that is the road above, and it is being walked.

## License

MIT © 2026 Zabir Hossain. See [LICENSE](LICENSE).

Light something well with it.
