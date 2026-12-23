// The shapes everything else in Silhouette agrees on.
//
// Coordinates are normalised to the frame, the way the first version
// had them: x and y run 0..1 from the top-left corner, width and
// height are fractions of the frame, and a light's x/y is its centre.
// A light is allowed to sit partly or wholly outside the frame —
// headlights have to come from somewhere — so x and y are not clamped
// to 0..1.
//
// Depth is normalised too: 0 is the back wall, 1 is closest to camera.
// Nearer layers catch more of a light; that difference is most of
// what sells the depth.

/** The kinds of light the compositor knows how to draw. */
export type LightKind = 'window' | 'sun' | 'headlights' | 'projection';

/** An [r, g, b] triple, each channel 0..255. */
export type Rgb = [number, number, number];

/**
 * A built-in move for a light: the centre travels from (`fromX`, `fromY`)
 * to (`toX`, `toY`) over `duration` seconds, starting after `delay`.
 * Headlights cross once and leave (`pingPong: false`, fading at the
 * ends); sunlight drifts back and forth (`pingPong: true`). Keyframes
 * (see LightKeyframe) are the general mechanism; a sweep is the
 * one-line version for the two moves every interview eventually wants.
 * Every field is optional — defaults are the headlight crossing or the
 * sun drift, by kind.
 */
export interface LightSweep {
  fromX?: number;
  toX?: number;
  fromY?: number;
  toY?: number;
  /** Seconds for one crossing. */
  duration?: number;
  /** Seconds before the crossing starts. */
  delay?: number;
  /** Cross back and forth instead of stopping at the far side. */
  pingPong?: boolean;
}

/**
 * One light in the rig: a shape placed in the frame. This is the one
 * Light shape everywhere — core, studio, presets on disk, docs.
 *
 * - `x`/`y` are the centre, normalised to the frame; `width`/`height`
 *   are fractions of the frame.
 * - `angle` is the tilt of the shape, in radians.
 * - `intensity` is 0 (off) to 1 (full); values above 1 overdrive
 *   toward white, like a blown-out practical.
 * - `color` is an [r, g, b] triple, each channel 0..255.
 * - `softness` is the feather width on the edge, in normalised frame
 *   coordinates. 0 is a hard-edged gobo.
 * - `blinds` cuts that many horizontal slats across the shape.
 *   Absent or 0 is open glass. Mostly a window thing, but nothing
 *   stops you putting slats on a projector.
 * - `focusDepth` is the depth plane the light is focussed on, 0 (back
 *   wall) to 1 (camera): layers near it answer most, the rest fall
 *   away either side. Absent means unfocussed — nearer layers simply
 *   catch more. Headlights focussed on the wall sweep behind the
 *   subject; a projection focussed on the subject lands on clothing.
 * - `parallax` is how far the pattern shifts with depth (the cheapest
 *   shadow cue 2.5D has), in frame units. Default 0.06.
 * - `text` is the word a projection throws. Ignored by other kinds.
 * - `sweep` gives the light a built-in move over time.
 */
export interface Light {
  id: string;
  kind: LightKind;
  x: number;
  y: number;
  angle: number;
  width: number;
  height: number;
  intensity: number;
  color: Rgb;
  softness: number;
  blinds?: number;
  focusDepth?: number;
  parallax?: number;
  text?: string;
  sweep?: LightSweep;
}

/** How a keyframed move travels between its two ends. */
export type Easing = 'linear' | 'easeInOut';

/**
 * A patch to one light at a moment in time, in seconds.
 *
 * `light.id` says which light in the rig the patch belongs to. Leave
 * it out and the patch lands on the first light — fine for a
 * single-light rig, ambiguous for anything bigger, so name the light
 * once a rig grows.
 *
 * The patch is absolute, not a delta: it is resolved over the rig's
 * light to give that light's full state at `time`, and sampling
 * interpolates between resolved states. `easing` describes the move
 * from this keyframe to the next one for the same light.
 */
export interface LightKeyframe {
  time: number;
  light: Partial<Light>;
  easing?: Easing;
}

/**
 * A lighting setup: the lights, plus the room they sit in.
 *
 * `ambient` is a multiplier on the plate itself, applied before any
 * light is screened over it: 1 leaves the plate untouched, 0 is a
 * black room the lights have to build from nothing. It is the floor
 * the plate keeps where no light reaches. A finished plate usually
 * wants it high (the default rig uses 0.85, the studio 0.92) so the
 * shot stays readable and the lights read as an event on top of it;
 * pull it down toward 0.4–0.6 for a night interior where the window
 * should be doing most of the work.
 */
export interface Rig {
  lights: Light[];
  ambient: number;
  /** Plate parallax for a virtual camera move, in frame units. */
  parallax?: number | { x: number; y: number };
}

/**
 * One pseudo-depth layer of the plate — wall, subject, foreground.
 * `depth` is 0 at the back wall, 1 closest to camera.
 */
export interface DepthLayer {
  name: string;
  depth: number;
}

/**
 * A named starting point: a rig, the keyframes that move it, and how
 * long the move takes. A static look is just a preset whose
 * keyframes barely go anywhere.
 */
export interface RigPreset {
  name: string;
  /** One line on what the look is for, for menus and docs. */
  description?: string;
  duration: number;
  rig: Rig;
  keyframes: LightKeyframe[];
}
