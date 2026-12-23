// The drawn plate: an interview room in pseudo-depth layers.
//
// One set of shapes, painted twice. The plate gets the room as the camera
// saw it — dim, flat, waiting for light. The depth canvas gets the same
// shapes filled flat grey by distance: back wall near black, the subject
// bright, the foreground leaves white. That pair is all the renderer
// needs to know how hard each layer should answer a light.
//
// Coordinates are authored on a 960×540 stage and scaled to whatever
// size is asked for, so the plate and its depth always line up.

export interface ScenePlate {
  plate: HTMLCanvasElement;
  depth: HTMLCanvasElement;
  width: number;
  height: number;
}

export const STAGE_W = 960;
export const STAGE_H = 540;

type Ctx = CanvasRenderingContext2D;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2d canvas is not available');
  return [c, ctx];
}

/* ------------------------------------------------------------------ */
/* Shapes — one path per layer, shared by plate and depth.             */
/* ------------------------------------------------------------------ */

const W = STAGE_W;
const H = STAGE_H;

function archPath(): Path2D {
  const p = new Path2D();
  p.moveTo(82, 488);
  p.lineTo(82, 225);
  p.arc(184, 225, 102, Math.PI, 0);
  p.lineTo(286, 488);
  p.closePath();
  return p;
}

function sofaPath(): Path2D {
  const p = new Path2D();
  p.roundRect(28, 408, 392, 132, 20);
  return p;
}

function plantLeaves(): Array<[number, number, number, number, number]> {
  // x, y, radiusX, radiusY, rotation
  return [
    [852, 352, 20, 92, -0.15],
    [806, 375, 17, 76, -0.55],
    [898, 372, 17, 80, 0.5],
    [830, 330, 15, 72, -0.35],
    [878, 326, 15, 76, 0.3],
    [852, 304, 14, 64, 0.02],
  ];
}

function plantPath(): Path2D {
  const p = new Path2D();
  for (const [x, y, rx, ry, rot] of plantLeaves()) {
    p.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  }
  p.moveTo(796, H);
  p.lineTo(812, 440);
  p.lineTo(892, 440);
  p.lineTo(908, H);
  p.closePath();
  return p;
}

function clothingPath(): Path2D {
  const p = new Path2D();
  p.moveTo(408, H);
  p.bezierCurveTo(416, 458, 442, 408, 498, 381); // left shoulder
  p.bezierCurveTo(540, 362, 634, 362, 679, 384); // collar line
  p.bezierCurveTo(732, 411, 754, 465, 762, H); // right shoulder
  p.closePath();
  return p;
}

function headPath(): Path2D {
  // Profile facing left: crown, forehead, nose, lips, chin, jaw, neck.
  const p = new Path2D();
  p.moveTo(600, 104);
  p.bezierCurveTo(540, 107, 508, 139, 501, 186); // forehead
  p.bezierCurveTo(498, 204, 495, 216, 480, 234); // brow into nose
  p.bezierCurveTo(472, 243, 480, 251, 495, 252); // nose tip, under-nose
  p.bezierCurveTo(486, 263, 484, 269, 492, 275); // lips
  p.bezierCurveTo(486, 287, 490, 299, 507, 306); // chin
  p.bezierCurveTo(529, 317, 546, 321, 554, 339); // jaw
  p.lineTo(558, 405); // front of neck
  p.lineTo(629, 405); // base of neck
  p.bezierCurveTo(635, 353, 639, 323, 647, 285); // back of neck and head
  p.bezierCurveTo(657, 225, 651, 154, 600, 104); // crown
  p.closePath();
  return p;
}

function foregroundPath(): Path2D {
  // Out-of-focus leaves crowding the corners, nearest the lens.
  const leaves: Array<[number, number, number, number, number]> = [
    [22, 525, 112, 32, -0.5],
    [72, 552, 128, 35, -0.25],
    [-24, 458, 90, 27, -0.85],
    [938, 522, 116, 33, 0.5],
    [890, 555, 132, 36, 0.22],
    [984, 450, 94, 29, 0.85],
    [934, 68, 98, 26, 0.7],
  ];
  const p = new Path2D();
  for (const [x, y, rx, ry, rot] of leaves) {
    p.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  }
  return p;
}

/* ------------------------------------------------------------------ */
/* The plate — the room before anyone lights it.                       */
/* ------------------------------------------------------------------ */

function paintWall(c: Ctx): void {
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2b2733');
  g.addColorStop(0.72, '#221f2a');
  g.addColorStop(1, '#17151e');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);

  // Wall panelling and skirting.
  c.strokeStyle = 'rgba(255,255,255,0.055)';
  c.lineWidth = 2;
  for (const x of [322, 480, 638, 795]) {
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x, 486);
    c.stroke();
  }
  c.beginPath();
  c.moveTo(0, 486);
  c.lineTo(W, 486);
  c.stroke();

  // Floorboards, catching almost nothing.
  const floor = c.createLinearGradient(0, 486, 0, H);
  floor.addColorStop(0, '#1c1921');
  floor.addColorStop(1, '#100e15');
  c.fillStyle = floor;
  c.fillRect(0, 486, W, H - 486);
  c.strokeStyle = 'rgba(255,255,255,0.04)';
  c.lineWidth = 1;
  for (const x of [120, 300, 480, 660, 840]) {
    c.beginPath();
    c.moveTo(x, 486);
    c.lineTo(x - 40, H);
    c.stroke();
  }

  // The window that should have been there — frame and mullions, unlit.
  // The rig's key window is drawn to sit roughly over this.
  c.fillStyle = '#1a1822';
  c.fillRect(596, 58, 268, 330);
  c.strokeStyle = '#453d33';
  c.lineWidth = 7;
  c.strokeRect(596, 58, 268, 330);
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(730, 58);
  c.lineTo(730, 388);
  c.moveTo(596, 168);
  c.lineTo(864, 168);
  c.moveTo(596, 278);
  c.lineTo(864, 278);
  c.stroke();
  // A breath of night sky in the panes, so the frame reads before light.
  const sky = c.createLinearGradient(0, 58, 0, 388);
  sky.addColorStop(0, 'rgba(96,116,168,0.16)');
  sky.addColorStop(1, 'rgba(96,116,168,0.03)');
  c.fillStyle = sky;
  c.fillRect(600, 62, 260, 322);

  // Framed print, upper left.
  c.fillStyle = '#191721';
  c.fillRect(338, 72, 112, 148);
  c.strokeStyle = '#4a4238';
  c.lineWidth = 5;
  c.strokeRect(338, 72, 112, 148);
  c.fillStyle = '#383140';
  c.beginPath();
  c.arc(394, 134, 32, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#2c2733';
  c.fillRect(352, 174, 84, 30);
}

function paintSet(c: Ctx): void {
  // Archway interior — a darker room beyond.
  const g = c.createLinearGradient(0, 120, 0, 488);
  g.addColorStop(0, '#17141e');
  g.addColorStop(1, '#100e16');
  c.fillStyle = g;
  c.fill(archPath());
  c.strokeStyle = 'rgba(255,255,255,0.07)';
  c.lineWidth = 3;
  c.stroke(archPath());

  // Sofa, mid left.
  c.fillStyle = '#23202d';
  c.fill(sofaPath());
  c.fillStyle = '#282433';
  c.beginPath();
  c.roundRect(46, 420, 172, 80, 14);
  c.fill();
  c.beginPath();
  c.roundRect(228, 420, 172, 80, 14);
  c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.35)';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(223, 420);
  c.lineTo(223, 500);
  c.stroke();
  // A cushion, slightly askew, the way cushions are.
  c.save();
  c.translate(330, 462);
  c.rotate(-0.09);
  c.fillStyle = '#3a3040';
  c.beginPath();
  c.roundRect(-42, -30, 84, 60, 10);
  c.fill();
  c.restore();

  // Plant, back right.
  c.fillStyle = '#1e2a22';
  for (const [x, y, rx, ry, rot] of plantLeaves()) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = '#2b2119';
  c.beginPath();
  c.moveTo(796, H);
  c.lineTo(812, 440);
  c.lineTo(892, 440);
  c.lineTo(908, H);
  c.closePath();
  c.fill();

  // Practical lamp on a side table, far right — off, for now.
  c.fillStyle = '#241f1a';
  c.fillRect(908, 392, 44, 6); // table top
  c.fillRect(926, 398, 7, 90); // table leg
  c.strokeStyle = '#3c342a';
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(930, 392);
  c.lineTo(930, 322);
  c.stroke();
  c.fillStyle = '#4a4034'; // shade, unlit
  c.beginPath();
  c.moveTo(902, 322);
  c.lineTo(914, 268);
  c.lineTo(946, 268);
  c.lineTo(958, 322);
  c.closePath();
  c.fill();
  c.fillStyle = 'rgba(255,214,160,0.10)';
  c.beginPath();
  c.ellipse(930, 322, 28, 5, 0, 0, Math.PI * 2);
  c.fill();
}

function paintClothing(c: Ctx): void {
  const g = c.createLinearGradient(0, 360, 0, H);
  g.addColorStop(0, '#33404e');
  g.addColorStop(1, '#1f2833');
  c.fillStyle = g;
  c.fill(clothingPath());

  // Shirt.
  c.fillStyle = '#8d8172';
  c.beginPath();
  c.moveTo(544, 369);
  c.lineTo(634, 369);
  c.lineTo(591, 480);
  c.closePath();
  c.fill();
  // Lapels.
  c.fillStyle = '#28333f';
  c.beginPath();
  c.moveTo(498, 381);
  c.lineTo(544, 369);
  c.lineTo(591, 480);
  c.lineTo(525, 450);
  c.closePath();
  c.fill();
  c.beginPath();
  c.moveTo(679, 384);
  c.lineTo(634, 369);
  c.lineTo(591, 480);
  c.lineTo(659, 452);
  c.closePath();
  c.fill();
  // Buttons and a pocket square doing its best.
  c.fillStyle = '#141a21';
  for (const y of [489, 516]) {
    c.beginPath();
    c.arc(591, y, 5, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = '#c9b896';
  c.beginPath();
  c.moveTo(663, 434);
  c.lineTo(692, 428);
  c.lineTo(689, 444);
  c.lineTo(665, 447);
  c.closePath();
  c.fill();
}

function paintHead(c: Ctx): void {
  const g = c.createLinearGradient(480, 104, 660, 405);
  g.addColorStop(0, '#8a5f47');
  g.addColorStop(1, '#5f4030');
  c.fillStyle = g;
  c.fill(headPath());

  // Neck shadow under the jaw.
  c.fillStyle = 'rgba(40,22,14,0.35)';
  c.beginPath();
  c.ellipse(593, 351, 39, 20, 0.25, 0, Math.PI * 2);
  c.fill();

  // Hair, swept back.
  c.fillStyle = '#241a16';
  c.beginPath();
  c.moveTo(600, 99);
  c.bezierCurveTo(536, 102, 504, 134, 498, 179);
  c.bezierCurveTo(525, 147, 557, 137, 590, 143);
  c.bezierCurveTo(617, 180, 623, 240, 636, 302);
  c.bezierCurveTo(647, 248, 654, 156, 600, 99);
  c.closePath();
  c.fill();

  // Ear, closed eye, brow, lips — listening, mid-sentence.
  c.fillStyle = '#7a5138';
  c.beginPath();
  c.ellipse(594, 242, 11, 17, 0.1, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = 'rgba(35,20,12,0.8)';
  c.lineCap = 'round';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(512, 216);
  c.quadraticCurveTo(524, 221, 536, 216);
  c.stroke();
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(509, 200);
  c.quadraticCurveTo(524, 194, 539, 198);
  c.stroke();
  c.strokeStyle = 'rgba(96,44,36,0.85)';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(488, 269);
  c.quadraticCurveTo(495, 272, 501, 269);
  c.stroke();
}

function paintForeground(c: Ctx): void {
  c.save();
  c.filter = 'blur(6px)';
  c.fillStyle = '#0d120e';
  c.fill(foregroundPath());
  c.restore();
}

/* ------------------------------------------------------------------ */
/* The depth canvas — same shapes, flat grey by distance.              */
/* 0 is the back wall, 255 is against the lens.                        */
/* ------------------------------------------------------------------ */

function grey(v: number): string {
  return `rgb(${v},${v},${v})`;
}

function paintDepth(c: Ctx): void {
  c.fillStyle = grey(30); // back wall
  c.fillRect(0, 0, W, H);

  c.fillStyle = grey(16); // the room beyond the arch is farther still
  c.fill(archPath());

  c.fillStyle = grey(88); // window wall / framed print plane
  c.fillRect(596, 58, 268, 330);
  c.fillRect(338, 72, 112, 148);

  c.fillStyle = grey(112); // sofa
  c.fill(sofaPath());

  c.fillStyle = grey(128); // plant and practical lamp
  c.fill(plantPath());
  c.beginPath();
  c.moveTo(902, 322);
  c.lineTo(914, 268);
  c.lineTo(946, 268);
  c.lineTo(958, 322);
  c.closePath();
  c.fill();
  c.fillRect(926, 322, 8, 166);

  c.fillStyle = grey(70); // floor, receding
  const floor = c.createLinearGradient(0, 486, 0, H);
  floor.addColorStop(0, grey(52));
  floor.addColorStop(1, grey(150));
  c.fillStyle = floor;
  c.fillRect(0, 486, W, H - 486);

  c.fillStyle = grey(186); // clothing
  c.fill(clothingPath());

  c.fillStyle = grey(212); // head — the plane you focus for
  c.fill(headPath());

  c.save();
  c.filter = 'blur(6px)';
  c.fillStyle = grey(255); // foreground leaves, nearest the lens
  c.fill(foregroundPath());
  c.restore();
}

/**
 * Draw the interview scene and its depth map at the requested size.
 * The plate is deliberately dim: it is a frame waiting for its light.
 */
export function drawInterviewScene(
  width: number = STAGE_W,
  height: number = STAGE_H,
): ScenePlate {
  const [plate, pc] = makeCanvas(width, height);
  const [depth, dc] = makeCanvas(width, height);
  for (const c of [pc, dc]) c.scale(width / W, height / H);

  paintWall(pc);
  paintSet(pc);
  paintClothing(pc);
  paintHead(pc);
  paintForeground(pc);

  paintDepth(dc);

  return { plate, depth, width, height };
}

/** Short alias for callers that just want the scene. */
export const drawScene = drawInterviewScene;

/**
 * Turn an uploaded still into a plate with an estimated depth map.
 * There is no geometry to read from one frame, so the estimate is an
 * honest heuristic: brighter and lower in frame reads nearer, then the
 * whole map is softened so lights feather across it instead of banding.
 * It gives an uploaded still the same "wall answers less than subject"
 * behaviour as the drawn plate, without pretending to know the room.
 */
export function plateFromImage(
  img: HTMLImageElement,
  width: number = STAGE_W,
  height: number = STAGE_H,
): ScenePlate {
  const [plate, pc] = makeCanvas(width, height);

  // Cover-fit, the way a plate would be conformed to the frame.
  const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  pc.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);

  // A gentle grade down, so added light has somewhere to go.
  pc.fillStyle = 'rgba(10,9,16,0.30)';
  pc.fillRect(0, 0, width, height);

  // Estimate depth at quarter size, then scale up soft.
  const qw = Math.max(2, Math.round(width / 4));
  const qh = Math.max(2, Math.round(height / 4));
  const [small, sc] = makeCanvas(qw, qh);
  sc.drawImage(plate, 0, 0, qw, qh);
  const src = sc.getImageData(0, 0, qw, qh);
  const out = sc.createImageData(qw, qh);
  for (let y = 0; y < qh; y++) {
    const vGrad = y / qh; // lower in frame tends to be nearer
    for (let x = 0; x < qw; x++) {
      const i = (y * qw + x) * 4;
      const lum =
        (0.2126 * (src.data[i] ?? 0) +
          0.7152 * (src.data[i + 1] ?? 0) +
          0.0722 * (src.data[i + 2] ?? 0)) /
        255;
      const d = Math.round(
        255 * Math.min(1, Math.max(0.06, 0.18 + 0.52 * lum + 0.34 * vGrad)),
      );
      out.data[i] = out.data[i + 1] = out.data[i + 2] = d;
      out.data[i + 3] = 255;
    }
  }
  sc.putImageData(out, 0, 0);

  const [depth, dc] = makeCanvas(width, height);
  dc.imageSmoothingEnabled = true;
  dc.filter = 'blur(6px)';
  dc.drawImage(small, 0, 0, width, height);

  return { plate, depth, width, height };
}
