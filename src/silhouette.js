// Silhouette — depth-aware relighting for footage you already shot.
//
// Pure light maths, no DOM, no dependencies. The demo in ../index.html
// renders a scene in pseudo-depth layers and asks these three functions
// how much light lands on each layer, so a window drawn on a wall can
// fall brighter and sharper across a face in front of it.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Smooth 0..1 ramp; the workhorse behind every soft edge below.
function smoothstep(edge0, edge1, x) {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Intensity of a window-shaped light at a point.
 *
 * The light is a rectangle centred on (x, y), `w` by `h` in the same
 * units as the point, rotated by `angle` radians. `softness` is the
 * width of the feathered edge in those units: 0 gives a hard-edged
 * gobo, larger values melt the edge like light through sheer curtains
 * or a defocused projector. `blinds` cuts horizontal slats across the
 * rectangle — `true` for a default set, or a number for that many slats.
 *
 * @param {number} x
 * @param {number} y
 * @param {{x:number, y:number, w:number, h:number,
 *          angle?:number, softness?:number,
 *          blinds?:boolean|number}} light
 * @returns {number} intensity in 0..1 (1 at the centre of the window)
 */
export function windowLightAt(x, y, light) {
  if (!light || !(light.w > 0) || !(light.h > 0)) return 0;

  // Move the point into the window's own frame: translate to its centre,
  // then rotate by -angle so the rectangle is axis-aligned again.
  const angle = light.angle || 0;
  const dx = x - light.x;
  const dy = y - light.y;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;

  // Signed distance to the rectangle: negative inside, positive outside.
  const qx = Math.abs(lx) - light.w / 2;
  const qy = Math.abs(ly) - light.h / 2;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  const dist = outside + inside;

  const softness = Math.max(0, light.softness || 0);
  let intensity =
    softness === 0
      ? dist <= 0
        ? 1
        : 0
      : 1 - smoothstep(-softness / 2, softness / 2, dist);

  if (intensity > 0 && light.blinds) {
    // Slats run across the window, so they vary along its local y axis.
    // The phase puts a bright band through the centre, and the gaps keep
    // a little spill instead of dropping to black — blinds leak.
    const slats =
      typeof light.blinds === "number" && light.blinds > 0
        ? light.blinds
        : 6;
    const wave = 0.5 + 0.5 * Math.cos((ly / light.h) * slats * Math.PI * 2);
    const band = Math.pow(wave, 1.6);
    intensity *= 0.08 + 0.92 * band;
  }

  return clamp(intensity, 0, 1);
}

/**
 * How strongly a layer at a given depth answers the light.
 *
 * Depth is normalised: 0 is the back wall, 1 is closest to camera.
 * Nearer layers catch more light, so the same window reads brighter on
 * a face than on the wall behind it — that difference is what sells the
 * depth. If the light carries a `depth` of its own (the plane it is
 * focused on, e.g. a projector throwing text onto clothing), layers
 * near that plane answer most and the rest fall away either side.
 *
 * @param {number} depth 0 (background) .. 1 (foreground)
 * @param {{depth?:number}} [light]
 * @returns {number} multiplier in 0..1
 */
export function depthFalloff(depth, light) {
  const d = clamp(Number.isFinite(depth) ? depth : 0, 0, 1);

  if (light && Number.isFinite(light.depth)) {
    const focus = clamp(light.depth, 0, 1);
    const spread = 0.38;
    const delta = d - focus;
    const proximity = Math.exp(-(delta * delta) / (2 * spread * spread));
    return clamp(0.3 + 0.7 * proximity, 0, 1);
  }

  // Background keeps a floor of spill; foreground takes the full hit.
  return clamp(0.38 + 0.62 * d, 0, 1);
}

// Colours may arrive as [r, g, b], {r, g, b}, or a hex string; each is
// normalised to an [r, g, b] triple of 0..255 numbers.
function parseColour(colour) {
  if (Array.isArray(colour)) {
    return [colour[0] || 0, colour[1] || 0, colour[2] || 0];
  }
  if (colour && typeof colour === "object") {
    return [colour.r || 0, colour.g || 0, colour.b || 0];
  }
  if (typeof colour === "string") {
    let hex = colour.trim().replace(/^#/, "");
    if (hex.length === 3) hex = [...hex].map((c) => c + c).join("");
    if (/^[0-9a-fA-F]{6}$/.test(hex)) {
      return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    }
  }
  return [0, 0, 0];
}

function formatColour(rgb, like) {
  const [r, g, b] = rgb.map((v) => Math.round(clamp(v, 0, 255)));
  if (Array.isArray(like)) return [r, g, b];
  if (like && typeof like === "object") return { r, g, b };
  if (typeof like === "string") {
    return (
      "#" +
      [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")
    );
  }
  return [r, g, b];
}

/**
 * Lay coloured light over a base colour.
 *
 * This is a screen blend scaled by intensity: light can only add, it
 * lifts shadows toward the light's colour, and it can never push a
 * channel past white or darken what is already bright — the way a real
 * window behaves on a wall, and the reason a dark interview can take a
 * passing headlight without the highlights clipping to grey.
 *
 * Base and light colour may each be [r, g, b], {r, g, b}, or "#rrggbb";
 * the result comes back in the same shape as `base`.
 *
 * @param {[number,number,number]|{r:number,g:number,b:number}|string} base
 * @param {[number,number,number]|{r:number,g:number,b:number}|string} lightColour
 * @param {number} intensity 0 (no light) .. 1 (full); values above 1
 *        overdrive toward white, like a blown-out practical.
 * @returns the lit colour, in the same shape as `base`
 */
export function blendLight(base, lightColour, intensity) {
  const baseRgb = parseColour(base);
  const lightRgb = parseColour(lightColour);
  const k = clamp(Number.isFinite(intensity) ? intensity : 0, 0, 2);

  const lit = baseRgb.map((channel, i) => {
    const lightChannel = clamp(lightRgb[i] * k, 0, 255);
    return 255 - ((255 - channel) * (255 - lightChannel)) / 255;
  });

  return formatColour(lit, base);
}
