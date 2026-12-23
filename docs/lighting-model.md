# The lighting model

Notes on why Silhouette is built the way it is, for anyone about to
argue with it. Argue — but argue with the actual model.

## Light as a layer, not a scene

A real relighting system rebuilds the room: geometry, materials, a
renderer, and a prayer that the plate matches. Silhouette refuses.
The plate is finished; the subject has gone home. What a colourist
actually reaches for in that situation is a shape of light, a colour,
a dimmer, and a way to keep it off the face. So that is the whole
instrument.

Per pixel, the render is one line:

```
amount = shapeMask(x, y, light)        // the shape
       * depthResponse(depth, light)   // who answers
       * intensity                     // the dimmer
pixel  = screenBlend(plate * ambient, colour, amount)
```

Shape, depth, dimmer, over a plate first multiplied by the rig's
ambient. Every look in the README — window, blinds, sun patch,
headlights, projected type — is those terms with different manners.
`compositePixel` runs the whole line on the CPU; the fragment shader in
`SilhouetteRenderer` mirrors it formula for formula, constants
included, so the two never disagree about where the sun is.

## The shape: a window, honestly

A window light is a rotated rectangle with a feathered edge, measured
by signed distance so the feather is even on corners as well as sides.
`softness` is diffusion: `0` is a hard gobo cut, wide values are light
through sheer curtains or a defocused projector. The feather straddles
the edge — half the softness inside, half out — so widening diffusion
does not move the window, it just stops announcing where it ends.

Blinds are a cosine cut along the window's local vertical, raised to a
power so the bright bands stay bright and the slats cut deep, with an
8% floor because blinds leak. Slats rotate with the window; a tilted
window with level blinds would be a lie the eye catches instantly.

The other kinds are the same idea in different clothes. A sun patch is
an elliptical falloff, smaller and harder. Headlights are twin lobes
with a faint wash between them, screen-combined so the overlap
brightens without clipping. A projection is the rectangle again, cut
by a gobo mask — projected text rendered to a texture, or a mask you
supply.

What the shape is not: a shadow. Nothing occludes it. If the window
should be interrupted by a door frame in the plate, that interruption
has to come from your depth map or a gobo — the rectangle itself knows
nothing about the room. That is the 2.5D bargain, stated plainly.

## Ambient: the room before the event

`ambient` multiplies the plate before any light is screened over it.
`1` leaves the plate untouched; `0` is a black room. It is the floor
the plate keeps where no light reaches, and it is where the look is
mostly decided: at `0.85` (the default rig) the shot stays readable
and the window reads as an event on top of it; at `0.45` (noir blinds)
the room comes down and the slats do the acting. The studio uses
`0.92` because its drawn plate is already graded — ambient near 1
keeps it honest.

Ambient is not a light. It cannot brighten past the plate, it has no
shape, and it is the one term that can darken. Set it first, then
light.

## The blend: screen, because light only adds

`screenBlend` is a screen blend scaled by intensity. Three properties
matter on a real plate:

- **It never darkens.** A badly placed light can look wrong, but it
  cannot crush detail that was in the shot. Reversibility is a feature
  when someone is paying for the interview.
- **It lifts shadows toward the gel colour** and leaves near-white
  alone, which is how a window behaves on a wall and why a dark plate
  can take a headlight sweep without highlights clipping to grey.
- **Intensity above 1 overdrives** (clamped at 2) toward white, for
  the blown-out practical look. Use it the way you'd use it on set:
  rarely, and on purpose.

The cost of screen is that it cannot model. It adds brightness in a
shape; it does not wrap around a cheekbone or fall off across a nose.
The modelling already in the plate carries the form, and Silhouette
adds the event — the window, the sweep, the time of day. Accent over
a decently lit shot, not rescue for a badly lit one. If your plate is
flat because the key was frontal and dead, no shape of added light
will invent the modelling that was never photographed.

## Colour

Colour is a gel, nothing more: an `[r, g, b]` triple in 0–255 on the
`Light`, converted to 0..1 once at the edge (`normalizeLight`). Warm
`[255, 217, 153]` for late sun, cool `[191, 217, 255]` for headlights
through glass. There is no colour-temperature model and no attempt at
one — pick the gel by eye against the practicals already in frame. If
the plate's key is warm from camera left, a cool sweep from camera
right gives you contrast for free; if your light fights the
practicals, the audience feels it before they see it.

## Time

Two mechanisms, one contract. Keyframes — `{time, light, easing}`,
time in seconds, `light` a patch naming its light — are sampled by
`sampleRig` into a plain rig at any second; interpolation is linear or
ease-in-out, angles travel the short way round, and the ends hold. A
light may also carry a `sweep`, the one-line built-in move: headlights
cross once and fade at the ends, sunlight ping-pongs with eased
turnarounds. Either way the renderer receives a rig and a time, and
scrubbing is free.

## Working rules that fall out of the model

- **Start harder than feels right**, then diffuse until the edge stops
  announcing itself. Real windows are never as hard as people draw
  them, and never as soft as people feather them.
- **Set ambient and the plate's black point first.** The blend only
  brightens, so lifted, milky blacks stay lifted and the added light
  looks pasted.
- **Grain last, over everything**, so plate and added light share a
  texture. Cheapest believability there is.
- **One light, one intention.** A second light is for bounce you are
  pretending exists — weaker, warmer, from the floor. Everyone
  pretends. That's lighting.
