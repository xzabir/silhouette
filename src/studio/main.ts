// Silhouette studio — the playground.
//
// A stage, a rig of lights you can grab, a dimmer board, a timeline for
// the two moves that make a static interview feel alive (sun drift,
// passing headlights), and a way to print the frame.
//
// Rendering goes through SilhouetteRenderer from ../index; the rig and
// the looks come from there too (defaultRig, presets), and printing
// goes through the exporters (downloadBlob, recordWebM). The dimmer
// board holds its own plain-data shape — degrees and hex, the way a
// gaffer calls them — and converts to the core Light contract
// (radians, width/height, [r, g, b], focusDepth) at the boundary.
// If WebGL2 is unavailable the studio compositor understudies:
// plate × depth × window shape, screened over the plate, nearer
// layers answering harder.

import {
  SilhouetteRenderer,
  defaultRig,
  exporters,
  presets,
  type Light,
  type Rig,
} from '../index';
import { drawInterviewScene, plateFromImage, STAGE_W, STAGE_H } from './scene';
import type { ScenePlate } from './scene';

/* ------------------------------------------------------------------ */
/* The rig, as plain data the dimmer board can hold.                   */
/* Coordinates normalised: 0,0 top-left, 1,1 bottom-right.             */
/* ------------------------------------------------------------------ */

interface StudioLight {
  id: string;
  name: string;
  note: string;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number; // degrees, the way a gaffer would call it
  intensity: number;
  softness: number; // normalised feather width
  blinds: number; // slat count, 0 is open glass
  color: string; // "#rrggbb"
  depth: number; // focus plane, 0 back wall .. 1 camera
  on: boolean;
}

const NOTES: Record<string, string> = {
  key: 'Key window — the workhorse. Feather it until it stops looking like a rectangle.',
  window:
    'Key window — the workhorse. Feather it until it stops looking like a rectangle.',
  sun: 'Sun patch — smaller, warmer, harder. The timeline drifts it across the subject.',
  headlights:
    'Passing headlights — focussed on the back wall, so the face is spared. The timeline sends the car past.',
  practical: 'Practical — the lamp in frame, given something to actually do.',
  projection: 'Projector — type or a shape thrown across the subject.',
};

const NAMES: Record<string, string> = {
  key: 'Key window',
  window: 'Key window',
  sun: 'Sun patch',
  headlights: 'Headlights',
  practical: 'Practical',
  projection: 'Projector',
};

const FOCUS_DEFAULTS: Record<string, number> = {
  key: 0.78,
  window: 0.78,
  sun: 0.8,
  headlights: 0.12,
  practical: 0.5,
  projection: 0.8,
};

function rgbToHex([r, g, b]: readonly [number, number, number]): string {
  return (
    '#' +
    [r, g, b]
      .map((v) =>
        Math.round(Math.min(255, Math.max(0, v)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

/** A core Light, in the dimmer board's spelling. */
function studioLight(light: Light): StudioLight {
  return {
    id: light.id,
    name: NAMES[light.id] ?? NAMES[light.kind] ?? light.id,
    note: NOTES[light.id] ?? NOTES[light.kind] ?? '',
    x: light.x,
    y: light.y,
    w: light.width,
    h: light.height,
    angle: (light.angle * 180) / Math.PI,
    intensity: light.intensity,
    softness: light.softness,
    blinds: light.blinds ?? 0,
    color: rgbToHex(light.color),
    depth: light.focusDepth ?? FOCUS_DEFAULTS[light.id] ?? 0.5,
    // Headlights sit at intensity 0 until the car arrives; they are
    // still "on" — the timeline is what brings them up.
    on: light.intensity > 0.001 || light.id === 'headlights',
  };
}

/**
 * The timeline needs a sun and a car, and the board wants a practical.
 * Rigs that arrive without them (the default rig is one window) get
 * the studio's standing extras; looks that carry all four keep theirs.
 */
function studioExtras(): StudioLight[] {
  return [
    {
      id: 'sun',
      name: 'Sun patch',
      note: NOTES.sun!,
      x: 0.3,
      y: 0.44,
      w: 0.3,
      h: 0.44,
      angle: -16,
      intensity: 0.55,
      softness: 0.07,
      blinds: 0,
      color: '#ffd9a0',
      depth: 0.8,
      on: true,
    },
    {
      id: 'headlights',
      name: 'Headlights',
      note: NOTES.headlights!,
      x: -0.25,
      y: 0.44,
      w: 0.58,
      h: 0.4,
      angle: -3,
      intensity: 0,
      softness: 0.24,
      blinds: 0,
      color: '#bfd9ff',
      depth: 0.12,
      on: true,
    },
    {
      id: 'practical',
      name: 'Practical',
      note: NOTES.practical!,
      x: 0.94,
      y: 0.56,
      w: 0.2,
      h: 0.3,
      angle: 0,
      intensity: 0.4,
      softness: 0.3,
      blinds: 0,
      color: '#ffc98a',
      depth: 0.5,
      on: true,
    },
  ];
}

function ensureStudioLights(lightsIn: StudioLight[]): StudioLight[] {
  const out = [...lightsIn];
  for (const extra of studioExtras()) {
    if (!out.some((l) => l.id === extra.id)) out.push({ ...extra });
  }
  return out;
}

function rigFromCore(): StudioLight[] {
  return ensureStudioLights(defaultRig().lights.map(studioLight));
}

/** The board's lights in the core contract: radians, width/height,
 *  [r, g, b] colour, focusDepth. Ambient is a plate multiplier
 *  (1 = untouched); the drawn plate is already graded, so 0.92 keeps
 *  it honest and lets the lights read as an event on top. */
function coreRig(lightsIn: StudioLight[]): Rig {
  const kinds: Record<string, Light['kind']> = {
    key: 'window',
    window: 'window',
    sun: 'sun',
    headlights: 'headlights',
    practical: 'sun',
    projection: 'projection',
  };
  return {
    ambient: 0.92,
    lights: lightsIn.map((l) => ({
      id: l.id,
      kind: kinds[l.id] ?? 'window',
      x: l.x,
      y: l.y,
      width: l.w,
      height: l.h,
      angle: (l.angle * Math.PI) / 180,
      intensity: l.on ? l.intensity : 0,
      softness: l.softness,
      blinds: l.blinds,
      color: hexRgb(l.color),
      focusDepth: l.depth,
    })),
  };
}

/* ------------------------------------------------------------------ */
/* Looks — the bundled presets, straight from the core.                */
/* ------------------------------------------------------------------ */

interface Look {
  name: string;
  hint: string;
  apply: (lights: StudioLight[]) => StudioLight[];
}

function collectLooks(): Look[] {
  return presets.map((preset) => ({
    name: preset.name,
    hint: preset.description ?? '',
    apply: () => ensureStudioLights(preset.rig.lights.map(studioLight)),
  }));
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

const DURATION = 8; // seconds of sun, then a car

const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

const stageEl = $('stage');
const canvas = $<HTMLCanvasElement>('stageCanvas');
const overlay = $<HTMLCanvasElement>('overlayCanvas');
// Claimed lazily: asking for a 2d context first would lock the canvas
// out of WebGL2, and the core renderer needs that door open.
let ctx2d: CanvasRenderingContext2D | null = null;
function stageCtx(): CanvasRenderingContext2D {
  if (!ctx2d) ctx2d = canvas.getContext('2d')!;
  return ctx2d;
}
const octx = overlay.getContext('2d')!;

let scene: ScenePlate = drawInterviewScene(STAGE_W, STAGE_H);
let plateIsDrawn = true;
let lights: StudioLight[] = rigFromCore();
let selectedId = lights[0]?.id ?? 'key';
let time = 0;
let playing = false;
let depthView = false;
let activeLook = -1;
let dirty = true;

const selected = () => lights.find((l) => l.id === selectedId) ?? lights[0];
const markDirty = () => {
  dirty = true;
};

function setStatus(msg: string): void {
  $('status').textContent = msg;
}

/* ------------------------------------------------------------------ */
/* Renderer adapter — core first, studio compositor as understudy.     */
/* ------------------------------------------------------------------ */

let renderer: SilhouetteRenderer | null = null;
let rendererFailed = false;
let platePushed = false;

function buildRenderer(): void {
  try {
    // preserveDrawingBuffer so the PNG print and WebM capture read the
    // frame we just drew, not a cleared buffer.
    renderer = new SilhouetteRenderer(canvas, { preserveDrawingBuffer: true });
  } catch {
    rendererFailed = true; // no WebGL2 here — the understudy takes the stage
  }
}

let depthFloats: Float32Array | null = null;

function depthData(): Float32Array {
  if (depthFloats) return depthFloats;
  const tmp = document.createElement('canvas');
  tmp.width = STAGE_W;
  tmp.height = STAGE_H;
  const tc = tmp.getContext('2d', { willReadFrequently: true })!;
  tc.drawImage(scene.depth, 0, 0);
  const d = tc.getImageData(0, 0, STAGE_W, STAGE_H).data;
  depthFloats = new Float32Array(STAGE_W * STAGE_H);
  for (let i = 0, px = 0; i < d.length; i += 4, px++)
    depthFloats[px] = (d[i] ?? 0) / 255;
  return depthFloats;
}

function renderWithCore(): boolean {
  if (!renderer || rendererFailed) return false;
  try {
    if (!platePushed) {
      renderer.setPlate(scene.plate);
      renderer.setDepth(depthData(), STAGE_W, STAGE_H);
      platePushed = true;
    }
    renderer.render(coreRig(lights), time);
    return true;
  } catch {
    rendererFailed = true;
    return false;
  }
}

/* ---- the understudy: per-pixel plate × depth × window, screened ---- */

let basePixels: Uint8ClampedArray | null = null;
let depthPixels: Float32Array | null = null;
let vignette: Float32Array | null = null;

function cachePlatePixels(): void {
  const tmp = document.createElement('canvas');
  tmp.width = STAGE_W;
  tmp.height = STAGE_H;
  const tc = tmp.getContext('2d', { willReadFrequently: true })!;
  tc.drawImage(scene.plate, 0, 0);
  basePixels = tc.getImageData(0, 0, STAGE_W, STAGE_H).data;
  tc.clearRect(0, 0, STAGE_W, STAGE_H);
  tc.drawImage(scene.depth, 0, 0);
  const d = tc.getImageData(0, 0, STAGE_W, STAGE_H).data;
  depthPixels = new Float32Array(STAGE_W * STAGE_H);
  for (let i = 0, p = 0; i < d.length; i += 4, p++)
    depthPixels[p] = (d[i] ?? 0) / 255;
  if (!vignette) {
    vignette = new Float32Array(STAGE_W * STAGE_H);
    for (let y = 0; y < STAGE_H; y++) {
      for (let x = 0; x < STAGE_W; x++) {
        const dx = (x / STAGE_W - 0.5) * 1.25;
        const dy = y / STAGE_H - 0.5;
        const r = Math.hypot(dx, dy);
        vignette[y * STAGE_W + x] =
          1 - 0.42 * Math.max(0, Math.min(1, (r - 0.42) / 0.5)) ** 2;
      }
    }
  }
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
function smoothstep(a: number, b: number, x: number): number {
  if (a === b) return x < a ? 0 : 1;
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function renderLocal(): void {
  if (!basePixels || !depthPixels || !vignette) cachePlatePixels();
  const img = stageCtx().createImageData(STAGE_W, STAGE_H);
  const out = img.data;
  const base = basePixels!;
  const depth = depthPixels!;
  const vig = vignette!;

  const active = lights
    .filter((l) => l.on && l.intensity > 0.001)
    .map((l) => {
      const rad = (l.angle * Math.PI) / 180;
      return {
        ...l,
        cos: Math.cos(rad),
        sin: Math.sin(rad),
        rgb: hexRgb(l.color),
      };
    });

  for (let y = 0; y < STAGE_H; y++) {
    const ny = (y + 0.5) / STAGE_H;
    for (let x = 0; x < STAGE_W; x++) {
      const p = y * STAGE_W + x;
      const i = p * 4;
      const nx = (x + 0.5) / STAGE_W;
      const d = depth[p] ?? 0;
      let r = base[i] ?? 0,
        g = base[i + 1] ?? 0,
        b = base[i + 2] ?? 0;

      for (const l of active) {
        // Into the window's own frame (aspect-corrected so w/h are honest).
        const dx = (nx - l.x) * (STAGE_W / STAGE_H);
        const dy = ny - l.y;
        const lx = dx * l.cos + dy * l.sin;
        const ly = -dx * l.sin + dy * l.cos;
        const qx = Math.abs(lx) - (l.w * (STAGE_W / STAGE_H)) / 2;
        const qy = Math.abs(ly) - l.h / 2;
        const dist =
          Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
          Math.min(Math.max(qx, qy), 0);
        // Nearer layers see a tighter edge: focus lives at the subject.
        const soft = Math.max(0.001, l.softness * (1.65 - d));
        let shape = 1 - smoothstep(-soft / 2, soft / 2, dist);
        if (shape <= 0.001) continue;
        if (l.blinds > 0) {
          const wave =
            0.5 + 0.5 * Math.cos((ly / l.h) * l.blinds * Math.PI * 2);
          shape *= 0.07 + 0.93 * wave ** 1.6; // blinds leak a little
        }
        // Focus plane: layers near the light's depth answer most.
        const delta = d - l.depth;
        const focus =
          0.3 + 0.7 * Math.exp(-(delta * delta) / (2 * 0.38 * 0.38));
        const k = Math.min(1.6, shape * focus * l.intensity);
        // Screen blend: light only ever adds.
        r =
          255 - ((255 - r) * (255 - Math.min(255, (l.rgb[0] ?? 0) * k))) / 255;
        g =
          255 - ((255 - g) * (255 - Math.min(255, (l.rgb[1] ?? 0) * k))) / 255;
        b =
          255 - ((255 - b) * (255 - Math.min(255, (l.rgb[2] ?? 0) * k))) / 255;
      }

      const v = vig[p] ?? 1;
      out[i] = r * v;
      out[i + 1] = g * v;
      out[i + 2] = b * v;
      out[i + 3] = 255;
    }
  }
  stageCtx().putImageData(img, 0, 0);
}

function render(): void {
  if (!renderWithCore()) renderLocal();
  drawOverlay();
}

/* ------------------------------------------------------------------ */
/* Overlay — handles you can grab                                       */
/* ------------------------------------------------------------------ */

function drawOverlay(): void {
  octx.clearRect(0, 0, STAGE_W, STAGE_H);
  if (depthView) {
    // On the overlay, because the stage itself may be a WebGL canvas.
    octx.drawImage(scene.depth, 0, 0);
    octx.font = '600 12px ui-monospace, Menlo, monospace';
    octx.fillStyle = 'rgba(216,201,163,0.95)';
    octx.fillRect(16, 16, 252, 24);
    octx.fillStyle = '#3a3220';
    octx.textBaseline = 'middle';
    octx.fillText('DEPTH — BRIGHT IS NEAR THE LENS', 26, 29);
    return;
  }

  for (const l of lights) {
    const cx = l.x * STAGE_W;
    const cy = l.y * STAGE_H;
    const isSel = l.id === selectedId;
    const offStage = cx < -40 || cx > STAGE_W + 40;

    if (isSel && !offStage) {
      octx.save();
      octx.translate(cx, cy);
      octx.rotate((l.angle * Math.PI) / 180);
      const w = l.w * STAGE_W;
      const h = l.h * STAGE_H;
      octx.strokeStyle = 'rgba(236,229,216,0.55)';
      octx.setLineDash([7, 7]);
      octx.lineWidth = 1.5;
      octx.strokeRect(-w / 2, -h / 2, w, h);
      octx.setLineDash([]);
      // Rotate stalk.
      octx.beginPath();
      octx.moveTo(0, -h / 2);
      octx.lineTo(0, -h / 2 - 40);
      octx.stroke();
      octx.fillStyle = '#141218';
      octx.beginPath();
      octx.arc(0, -h / 2 - 50, 9, 0, Math.PI * 2);
      octx.fill();
      octx.stroke();
      // Resize corner.
      octx.fillRect(w / 2 - 8, h / 2 - 8, 16, 16);
      octx.strokeRect(w / 2 - 8, h / 2 - 8, 16, 16);
      octx.restore();
    }

    if (offStage) continue;
    // Centre handle: a small lamp, lit in its own gel colour.
    octx.save();
    octx.globalAlpha = l.on ? 1 : 0.4;
    octx.shadowColor = l.color;
    octx.shadowBlur = isSel ? 18 : 10;
    octx.fillStyle = l.color;
    octx.beginPath();
    octx.arc(cx, cy, isSel ? 11 : 8, 0, Math.PI * 2);
    octx.fill();
    octx.shadowBlur = 0;
    octx.strokeStyle = 'rgba(10,9,12,0.85)';
    octx.lineWidth = 2;
    octx.stroke();
    octx.fillStyle = 'rgba(10,9,12,0.9)';
    octx.beginPath();
    octx.arc(cx, cy, 2.6, 0, Math.PI * 2);
    octx.fill();
    // Name tag, gaffer-tape style.
    octx.font = '600 11px ui-monospace, Menlo, monospace';
    const label = l.name.toUpperCase();
    const tw = octx.measureText(label).width;
    octx.fillStyle = isSel ? 'rgba(216,201,163,0.95)' : 'rgba(20,18,24,0.78)';
    octx.fillRect(cx + 16, cy - 10, tw + 12, 20);
    octx.fillStyle = isSel ? '#3a3220' : 'rgba(236,229,216,0.9)';
    octx.textBaseline = 'middle';
    octx.fillText(label, cx + 22, cy + 1);
    octx.restore();
  }
}

/* ------------------------------------------------------------------ */
/* Timeline — the sun drifts, then a car goes past                     */
/* ------------------------------------------------------------------ */

const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;

function applyTimeline(t: number): void {
  const sun = lights.find((l) => l.id === 'sun');
  if (sun) {
    const p = easeInOut(clamp01(t / 6.5));
    sun.x = 0.16 + p * 0.66;
    sun.y = 0.36 + p * 0.2;
    sun.angle = -20 + p * 34;
    if (sun.on)
      sun.intensity = 0.45 + Math.sin(Math.PI * clamp01(t / 7)) * 0.55;
  }
  const head = lights.find((l) => l.id === 'headlights');
  if (head) {
    const start = 4.6,
      span = 2.9;
    const p = (t - start) / span;
    if (p >= 0 && p <= 1) {
      head.x = -0.22 + easeInOut(p) * 1.44;
      head.y = 0.47 - p * 0.07;
      head.intensity = Math.sin(Math.PI * p) ** 1.4 * 0.95;
      head.on = true;
    } else {
      head.x = p < 0 ? -0.25 : 1.25;
      head.intensity = 0;
    }
  }
}

function formatTimecode(t: number): string {
  const frames = Math.floor((t % 1) * 24);
  const s = Math.floor(t) % 60;
  const m = Math.floor(t / 60) % 60;
  const h = Math.floor(t / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}:${pad(frames)}`;
}

let lastTick = performance.now();
function tick(now: number): void {
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  if (playing) {
    time += dt;
    if (time >= DURATION) {
      if (($('loopToggle') as HTMLInputElement).checked) time %= DURATION;
      else {
        time = DURATION;
        setPlaying(false);
      }
    }
    applyTimeline(time);
    syncTimeline();
    syncBoard();
    markDirty();
  }
  if (dirty) {
    render();
    dirty = false;
  }
  requestAnimationFrame(tick);
}

function setPlaying(next: boolean): void {
  playing = next;
  $('playIcon').textContent = playing ? '❚❚' : '▶';
  $('playBtn').setAttribute(
    'aria-label',
    playing
      ? 'Pause the move (Space)'
      : 'Play the sun and headlights move (Space)',
  );
}

function syncTimeline(): void {
  ($('scrub') as HTMLInputElement).value = String(time);
  $('clock').textContent = `${time.toFixed(1)}s`;
  $('timecode').textContent = formatTimecode(time);
}

/* ------------------------------------------------------------------ */
/* Dimmer board + rig list                                             */
/* ------------------------------------------------------------------ */

const board = {
  intensity: $('intensity') as HTMLInputElement,
  softness: $('softness') as HTMLInputElement,
  angle: $('angle') as HTMLInputElement,
  blinds: $('blinds') as HTMLInputElement,
  lightW: $('lightW') as HTMLInputElement,
  lightH: $('lightH') as HTMLInputElement,
  colour: $('colour') as HTMLInputElement,
  lightOn: $('lightOn') as HTMLInputElement,
};

function syncBoard(): void {
  const l = selected();
  if (!l) return;
  board.intensity.value = String(l.intensity);
  board.softness.value = String(l.softness);
  board.angle.value = String(Math.round(l.angle));
  board.blinds.value = String(Math.round(l.blinds));
  board.lightW.value = String(l.w);
  board.lightH.value = String(l.h);
  board.colour.value = l.color;
  board.lightOn.checked = l.on;
  $('intensityOut').textContent = l.intensity.toFixed(2);
  $('softnessOut').textContent =
    l.softness < 0.02 ? 'hard edge' : l.softness.toFixed(2);
  $('angleOut').textContent = `${Math.round(l.angle)}°`;
  $('blindsOut').textContent =
    l.blinds === 0 ? 'open glass' : `${Math.round(l.blinds)} slats`;
  $('lightWOut').textContent = l.w.toFixed(2);
  $('lightHOut').textContent = l.h.toFixed(2);
  $('selectedNote').textContent = l.note;
  renderLightList();
}

function renderLightList(): void {
  const list = $('lightList');
  list.innerHTML = '';
  for (const l of lights) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className =
      'light-chip' +
      (l.id === selectedId ? ' selected' : '') +
      (l.on ? '' : ' off');
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(l.id === selectedId));
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = l.color;
    dot.style.color = l.color;
    const name = document.createElement('span');
    name.className = 'chip-name';
    name.textContent = l.name;
    const meta = document.createElement('span');
    meta.className = 'chip-meta';
    meta.textContent = l.on ? `${Math.round(l.intensity * 100)}%` : 'off';
    btn.append(dot, name, meta);
    btn.addEventListener('click', () => {
      selectedId = l.id;
      syncBoard();
      markDirty();
    });
    list.appendChild(btn);
  }
}

function bindBoard(): void {
  const edit = (fn: (l: StudioLight) => void) => () => {
    const l = selected();
    if (!l) return;
    fn(l);
    activeLook = -1;
    syncLooks();
    syncBoard();
    markDirty();
  };
  board.intensity.addEventListener(
    'input',
    edit((l) => {
      l.intensity = +board.intensity.value;
      l.on = l.intensity > 0 || l.on;
    }),
  );
  board.softness.addEventListener(
    'input',
    edit((l) => {
      l.softness = +board.softness.value;
    }),
  );
  board.angle.addEventListener(
    'input',
    edit((l) => {
      l.angle = +board.angle.value;
    }),
  );
  board.blinds.addEventListener(
    'input',
    edit((l) => {
      l.blinds = +board.blinds.value;
    }),
  );
  board.lightW.addEventListener(
    'input',
    edit((l) => {
      l.w = +board.lightW.value;
    }),
  );
  board.lightH.addEventListener(
    'input',
    edit((l) => {
      l.h = +board.lightH.value;
    }),
  );
  board.colour.addEventListener(
    'input',
    edit((l) => {
      l.color = board.colour.value;
    }),
  );
  board.lightOn.addEventListener(
    'change',
    edit((l) => {
      l.on = board.lightOn.checked;
    }),
  );

  // The gel drawer.
  const gels: Array<[string, string]> = [
    ['#ffb36b', 'Late sun'],
    ['#ffd9a0', 'Tungsten'],
    ['#a8c4ff', 'Moonlight'],
    ['#ff7ab8', 'Neon sign'],
    ['#7ae0ff', 'Fluorescent'],
    ['#e8e2d4', 'Bare bulb'],
  ];
  const swatches = $('swatches');
  for (const [hex, name] of gels) {
    const b = document.createElement('button');
    b.type = 'button';
    b.style.background = hex;
    b.title = name;
    b.setAttribute('aria-label', `Gel: ${name}`);
    b.addEventListener('click', () => {
      const l = selected();
      if (l) {
        l.color = hex;
        syncBoard();
        markDirty();
      }
    });
    swatches.appendChild(b);
  }
}

/* ------------------------------------------------------------------ */
/* Looks                                                               */
/* ------------------------------------------------------------------ */

const looks = collectLooks();

function syncLooks(): void {
  [...$('presetList').children].forEach((el, i) => {
    el.classList.toggle('active', i === activeLook);
  });
}

function buildLooks(): void {
  const list = $('presetList');
  list.innerHTML = '';
  looks.forEach((look, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.textContent = look.name;
    if (look.hint) {
      const small = document.createElement('small');
      small.textContent = look.hint;
      btn.appendChild(small);
    }
    btn.addEventListener('click', () => {
      try {
        const next = look.apply(lights.map((l) => ({ ...l })));
        if (next && next.length) lights = next;
      } catch {
        /* a look that fails leaves the rig as it was */
      }
      if (!lights.some((l) => l.id === selectedId)) selectedId = lights[0]!.id;
      activeLook = i;
      syncLooks();
      syncBoard();
      markDirty();
      setStatus(
        `${look.name} — ${look.hint || 'rig re-gelled'}. Drag a handle to make it yours.`,
      );
    });
    list.appendChild(btn);
  });
}

/* ------------------------------------------------------------------ */
/* Dragging lights on the stage                                        */
/* ------------------------------------------------------------------ */

interface Drag {
  mode: 'move' | 'rotate' | 'resize';
  id: string;
  dx: number;
  dy: number;
}
let drag: Drag | null = null;

function toStage(event: PointerEvent): { x: number; y: number } {
  const rect = overlay.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * STAGE_W,
    y: ((event.clientY - rect.top) / rect.height) * STAGE_H,
  };
}

function toLocal(
  l: StudioLight,
  px: number,
  py: number,
): { x: number; y: number } {
  const rad = (l.angle * Math.PI) / 180;
  const dx = px - l.x * STAGE_W;
  const dy = py - l.y * STAGE_H;
  return {
    x: dx * Math.cos(rad) + dy * Math.sin(rad),
    y: -dx * Math.sin(rad) + dy * Math.cos(rad),
  };
}

function hitTest(px: number, py: number): Drag | null {
  const sel = selected();
  if (sel) {
    const local = toLocal(sel, px, py);
    const w = sel.w * STAGE_W;
    const h = sel.h * STAGE_H;
    if (Math.hypot(local.x, local.y + h / 2 + 50) < 26) {
      return { mode: 'rotate', id: sel.id, dx: 0, dy: 0 };
    }
    if (Math.hypot(local.x - w / 2, local.y - h / 2) < 28) {
      return { mode: 'resize', id: sel.id, dx: 0, dy: 0 };
    }
  }
  // Nearest centre handle wins; selected light gets first refusal.
  const ordered = [...lights].sort(
    (a, b) => (a.id === selectedId ? -1 : 0) - (b.id === selectedId ? -1 : 0),
  );
  for (const l of ordered) {
    if (Math.hypot(px - l.x * STAGE_W, py - l.y * STAGE_H) < 30) {
      return {
        mode: 'move',
        id: l.id,
        dx: l.x * STAGE_W - px,
        dy: l.y * STAGE_H - py,
      };
    }
  }
  // Inside the selected window counts as grabbing it, too.
  if (sel) {
    const local = toLocal(sel, px, py);
    if (
      Math.abs(local.x) <= (sel.w * STAGE_W) / 2 &&
      Math.abs(local.y) <= (sel.h * STAGE_H) / 2
    ) {
      return {
        mode: 'move',
        id: sel.id,
        dx: sel.x * STAGE_W - px,
        dy: sel.y * STAGE_H - py,
      };
    }
  }
  return null;
}

function bindStage(): void {
  overlay.addEventListener('pointerdown', (event) => {
    const p = toStage(event);
    const hit = hitTest(p.x, p.y);
    if (!hit) return;
    drag = hit;
    selectedId = hit.id;
    setPlaying(false); // hands on the light beats the timeline
    overlay.setPointerCapture(event.pointerId);
    syncBoard();
    markDirty();
    event.preventDefault();
  });

  overlay.addEventListener('pointermove', (event) => {
    const p = toStage(event);
    if (!drag) {
      overlay.classList.toggle('hover-handle', !!hitTest(p.x, p.y));
      return;
    }
    const l = lights.find((x) => x.id === drag!.id);
    if (!l) return;
    if (drag.mode === 'move') {
      l.x = Math.min(1.3, Math.max(-0.3, (p.x + drag.dx) / STAGE_W));
      l.y = Math.min(1.2, Math.max(-0.2, (p.y + drag.dy) / STAGE_H));
    } else if (drag.mode === 'rotate') {
      const deg =
        (Math.atan2(p.y - l.y * STAGE_H, p.x - l.x * STAGE_W) * 180) / Math.PI +
        90;
      l.angle = Math.round(((deg + 540) % 360) - 180);
    } else {
      const local = toLocal(l, p.x, p.y);
      l.w = Math.min(1.2, Math.max(0.08, (Math.abs(local.x) * 2) / STAGE_W));
      l.h = Math.min(1.1, Math.max(0.08, (Math.abs(local.y) * 2) / STAGE_H));
    }
    activeLook = -1;
    syncLooks();
    syncBoard();
    markDirty();
  });

  for (const type of ['pointerup', 'pointercancel'] as const) {
    overlay.addEventListener(type, () => {
      drag = null;
    });
  }

  // Drop a still anywhere on the stage.
  const hint = $('dropHint');
  stageEl.addEventListener('dragenter', (e) => {
    e.preventDefault();
    stageEl.classList.add('drag-over');
    hint.hidden = false;
  });
  stageEl.addEventListener('dragover', (e) => e.preventDefault());
  stageEl.addEventListener('dragleave', (e) => {
    if (e.relatedTarget && stageEl.contains(e.relatedTarget as Node)) return;
    stageEl.classList.remove('drag-over');
    hint.hidden = true;
  });
  stageEl.addEventListener('drop', (e) => {
    e.preventDefault();
    stageEl.classList.remove('drag-over');
    hint.hidden = true;
    const file = e.dataTransfer?.files?.[0];
    if (file) loadPlateFile(file);
  });
}

/* ------------------------------------------------------------------ */
/* Plate: upload, drawn scene, depth view                              */
/* ------------------------------------------------------------------ */

function adoptScene(next: ScenePlate, drawn: boolean, labelHtml: string): void {
  scene = next;
  plateIsDrawn = drawn;
  basePixels = null;
  depthPixels = null;
  platePushed = false;
  depthFloats = null;
  ($('drawnBtn') as HTMLButtonElement).disabled = drawn;
  $('plateLabel').innerHTML = labelHtml;
  markDirty();
}

function loadPlateFile(file: File): void {
  if (!file.type.startsWith('image/')) {
    setStatus('That is not a still. Drop an image and it becomes the plate.');
    return;
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    adoptScene(
      plateFromImage(img, STAGE_W, STAGE_H),
      false,
      '<strong>Your still</strong> · depth estimated from the frame — brighter and lower reads nearer',
    );
    URL.revokeObjectURL(url);
    setStatus('Plate in. Same rig, your frame — drag the key across it.');
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    setStatus('That still would not load. Try another frame.');
  };
  img.src = url;
}

function bindPlateAndPrint(): void {
  ($('upload') as HTMLInputElement).addEventListener('change', (event) => {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (file) loadPlateFile(file);
  });

  $('drawnBtn').addEventListener('click', () => {
    adoptScene(
      drawInterviewScene(STAGE_W, STAGE_H),
      true,
      '<strong>Drawn plate</strong> · wall, set, subject, foreground — each at its own depth',
    );
    ($('upload') as HTMLInputElement).value = '';
    setStatus(
      'Back to the drawn interview. The subject has been very patient.',
    );
  });

  $('depthBtn').addEventListener('click', () => {
    depthView = !depthView;
    $('depthBtn').setAttribute('aria-pressed', String(depthView));
    markDirty();
    setStatus(
      depthView
        ? 'Depth view — bright is near the lens, dark is the back wall. Lights answer by this map.'
        : 'Depth view off. Back to the lit frame.',
    );
  });

  $('resetBtn').addEventListener('click', () => {
    lights = rigFromCore();
    selectedId = lights[0]!.id;
    time = 0;
    setPlaying(false);
    applyTimeline(0);
    activeLook = -1;
    syncLooks();
    syncTimeline();
    syncBoard();
    markDirty();
    setStatus('Rig reset to the opening setup.');
  });

  $('pngBtn').addEventListener('click', downloadFrame);
  $('recordBtn').addEventListener('click', toggleRecording);
}

/* ------------------------------------------------------------------ */
/* Print: PNG frame, WebM take                                         */
/* ------------------------------------------------------------------ */

function saveBlob(blob: Blob, filename: string): void {
  exporters.downloadBlob(blob, filename);
}

function frameFilename(ext: string): string {
  const look =
    activeLook >= 0
      ? looks[activeLook]!.name.toLowerCase().replace(/\s+/g, '-')
      : 'rig';
  return `silhouette-${look}-${time.toFixed(1)}s.${ext}`;
}

function downloadFrame(): void {
  render(); // the frame as it stands, handles excluded — they live on the overlay
  const filename = frameFilename('png');
  canvas.toBlob((blob) => {
    if (blob) {
      saveBlob(blob, filename);
      setStatus(`Frame printed — ${filename}.`);
    } else {
      setStatus('The frame would not print. Try again in a moment.');
    }
  }, 'image/png');
}

let recording = false;

async function toggleRecording(): Promise<void> {
  if (recording) return;
  const btn = $('recordBtn') as HTMLButtonElement;
  recording = true;
  btn.disabled = true;
  btn.textContent = '● Rolling — 8s take…';
  btn.classList.add('recording');
  $('recBadge').hidden = false;
  setPlaying(false);
  setStatus('Rolling the full move — sun drift, then the car. Hold still.');
  try {
    const blob = await exporters.recordWebM(
      canvas,
      DURATION * 1000,
      (elapsedMs) => {
        time = Math.min(DURATION, elapsedMs / 1000);
        applyTimeline(time);
        syncTimeline();
        render();
      },
    );
    saveBlob(blob, frameFilename('webm'));
    setStatus(
      'Take printed — the whole move, WebM. Scrub back and print a frame if one moment sings.',
    );
  } catch (err) {
    setStatus(
      err instanceof Error
        ? err.message
        : 'Recording failed here. The PNG frame still prints.',
    );
  } finally {
    recording = false;
    btn.disabled = false;
    btn.textContent = '● Record WebM';
    btn.classList.remove('recording');
    $('recBadge').hidden = true;
    syncBoard();
    markDirty();
  }
}

/* ------------------------------------------------------------------ */
/* Timeline controls + keyboard                                        */
/* ------------------------------------------------------------------ */

function bindTimeline(): void {
  $('playBtn').addEventListener('click', () => {
    if (!playing && time >= DURATION) time = 0;
    setPlaying(!playing);
    setStatus(
      playing
        ? 'Rolling — sun drifts, then a car goes past at 4.6s.'
        : 'Held. Scrub, or grab a light and place it by hand.',
    );
  });

  ($('scrub') as HTMLInputElement).addEventListener('input', (event) => {
    time = +(event.target as HTMLInputElement).value;
    applyTimeline(time);
    syncTimeline();
    syncBoard();
    markDirty();
  });

  window.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    const typing =
      (target.tagName === 'INPUT' &&
        (target as HTMLInputElement).type === 'text') ||
      target.tagName === 'TEXTAREA' ||
      target.isContentEditable;

    if (event.code === 'Space' && !typing) {
      // Let focused sliders/buttons keep their own space behaviour,
      // except the play button, where space means play anyway.
      if (
        target.tagName === 'INPUT' &&
        (target as HTMLInputElement).type === 'range'
      )
        return;
      event.preventDefault();
      if (!playing && time >= DURATION) time = 0;
      setPlaying(!playing);
      return;
    }
    if (typing) return;

    const l = selected();
    const step = event.shiftKey ? 0.05 : 0.012;
    if (event.key.startsWith('Arrow') && l) {
      event.preventDefault();
      if (event.key === 'ArrowLeft') l.x -= step;
      if (event.key === 'ArrowRight') l.x += step;
      if (event.key === 'ArrowUp') l.y -= step;
      if (event.key === 'ArrowDown') l.y += step;
      syncBoard();
      markDirty();
    } else if (event.key === '[' || event.key === ']') {
      const i = lights.findIndex((x) => x.id === selectedId);
      const next =
        (i + (event.key === ']' ? 1 : -1) + lights.length) % lights.length;
      selectedId = lights[next]!.id;
      syncBoard();
      markDirty();
      setStatus(`${lights[next]!.name} selected. ${lights[next]!.note}`);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Curtain up                                                          */
/* ------------------------------------------------------------------ */

buildRenderer();
applyTimeline(0);
bindBoard();
buildLooks();
bindStage();
bindPlateAndPrint();
bindTimeline();
syncTimeline();
syncBoard();
markDirty();
requestAnimationFrame(tick);

// A first-run nudge, only if the stage is still untouched after a beat.
setTimeout(() => {
  if (!playing && time === 0 && plateIsDrawn) {
    setStatus(
      'Press play — the sun drifts across the subject, then headlights sweep the wall. Or just drag the key window.',
    );
  }
}, 6000);
