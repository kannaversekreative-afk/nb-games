import { COURT, HOOP } from '../config/constants.js';
import { createRng } from '../core/rng.js';
import { makeCanvas, mix } from './canvas.js';
import { FONT, PALETTE, luminance, rgba, shade } from './palette.js';
import { VIEW, cameraState, rowToPlaneY, scaleAt } from './view.js';

/**
 * The floor.
 *
 * The whole floor — maple boards, stained paint, center logo, lines,
 * lettering, the dark courtside surround — is painted once, top-down, into
 * a high-resolution texture. Each frame it is drawn one screen row at a
 * time: the broadcast camera never yaws, so a screen row is a line of
 * constant depth, and that row of the texture just needs stretching by the
 * row's perspective scale. The lines you see are exactly the lines the
 * physics uses (the three-point line decides 2 vs 3).
 *
 * On top of the texture: arena-light reflections streaking across the
 * gloss, and a soft falloff toward the dark edges of the building.
 */

/** Texture extent in world feet, and resolution. */
const X0 = -24;
const X1 = COURT.LENGTH + 24;
const Y0 = -12;
const Y1 = COURT.WIDTH + 12;
const TPF = 16; // texture pixels per foot
const TEX_W = Math.round((X1 - X0) * TPF);
const TEX_H = Math.round((Y1 - Y0) * TPF);

const tx = (x) => (x - X0) * TPF;
const ty = (y) => (y - Y0) * TPF;
const LINE = 2 / 12; // 2-inch lines

export function createCourt(homeTeam) {
  const { canvas, ctx } = makeCanvas(TEX_W, TEX_H);
  ctx.imageSmoothingEnabled = true;
  const rng = createRng(31);
  const c = homeTeam.colors;
  paintSurround(ctx, c);
  paintHardwood(ctx, rng);
  paintStain(ctx, c);
  paintCenter(ctx, homeTeam);
  paintLines(ctx);
  paintLettering(ctx, homeTeam);
  return { canvas };
}

// ─── Painting ──────────────────────────────────────────────────────────────

function paintSurround(ctx) {
  // The arena floor outside the court: dark, slightly blue, like a broadcast set.
  ctx.fillStyle = PALETTE.surround;
  ctx.fillRect(0, 0, TEX_W, TEX_H);
  // Courtside carpet strip along the far side (benches, scorer's table) and the near side.
  ctx.fillStyle = PALETTE.carpet;
  ctx.fillRect(tx(-14), ty(-9.5), (COURT.LENGTH + 28) * TPF, 5 * TPF);
  ctx.fillRect(tx(-14), ty(COURT.WIDTH + 4.6), (COURT.LENGTH + 28) * TPF, 5 * TPF);
}

/** Maple boards running baseline to baseline (2¼" wide), each with its own tone, grain and staggered joints. */
function paintHardwood(ctx, rng) {
  const ap = COURT.APRON + 1.5;
  const x0 = tx(-ap);
  const w = (COURT.LENGTH + ap * 2) * TPF;
  const top = ty(-ap);
  const bottom = ty(COURT.WIDTH + ap);
  const board = (2.25 / 12) * TPF;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, top, w, bottom - top);
  ctx.clip();
  const tones = ['#d9a868', '#d4a062', '#ddb072', '#cf9a5a', '#d7a566', '#e2b67a', '#d19c5c'];
  for (let y = top, row = 0; y < bottom; y += board, row++) {
    const tone = tones[Math.floor(rng.next() * tones.length)];
    ctx.fillStyle = tone;
    ctx.fillRect(x0, y, w, board + 0.5);
    // Grain: long faint streaks along the board.
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = rng.chance(0.5) ? shade(tone, -0.035) : shade(tone, 0.025);
      ctx.fillRect(x0 + rng.next() * w, y + rng.next() * board, 20 + rng.next() * 140, 1);
    }
    // Board joints, staggered row to row.
    ctx.fillStyle = shade(tone, -0.14);
    for (let x = x0 + rng.next() * 400; x < x0 + w; x += 260 + rng.next() * 380) ctx.fillRect(x, y, 1.2, board);
    // The seam between boards.
    ctx.fillStyle = rgba('#5a3410', 0.18);
    ctx.fillRect(x0, y, w, 0.8);
  }
  ctx.restore();
}

/** Stained areas: the dark apron beyond the lines, the painted lanes, a ring around center court. */
function paintStain(ctx, c) {
  const apron = mix(c.paint, '#1a0f08', 0.25);
  ctx.save();
  // Apron: everything outside the boundary lines, stained in the team's paint colour.
  ctx.globalAlpha = 0.86;
  ctx.fillStyle = apron;
  const ap = COURT.APRON + 1.5;
  ctx.fillRect(tx(-ap), ty(-ap), (COURT.LENGTH + ap * 2) * TPF, ap * TPF);
  ctx.fillRect(tx(-ap), ty(COURT.WIDTH), (COURT.LENGTH + ap * 2) * TPF, ap * TPF);
  ctx.fillRect(tx(-ap), ty(0), ap * TPF, COURT.WIDTH * TPF);
  ctx.fillRect(tx(COURT.LENGTH), ty(0), ap * TPF, COURT.WIDTH * TPF);
  // Lanes.
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = c.paint;
  for (const end of [-1, 1]) {
    const { base, ftX } = endGeometry(end);
    rectFt(ctx, Math.min(base, ftX), COURT.MID_Y - COURT.LANE_HALF_WIDTH, Math.max(base, ftX), COURT.MID_Y + COURT.LANE_HALF_WIDTH);
  }
  ctx.restore();
  // A thin trim pinstripe just outside the boundary.
  ctx.strokeStyle = rgba(c.trim, 0.55);
  ctx.lineWidth = 0.12 * TPF;
  ctx.strokeRect(tx(-1.4), ty(-1.4), (COURT.LENGTH + 2.8) * TPF, (COURT.WIDTH + 2.8) * TPF);
}

/** Center court: a stained ring and the home team's mark (its abbreviation in a bold condensed face). */
function paintCenter(ctx, team) {
  const c = team.colors;
  const cx = tx(COURT.MID_X);
  const cy = ty(COURT.MID_Y);
  const r = COURT.CENTER_CIRCLE_RADIUS * TPF;
  ctx.save();
  ctx.globalAlpha = 0.88;
  ctx.fillStyle = c.paint;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = c.primary;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = c.trim;
  ctx.lineWidth = 0.25 * TPF;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  // The mark. Floors are painted to be read from the main camera, so the
  // letters run along the court and are stretched in depth (the camera
  // foreshortens them back to normal).
  ctx.translate(cx, cy);
  ctx.scale(1, 1.6);
  ctx.font = `800 ${Math.round(r * 0.62)}px ${FONT.display}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = rgba('#000000', 0.35);
  ctx.fillText(team.abbr, 0.12 * TPF, 0.1 * TPF);
  ctx.fillStyle = c.trim;
  ctx.fillText(team.abbr, 0, 0);
  ctx.restore();
}

function paintLines(ctx) {
  ctx.save();
  ctx.strokeStyle = PALETTE.line;
  ctx.lineWidth = LINE * TPF;
  ctx.lineCap = 'butt';
  // Boundary, half court, center circles.
  ctx.strokeRect(tx(0), ty(0), COURT.LENGTH * TPF, COURT.WIDTH * TPF);
  line(ctx, COURT.MID_X, 0, COURT.MID_X, COURT.WIDTH);
  circle(ctx, COURT.MID_X, COURT.MID_Y, COURT.CENTER_CIRCLE_RADIUS);
  circle(ctx, COURT.MID_X, COURT.MID_Y, 2);
  // Coaching-box and substitution hash marks off the far sideline.
  for (const x of [28, COURT.LENGTH - 28]) line(ctx, x, -3, x, 0);
  for (const x of [COURT.MID_X - 4, COURT.MID_X + 4]) line(ctx, x, -3, x, 0);
  for (const end of [-1, 1]) paintEnd(ctx, end);
  ctx.restore();
}

function paintEnd(ctx, end) {
  const { base, dir, rimX, ftX } = endGeometry(end);
  const ya = COURT.MID_Y - COURT.LANE_HALF_WIDTH;
  const yb = COURT.MID_Y + COURT.LANE_HALF_WIDTH;
  // Lane.
  line(ctx, base, ya, ftX, ya);
  line(ctx, base, yb, ftX, yb);
  line(ctx, ftX, ya, ftX, yb);
  for (const d of [7, 8, 11, 14]) {
    const x = base + dir * d;
    line(ctx, x, ya - 0.5, x, ya);
    line(ctx, x, yb, x, yb + 0.5);
  }
  // Free-throw circle: solid toward mid-court, dashed inside the lane.
  const facing = dir > 0 ? 0 : Math.PI;
  arc(ctx, ftX, COURT.MID_Y, 6, facing - Math.PI / 2, facing + Math.PI / 2);
  ctx.setLineDash([1.2 * TPF, 1.2 * TPF]);
  arc(ctx, ftX, COURT.MID_Y, 6, facing + Math.PI / 2, facing + (3 * Math.PI) / 2);
  ctx.setLineDash([]);
  // Three-point line: corner straights joined by the 23'9" arc.
  const off = COURT.CORNER_THREE_OFFSET;
  const theta = Math.asin(off / COURT.THREE_RADIUS);
  const cornerEnd = rimX + dir * Math.sqrt(COURT.THREE_RADIUS ** 2 - off ** 2);
  line(ctx, base, COURT.MID_Y - off, cornerEnd, COURT.MID_Y - off);
  line(ctx, base, COURT.MID_Y + off, cornerEnd, COURT.MID_Y + off);
  arc(ctx, rimX, COURT.MID_Y, COURT.THREE_RADIUS, facing - theta, facing + theta);
  // Restricted area.
  arc(ctx, rimX, COURT.MID_Y, COURT.RESTRICTED_RADIUS, facing - Math.PI / 2, facing + Math.PI / 2);
  line(ctx, rimX, COURT.MID_Y - COURT.RESTRICTED_RADIUS, rimX - dir * 1.25, COURT.MID_Y - COURT.RESTRICTED_RADIUS);
  line(ctx, rimX, COURT.MID_Y + COURT.RESTRICTED_RADIUS, rimX - dir * 1.25, COURT.MID_Y + COURT.RESTRICTED_RADIUS);
}

/** Lettering on the aprons, stretched in depth so the camera reads it upright. */
function paintLettering(ctx, team) {
  const c = { ...team.colors };
  if (Math.abs(luminance(c.trim) - luminance(c.paint)) < 0.28) c.trim = '#ffffff';
  const name = `${team.def.city} ${team.def.name}`.toUpperCase();
  stretchedText(ctx, name, COURT.LENGTH * 0.25, COURT.WIDTH + 2.4, 1.9, rgba(c.trim, 0.9));
  stretchedText(ctx, name, COURT.LENGTH * 0.75, COURT.WIDTH + 2.4, 1.9, rgba(c.trim, 0.9));
  stretchedText(ctx, 'RETRO BALL LEAGUE', COURT.MID_X, -2.4, 1.5, rgba('#ffffff', 0.75));
  // Baseline wordmarks, rotated to read from the floor's own sides.
  for (const end of [-1, 1]) {
    const x = end < 0 ? -2.5 : COURT.LENGTH + 2.5;
    ctx.save();
    ctx.translate(tx(x), ty(COURT.MID_Y));
    ctx.rotate(end < 0 ? -Math.PI / 2 : Math.PI / 2);
    ctx.font = `800 ${1.5 * TPF}px ${FONT.display}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rgba(c.trim, 0.8);
    ctx.fillText(team.def.name.toUpperCase(), 0, 0);
    ctx.restore();
  }
}

function stretchedText(ctx, text, x, y, heightFt, color) {
  ctx.save();
  ctx.translate(tx(x), ty(y));
  ctx.scale(1, 1.7);
  ctx.font = `800 ${(heightFt * TPF) / 1.7}px ${FONT.display}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function endGeometry(end) {
  const base = end < 0 ? 0 : COURT.LENGTH;
  const dir = -end; // toward mid-court
  const rimX = base + dir * HOOP.RIM_FROM_BASELINE;
  const ftX = base + dir * (HOOP.BOARD_FROM_BASELINE + COURT.FT_LINE_FROM_BOARD);
  return { base, dir, rimX, ftX };
}

const rectFt = (ctx, xa, ya, xb, yb) => ctx.fillRect(tx(xa), ty(ya), (xb - xa) * TPF, (yb - ya) * TPF);
function line(ctx, xa, ya, xb, yb) {
  ctx.beginPath();
  ctx.moveTo(tx(xa), ty(ya));
  ctx.lineTo(tx(xb), ty(yb));
  ctx.stroke();
}
function circle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(tx(x), ty(y), r * TPF, 0, Math.PI * 2);
  ctx.stroke();
}
function arc(ctx, x, y, r, a0, a1) {
  ctx.beginPath();
  ctx.arc(tx(x), ty(y), r * TPF, a0, a1);
  ctx.stroke();
}

// ─── Drawing ───────────────────────────────────────────────────────────────

/**
 * Draw the floor row by row in DEVICE pixels (`scale` = device px per
 * logical px), so the boards stay crisp on a phone's retina screen.
 * Returns the logical screen row of the far edge of the floor.
 */
export function drawCourt(ctx, court, scale) {
  const cam = cameraState();
  const devW = Math.round(VIEW.WIDTH * scale);
  const devH = Math.round(VIEW.HEIGHT * scale);
  const farRow = Math.max(0, projectRow(Y0));
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = PALETTE.surround;
  ctx.fillRect(0, Math.floor(farRow * scale), devW, devH);
  const step = scale > 1.6 ? 1 : 1;
  for (let r = Math.floor(farRow * scale); r < devH; r += step) {
    const sy = (r + 0.5) / scale;
    const y = rowToPlaneY(sy, 0);
    if (!(y >= Y0 && y < Y1)) continue;
    const k = scaleAt(y, 0);
    const halfW = VIEW.WIDTH / 2 / k;
    let xl = cam.x - halfW;
    let xr = cam.x + halfW;
    let dl = 0;
    let dr = devW;
    if (xl < X0) {
      dl = ((X0 - xl) / (xr - xl)) * devW;
      xl = X0;
    }
    if (xr > X1) {
      dr = devW - ((xr - X1) / (xr - (cam.x - halfW))) * devW;
      xr = X1;
    }
    if (dr <= dl) continue;
    // One texture row per device row; at the far end that skips texture rows, which is fine.
    const srcY = Math.min(TEX_H - 1, Math.max(0, (y - Y0) * TPF));
    ctx.drawImage(court.canvas, (xl - X0) * TPF, srcY, (xr - xl) * TPF, Math.max(1, (TPF / (k * scale)) * step), dl, r, dr - dl, step);
  }
  ctx.restore();
  return farRow;
}

/** Screen row of floor depth y (z = 0). */
function projectRow(y) {
  const cam = cameraState();
  const dy = y - cam.y;
  const dz = -cam.z;
  const depth = -dy * cam.cos - dz * cam.sin;
  const up = -dy * cam.sin + dz * cam.cos;
  return cam.horizon - (up * cam.focal) / depth;
}

/**
 * Gloss and light on top of the boards: reflections of the lights behind
 * the far stands as long soft streaks (they slide with the camera, as real
 * reflections do), a warm pool at center court and a cool falloff to the
 * edges of the building.
 */
export function drawFloorLighting(ctx, camX, time) {
  const cam = cameraState();
  const top = projectRow(-1.5);
  const bottom = projectRow(COURT.WIDTH + 2);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = -3; i <= 8; i++) {
    const lightX = i * 14 - 2;
    // Mirror point of a light at (lightX, -70, 45) seen from the camera.
    const zl = 45;
    const xr = lightX + (cam.x - lightX) * (zl / (zl + cam.z));
    const sx = VIEW.WIDTH / 2 + (xr - camX) * scaleAt(24) * 1.0;
    if (sx < -120 || sx > VIEW.WIDTH + 120) continue;
    const flicker = 0.85 + 0.15 * Math.sin(time * 0.7 + i * 1.7);
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, 'rgba(255,240,215,0)');
    g.addColorStop(0.35, `rgba(255,240,215,${0.11 * flicker})`);
    g.addColorStop(0.7, `rgba(255,240,215,${0.05 * flicker})`);
    g.addColorStop(1, 'rgba(255,240,215,0)');
    ctx.fillStyle = g;
    const w = 26;
    ctx.beginPath();
    ctx.moveTo(sx - w * 0.5, top);
    ctx.lineTo(sx + w * 0.5, top);
    ctx.lineTo(sx + w * 1.6, bottom);
    ctx.lineTo(sx - w * 1.6, bottom);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Spotlight pool: the court is lit, the building around it isn't.
  ctx.save();
  const centre = { x: VIEW.WIDTH / 2, y: (top + bottom) / 2 };
  const pool = ctx.createRadialGradient(centre.x, centre.y, 120, centre.x, centre.y, VIEW.WIDTH * 0.75);
  pool.addColorStop(0, 'rgba(255,230,190,0.07)');
  pool.addColorStop(0.55, 'rgba(0,0,0,0)');
  pool.addColorStop(1, 'rgba(4,6,20,0.55)');
  ctx.fillStyle = pool;
  ctx.fillRect(0, top - 40, VIEW.WIDTH, VIEW.HEIGHT - top + 40);
  ctx.restore();
}

export { X0 as FLOOR_X0, X1 as FLOOR_X1, Y0 as FLOOR_Y0 };
