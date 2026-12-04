import { PHYSICS, PLAYER } from '../config/constants.js';
import { SLIDERS } from '../config/sliders.js';
import { reachingHand } from '../physics/contact.js';
import { cloneBallPhysics, stepFreeBall } from '../physics/ball.js';
import { SHOT_TYPE } from '../physics/shot.js';
import { FONT, PALETTE, rgba } from './palette.js';
import { project, projectNew } from './view.js';

/**
 * On-court overlays for the player holding the controller:
 *
 *   control ring   your player, with his stamina when he's running low
 *   play art       teammates telling you they're open or cutting
 *   shot meter     fills as you rise; the green band is the real green
 *                  window for this shot (it shrinks as a defender closes out)
 *   contest arc    how well the shot was challenged, and from where:
 *                  a thin white sliver (open) up to a thick crimson wall
 */

const roundRect = (ctx, x, y, w, h, r) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

/** Floor ring under your player, drawn before the bodies so they stand on it. */
export function drawControlRing(ctx, p, camX, time) {
  const c = project(p.x, p.y, 0, camX);
  const color = p.team.kit?.trim ?? PALETTE.marker;
  const r = 1.55 * c.k;
  const pulse = 1 + Math.sin(time * 5) * 0.04;
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = rgba('#000000', 0.45);
  ctx.lineWidth = Math.max(2, 0.3 * c.k);
  ctx.beginPath();
  ctx.ellipse(c.sx, c.sy + 1, r * pulse, r * 0.4 * pulse, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.6, 0.17 * c.k);
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.ellipse(c.sx, c.sy, r * pulse, r * 0.4 * pulse, 0, 0, Math.PI * 2);
  ctx.stroke();
  // Direction chevron on the ring, where he's moving.
  const speed = Math.hypot(p.vx, p.vy);
  if (speed > 1.5) {
    const ux = p.vx / speed;
    const uy = p.vy / speed;
    const tip = projectNew(p.x + ux * 2.2, p.y + uy * 2.2, 0, camX);
    const l = projectNew(p.x + ux * 1.6 - uy * 0.45, p.y + uy * 1.6 + ux * 0.45, 0, camX);
    const rr = projectNew(p.x + ux * 1.6 + uy * 0.45, p.y + uy * 1.6 - ux * 0.45, 0, camX);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(tip.sx, tip.sy);
    ctx.lineTo(l.sx, l.sy);
    ctx.lineTo(rr.sx, rr.sy);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Name plate and stamina over your player. */
export function drawControlTag(ctx, p, camX) {
  const top = project(p.x, p.y, p.z + p.height + 0.9, camX);
  const color = p.team.kit?.trim ?? PALETTE.marker;
  const label = `${p.number}  ${p.lastName.toUpperCase()}`;
  ctx.save();
  ctx.font = `700 15px ${FONT.display}`;
  const w = ctx.measureText(label).width + 16;
  const x = top.sx - w / 2;
  const y = top.sy - 22;
  roundRect(ctx, x, y, w, 19, 4);
  ctx.fillStyle = 'rgba(8,10,22,0.78)';
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillRect(x, y + 15.5, w * 0.28, 3.5);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, top.sx, y + 9);
  // Stamina: only when it matters (sprinting or below 90%).
  if (p.stamina < 0.9 || p.sprinting) {
    const bw = w;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x, y + 21, bw, 4);
    ctx.fillStyle = p.stamina > 0.6 ? '#3ddc84' : p.stamina > 0.3 ? '#ffd43b' : '#ff4d4d';
    ctx.fillRect(x, y + 21, bw * p.stamina, 4);
  }
  // Pointer.
  ctx.fillStyle = 'rgba(8,10,22,0.78)';
  ctx.beginPath();
  ctx.moveTo(top.sx - 5, y + 19);
  ctx.lineTo(top.sx + 5, y + 19);
  ctx.lineTo(top.sx, y + 25);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Teammates calling for it: OPEN when they have a good, clean look; CUT on a basket cut. */
export function drawPlayArt(ctx, match, camX, time) {
  const me = match.controlled;
  if (!me || match.ball.holder !== me || match.state !== 'live') return;
  for (const t of me.team.players) {
    if (t === me) continue;
    let label = null;
    if (t.brain?.cutting) label = 'CUT';
    else if (t.brain?.callForBall) label = 'OPEN';
    if (!label) continue;
    const top = project(t.x, t.y, t.z + t.height + 0.6, camX);
    ctx.save();
    ctx.font = `800 14px ${FONT.display}`;
    const w = ctx.measureText(label).width + 12;
    const bob = Math.sin(time * 6 + t.slot) * 1.5;
    roundRect(ctx, top.sx - w / 2, top.sy - 20 + bob, w, 17, 8);
    ctx.fillStyle = label === 'OPEN' ? 'rgba(61,220,132,0.92)' : 'rgba(255,212,59,0.92)';
    ctx.fill();
    ctx.fillStyle = '#0b0d16';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, top.sx, top.sy - 11.5 + bob);
    ctx.restore();
  }
}

/**
 * Shot meter: a capsule beside the shooter. It fills as he rises; the top
 * line is the apex and the green band around it is the real green window.
 * On release it flashes the result.
 */
export function drawShotMeter(ctx, match, camX, feedback, time) {
  const p = match.controlled;
  if (!p) return;
  const a = p.action;
  const shooting = a && (a.type === 'gather' || a.type === 'shoot') && !a.released;
  const isJumper = a && (a.shotType === SHOT_TYPE.JUMPER || a.shotType === SHOT_TYPE.FREE_THROW);
  if (!(shooting && isJumper) && !feedback) return;
  const anchor = project(p.x, p.y, p.z + p.height * 0.75, camX);
  const H = 92;
  const W = 13;
  const x = anchor.sx + Math.max(26, 1.5 * anchor.k);
  const y = anchor.sy - H * 0.75;
  let fill = 0;
  if (shooting && a.type === 'shoot') fill = Math.min(1.12, a.t / a.apexT);
  else if (shooting) fill = 0.05;
  let state = null;
  if (feedback) {
    fill = feedback.fill;
    state = feedback.green ? 'green' : feedback.grade === 'good' ? 'white' : 'miss';
  }
  const apexT = a?.apexT ?? feedback?.apexT ?? 0.3;
  const green = a?.green ?? feedback?.green ?? SLIDERS.shooting.GREEN_WINDOW;
  const topPad = H * 0.12;
  const usable = H - topPad;
  const apexY = y + topPad;
  const bandHalf = Math.max(2, (green / apexT) * usable);
  const alpha = feedback ? Math.min(1, feedback.t * 3) : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  // Body.
  roundRect(ctx, x - 3, y - 3, W + 6, H + 6, (W + 6) / 2);
  ctx.fillStyle = 'rgba(6,8,18,0.82)';
  ctx.fill();
  roundRect(ctx, x, y, W, H, W / 2);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(x, y, W, H);
  // Green window.
  ctx.fillStyle = rgba(PALETTE.meterGreen, 0.55);
  ctx.fillRect(x, apexY - bandHalf, W, bandHalf * 2);
  // Fill.
  const fillH = Math.min(H, fill * usable);
  const fillColor = state === 'green' ? PALETTE.meterGreen : state === 'miss' ? PALETTE.meterRed : '#ffffff';
  const g = ctx.createLinearGradient(0, y + H - fillH, 0, y + H);
  g.addColorStop(0, fillColor);
  g.addColorStop(1, state === 'green' ? '#1f9c5a' : state === 'miss' ? '#a62424' : '#c9cfe0');
  ctx.fillStyle = g;
  ctx.fillRect(x, y + H - fillH, W, fillH);
  ctx.restore();
  // Apex line.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x - 5, apexY - 1, W + 10, 2);
  if (state === 'green') {
    ctx.shadowColor = PALETTE.meterGreenGlow;
    ctx.shadowBlur = 18 + Math.sin(time * 30) * 4;
    roundRect(ctx, x - 3, y - 3, W + 6, H + 6, (W + 6) / 2);
    ctx.strokeStyle = PALETTE.meterGreen;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Contest arc on the floor in front of the shooter, facing where the
 * contest came from. Severity sets size and colour (white → crimson).
 */
export function drawContestArc(ctx, match, camX, info) {
  if (!info) return;
  const { shooter, contest, from, t, t0 } = info;
  const c = project(shooter.x, shooter.y, 0, camX);
  const ang = Math.atan2(from.y - shooter.y, from.x - shooter.x);
  const sev = Math.min(1, Math.max(0, contest));
  const span = 0.35 + sev * 1.25;
  const color = sev < 0.15 ? '#ffffff' : sev < 0.35 ? '#ffe066' : sev < 0.55 ? '#ffa94d' : sev < 0.75 ? '#ff6b3d' : '#e8173a';
  const radius = 2.4;
  const width = 0.25 + sev * 0.65;
  const pts = [];
  const N = 18;
  for (let i = 0; i <= N; i++) {
    const a = ang - span / 2 + (span * i) / N;
    pts.push(projectNew(shooter.x + Math.cos(a) * radius, shooter.y + Math.sin(a) * radius, 0, camX));
  }
  for (let i = N; i >= 0; i--) {
    const a = ang - span / 2 + (span * i) / N;
    pts.push(projectNew(shooter.x + Math.cos(a) * (radius + width), shooter.y + Math.sin(a) * (radius + width), 0, camX));
  }
  ctx.save();
  ctx.globalAlpha = Math.min(1, (t / t0) * 2.5) * 0.9;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(pts[0].sx, pts[0].sy);
  for (const q of pts) ctx.lineTo(q.sx, q.sy);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
  void c;
}

/** Debug: the ball's real predicted path, including rim/board bounces. */
export function drawPredictedPath(ctx, match, camX) {
  const { ball } = match;
  if (ball.state === 'held' || ball.state === 'dead') return;
  const sim = cloneBallPhysics(ball);
  const events = [];
  ctx.fillStyle = PALETTE.debugPath;
  for (let i = 0; i < 240; i++) {
    events.length = 0;
    stepFreeBall(sim, PHYSICS.SIM_STEP, match.hoops, events);
    if (i % 4 === 0) {
      const p = project(sim.x, sim.y, sim.z, camX);
      ctx.fillRect(p.sx - 1.5, p.sy - 1.5, 3, 3);
    }
  }
}

/** Debug: the real hitboxes (hand spheres, body circles). */
export function drawHitboxes(ctx, p, match, camX) {
  const hand = reachingHand(p, match.ball);
  const h = project(hand.x, hand.y, hand.z, camX);
  ctx.strokeStyle = PALETTE.debugHand;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(h.sx, h.sy, PLAYER.HAND_RADIUS * h.k, 0, Math.PI * 2);
  ctx.stroke();
  const f = project(p.x, p.y, 0, camX);
  ctx.strokeStyle = PALETTE.debugBody;
  ctx.beginPath();
  ctx.ellipse(f.sx, f.sy, PLAYER.BODY_RADIUS * f.k, PLAYER.BODY_RADIUS * f.k * 0.4, 0, 0, Math.PI * 2);
  ctx.stroke();
}
