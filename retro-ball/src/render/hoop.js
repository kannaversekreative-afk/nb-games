import { COURT, HOOP } from '../config/constants.js';
import { FONT, PALETTE, rgba, shade } from './palette.js';
import { project, projectNew } from './view.js';

/**
 * Hoops, in two layers so the ball can pass THROUGH the rim: the back
 * layer (stanchion, glass, shot clock, back half of the rim) is depth-sorted
 * behind the ball, the front layer (net, front of the rim) in front of it.
 * Everything is placed in world feet, so the rim you see is the rim the
 * physics uses. The rim shakes on dunks and hard misses; the net whips
 * through on a make and sways after.
 */

const RIM_POINTS = 40;

function rimPoint(hoop, i, r, z, camX) {
  const a = (i / RIM_POINTS) * Math.PI * 2;
  const shake = hoop.rimShake > 0 ? Math.sin(hoop.rimShake * 40) * hoop.rimShake * 0.06 : 0;
  return projectNew(hoop.rim.x + Math.cos(a) * r, hoop.rim.y + Math.sin(a) * r, z + shake, camX);
}

/** A world-space quad, filled. */
function quad(ctx, pts, fill, stroke = null, width = 1) {
  ctx.beginPath();
  ctx.moveTo(pts[0].sx, pts[0].sy);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].sx, pts[i].sy);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

/** A world-space box (axis aligned), drawn as its visible faces. */
function box(ctx, x0, x1, y0, y1, z0, z1, camX, color) {
  const P = (x, y, z) => projectNew(x, y, z, camX);
  // Top, front (camera side = larger y), and the side facing the camera's x.
  const cx = (x0 + x1) / 2;
  const camOnRight = camX > cx;
  quad(ctx, [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], shade(color, 0.12));
  const sx = camOnRight ? x1 : x0;
  quad(ctx, [P(sx, y0, z0), P(sx, y1, z0), P(sx, y1, z1), P(sx, y0, z1)], shade(color, -0.12));
  quad(ctx, [P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], color);
}

/**
 * @param {object} look  { pad: home colour for the padding, shotClock: seconds or '' }
 */
export function drawHoopBack(ctx, hoop, camX, dt, look = {}) {
  hoop.rimShake = Math.max(0, hoop.rimShake - dt * 2.6);
  hoop.netSwish = Math.max(0, hoop.netSwish - dt * 1.6);
  const out = hoop.courtDir;
  const y = COURT.MID_Y;
  const pad = look.pad ?? PALETTE.pad;
  const baseX = hoop.boardX - out * 8.5;

  // Floor shadow of the whole unit.
  const sh = projectNew(baseX + out * 1.5, y, 0, camX);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(sh.sx, sh.sy, 5 * sh.k, 1.6 * sh.k, 0, 0, Math.PI * 2);
  ctx.fill();

  // Padded base behind the baseline.
  box(ctx, Math.min(baseX - out * 2.5, baseX + out * 2.5), Math.max(baseX - out * 2.5, baseX + out * 2.5), y - 2.2, y + 2.2, 0, 3.2, camX, pad);
  // Pole (padded) and the truss arm out to the board.
  const poleX = baseX + out * 1.2;
  box(ctx, poleX - 0.5, poleX + 0.5, y - 0.5, y + 0.5, 3.2, 8.5, camX, pad);
  const poleTop = projectNew(poleX, y, 12.4, camX);
  const poleMid = projectNew(poleX, y, 8.5, camX);
  ctx.strokeStyle = PALETTE.stanchion;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2, 0.55 * poleTop.k);
  ctx.beginPath();
  ctx.moveTo(poleMid.sx, poleMid.sy);
  ctx.lineTo(poleTop.sx, poleTop.sy);
  ctx.stroke();
  const armEnd = projectNew(hoop.boardX - out * 0.25, y, 11.6, camX);
  const armLow = projectNew(hoop.boardX - out * 0.25, y, 10.2, camX);
  ctx.lineWidth = Math.max(2, 0.4 * poleTop.k);
  ctx.beginPath();
  ctx.moveTo(poleTop.sx, poleTop.sy);
  ctx.lineTo(armEnd.sx, armEnd.sy);
  ctx.moveTo(poleMid.sx, poleMid.sy);
  ctx.lineTo(armLow.sx, armLow.sy);
  ctx.stroke();
  ctx.strokeStyle = PALETTE.stanchionLight;
  ctx.lineWidth = Math.max(1, 0.12 * poleTop.k);
  ctx.beginPath();
  ctx.moveTo(poleTop.sx, poleTop.sy - 1);
  ctx.lineTo(armEnd.sx, armEnd.sy - 1);
  ctx.stroke();

  // Shot clock on top of the board.
  if (look.shotClock !== undefined) {
    const sc0 = projectNew(hoop.boardX, y - 1.4, HOOP.BOARD_TOP + 1.3, camX);
    const sc1 = projectNew(hoop.boardX, y + 1.4, HOOP.BOARD_TOP + 0.15, camX);
    const w = Math.max(14, Math.abs(sc1.sx - sc0.sx) + 2.2 * sc0.k);
    const h = sc1.sy - sc0.sy;
    const cx = (sc0.sx + sc1.sx) / 2;
    ctx.fillStyle = '#07080d';
    ctx.fillRect(cx - w / 2, sc0.sy, w, h);
    if (look.shotClock !== '') {
      ctx.fillStyle = Number(look.shotClock) <= 5 ? '#ff3b30' : '#ffb3a8';
      ctx.font = `700 ${Math.round(h * 0.85)}px ${FONT.display}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(look.shotClock), cx, sc0.sy + h / 2 + 1);
    }
  }

  // The glass: a 6 ft × 3.5 ft pane, seen nearly edge-on from the broadcast camera.
  const bx = hoop.boardX;
  const B = (dy, z) => projectNew(bx, y + dy, z, camX);
  const half = HOOP.BOARD_HALF_WIDTH;
  const corners = [B(-half, HOOP.BOARD_TOP), B(half, HOOP.BOARD_TOP), B(half, HOOP.BOARD_BOTTOM), B(-half, HOOP.BOARD_BOTTOM)];
  // Give the pane a little thickness toward the camera so it never vanishes.
  const thick = (out * 0.12);
  const front = [-1, 1].map((s) => s);
  void front;
  quad(ctx, corners, PALETTE.glass, rgba('#ffffff', 0.9), Math.max(1.2, 0.09 * corners[0].k));
  const edge = [projectNew(bx + thick, y - half, HOOP.BOARD_TOP, camX), projectNew(bx + thick, y + half, HOOP.BOARD_TOP, camX), projectNew(bx + thick, y + half, HOOP.BOARD_BOTTOM, camX), projectNew(bx + thick, y - half, HOOP.BOARD_BOTTOM, camX)];
  quad(ctx, edge, null, rgba('#ffffff', 0.45), 1);
  // Shooter's square.
  const sq = [B(-1, HOOP.RIM_HEIGHT + 1.5), B(1, HOOP.RIM_HEIGHT + 1.5), B(1, HOOP.RIM_HEIGHT + 0.05), B(-1, HOOP.RIM_HEIGHT + 0.05)];
  quad(ctx, sq, null, rgba('#ffffff', 0.85), Math.max(1, 0.07 * corners[0].k));
  // Glass glint.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  quad(ctx, [corners[0], B(-half + 1.4, HOOP.BOARD_TOP), B(-half + 0.4, HOOP.BOARD_BOTTOM), corners[3]], 'rgba(255,255,255,0.08)');
  ctx.restore();

  // Rim bracket and the back half of the rim.
  const br0 = projectNew(bx, y, HOOP.RIM_HEIGHT - 0.25, camX);
  const br1 = projectNew(hoop.rim.x - out * HOOP.RIM_RADIUS, y, HOOP.RIM_HEIGHT - 0.05, camX);
  ctx.strokeStyle = PALETTE.rimDark;
  ctx.lineWidth = Math.max(2, 0.2 * br0.k);
  ctx.beginPath();
  ctx.moveTo(br0.sx, br0.sy);
  ctx.lineTo(br1.sx, br1.sy);
  ctx.stroke();
  drawRimArc(ctx, hoop, camX, true);
}

export function drawHoopFront(ctx, hoop, camX) {
  drawNet(ctx, hoop, camX);
  drawRimArc(ctx, hoop, camX, false);
}

/** Half the rim: the back half (far from the camera) or the front half. */
function drawRimArc(ctx, hoop, camX, back) {
  const r = HOOP.RIM_RADIUS + HOOP.RIM_TUBE_RADIUS;
  const pts = [];
  for (let i = 0; i <= RIM_POINTS; i++) {
    const a = (i / RIM_POINTS) * Math.PI * 2;
    const isBack = Math.sin(a) < 0;
    if (isBack === back) pts.push(rimPoint(hoop, i, r, HOOP.RIM_HEIGHT, camX));
    else if (pts.length) {
      strokeRim(ctx, pts, back);
      pts.length = 0;
    }
  }
  if (pts.length) strokeRim(ctx, pts, back);
}

function strokeRim(ctx, pts, back) {
  if (pts.length < 2) return;
  const k = pts[0].k;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0].sx, pts[0].sy);
    for (const p of pts) ctx.lineTo(p.sx, p.sy);
  };
  path();
  ctx.strokeStyle = back ? shade(PALETTE.rim, -0.3) : PALETTE.rimDark;
  ctx.lineWidth = Math.max(2.4, 0.16 * k);
  ctx.stroke();
  path();
  ctx.strokeStyle = back ? shade(PALETTE.rim, -0.12) : PALETTE.rim;
  ctx.lineWidth = Math.max(1.4, 0.1 * k);
  ctx.stroke();
  if (!back) {
    ctx.beginPath();
    ctx.moveTo(pts[0].sx, pts[0].sy - 0.6);
    for (const p of pts) ctx.lineTo(p.sx, p.sy - Math.max(0.6, 0.03 * k));
    ctx.strokeStyle = 'rgba(255,210,170,0.7)';
    ctx.lineWidth = Math.max(0.6, 0.03 * k);
    ctx.stroke();
  }
}

/**
 * The net: 12 loops of cord crossing into a diamond mesh. A make whips it
 * down and in; afterwards it sways and settles.
 */
function drawNet(ctx, hoop, camX) {
  const swish = hoop.netSwish;
  const pulse = Math.sin(Math.min(1, (1 - swish) * 1.4) * Math.PI) * swish;
  const depth = 1.45 + pulse * 0.55;
  const rings = 6;
  const sway = Math.sin(swish * Math.PI * 4) * 0.1 * swish;
  const N = 24;
  const point = (i, ring) => {
    const a = (i / N) * Math.PI * 2 + (ring % 2) * (Math.PI / N);
    const f = ring / rings;
    const r = HOOP.RIM_RADIUS * (1 - 0.45 * f) - pulse * 0.18 * f;
    return project(hoop.rim.x + Math.cos(a) * r + sway * ring * 0.4, hoop.rim.y + Math.sin(a) * r, HOOP.RIM_HEIGHT - depth * f, camX, { sx: 0, sy: 0, k: 1 });
  };
  const k = project(hoop.rim.x, hoop.rim.y, HOOP.RIM_HEIGHT, camX).k;
  ctx.save();
  ctx.lineWidth = Math.max(0.7, 0.035 * k);
  // Back strands dimmer (they're behind the ball's path and in shadow).
  for (const backPass of [true, false]) {
    ctx.strokeStyle = backPass ? 'rgba(220,224,232,0.45)' : 'rgba(250,250,252,0.92)';
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      if ((Math.sin(a) < 0) !== backPass) continue;
      for (let ring = 0; ring < rings; ring++) {
        const p0 = point(i, ring);
        const p1 = point(i, ring + 1);
        const p2 = point(i - 1, ring + 1);
        ctx.moveTo(p0.sx, p0.sy);
        ctx.lineTo(p1.sx, p1.sy);
        ctx.moveTo(p0.sx, p0.sy);
        ctx.lineTo(p2.sx, p2.sy);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}
