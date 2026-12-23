# Depth, pseudo and otherwise

Silhouette's one real idea is that a light should know how far away
things are — or at least act as if it does. This note is about how
that acting works today, where it breaks, and what replaces it.

## The convention

Depth is a number per pixel, normalised:

- `0` — the back wall, furthest from camera
- `1` — closest to camera: a foreground shoulder, a plant leaf, the
  edge of a door frame you are shooting past

A depth map is row-major floats, top row first, the same order as
ImageData, so it lines up with the plate pixel for pixel. An interview
is usually three values — wall `0.1`, subject `0.85`, maybe a
foreground element at `1` — whether they come from painted layers, the
bundled heuristic, or a depth model. You do not need more precision
than that, and pretending to have it does not help. What sells depth
is not accuracy, it is _difference_ — the same window reading brighter
on the face than on the wall behind it.

## Two ways a layer answers

`depthResponse(depth, light)` has two moods.

**Unfocussed** (no `focusDepth` on the light): nearer layers catch
more, on a ramp from a spill floor of `0.38` at the wall to `1` at
camera. The floor matters. A real room never quite lets a wall go
black, and a window that lit the subject while leaving the background
untouched would read as a cut-out, not a room.

**Focussed** (`focusDepth` set): the light has a plane it is thrown
onto, like a projector focussed on a jacket or headlights raking a
wall. Layers on that plane answer at full strength; the response
falls away either side on a Gaussian (spread `0.38`), down to a spill
floor of `0.3`. Focus the headlights at `0.12` and the subject at
`0.85` answers far less — the sweep passes _behind_ them. Focus a
projector at `0.8` and the type lands on clothing while the wall
stays down. Same function, opposite staging.

The pattern also shifts with depth: `shadowOffset` displaces the
shape by `(depth − 0.5) × parallax` along the light's cast direction,
so the window on a near subject sits displaced from the same window
on the far wall. That displacement is the cheapest shadow cue 2.5D
has, and it is most of what stops the light reading as a sticker.

Neither mood is physics. There is no inverse-square falloff, no
bounce, no occlusion. They are the two behaviours a cinematographer
actually stages — "window light, brighter on what's near" and "thrown
light, landing on that plane" — reduced to curves that behave.

## Where depth comes from today

`DepthProvider` is the seam: `estimate(image)` resolves to one float
per pixel in `0..1`. The bundled `LayeredDepthProvider` is a
pseudo-depth heuristic, and it is honest about being one:

- **Luminance:** the lit subject is generally brighter than the wall
  behind them, so brighter reads nearer. A bright window in shot will
  read as foreground. That is the known failure mode.
- **Vertical gradient:** lower in frame is nearer, the ground-plane
  cue every painter uses. It stops a dark jacket sinking into the
  wall and gives the floor somewhere to be.

The field is blurred, then pulled part-way toward a small number of
discrete layers — fully quantised depth bands visibly when light
moves across it; fully smooth depth looks like fog. `invert` flips
the reading for plates where the bright, low part of frame is the
background. `pseudoDepthFromPixels` is the pure, synchronous core;
`flatDepth` and `depthAt` cover the painted-layer case.

Nothing in this file measures geometry. It is good enough to make a
window of light land harder on a subject than on the wall behind
them, which is the job.

## Where pseudo-depth breaks

Be honest about the seams, because the light will find them:

- **Edges are everything.** A soft, fringed subject edge gives you a
  halo the moment a bright shape crosses it. Feather masks by a pixel
  or two, no more.
- **One depth per layer means flat people.** A face at `0.85` is a
  card at `0.85`. The window will not fall off across a cheek, and a
  shoulder turned toward camera catches no more than the chest. Keep
  intensities modest on skin and let the plate's own modelling work.
- **Hair, glass, smoke** have no honest single depth. Give hair the
  subject's depth and accept the edge, or keep bright shapes off it.
- **Spill floors are a truce, not a solution.** Every layer keeps
  some of every light, so you cannot fully protect a face from a wall
  sweep — only turn it down. In practice that reads as room bounce
  and nobody complains. In theory it is a lie. Both things are true;
  lighting is full of that.

## The roadmap: reading depth instead of estimating it

1. **Monocular depth estimation.** A real model behind the
   `DepthProvider` interface: a single plate in, a per-pixel depth
   map out, normalised to the same `0..1` convention. The heuristic
   becomes a fallback and an override — a way to correct the model
   where it guesses wrong (mirrors, posters of faces, the usual
   traps) — not the main path. Nothing downstream changes:
   `depthResponse` already takes a number, it just starts receiving
   a better one per pixel.
2. **Video plates.** Depth per frame is not enough; it has to be the
   _same_ depth per frame, or the light crawls across a cheek as the
   estimate flickers. Temporal consistency — smoothing, tracking,
   keyframed corrections — is the real work, and the reason video is
   a milestone and not a checkbox.
3. **Normals, eventually.** Surface direction per pixel, so a window
   to camera-left genuinely falls off across a face instead of
   landing on it like a sticker. That is the step from 2.5D toward
   something that models — and the step where the honest limits in
   the README get rewritten, not quietly dropped.

Until then: keep the masks clean, and let difference do the work that
geometry would.
