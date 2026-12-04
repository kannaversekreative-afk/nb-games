import { BALL } from '../config/constants.js';
import { PALETTE } from './palette.js';
import { project } from './view.js';

/**
 * The ball: a lit leather sphere with channels that turn with its spin,
 * and a soft motion streak while it's in the air so shots read at a glance.
 */
export function createBallTrail() {
  return { points: [] };
}

export function updateBallTrail(trail, ball) {
  const flying = (ball.state === 'flight' && ball.shot) || ball.state === 'loose';
  if (!flying) {
    trail.points.length = 0;
    return;
  }
  trail.points.push({ x: ball.x, y: ball.y, z: ball.z });
  if (trail.points.length > 9) trail.points.shift();
}

export function drawBallTrail(ctx, trail, camX) {
  const n = trail.points.length;
  if (n < 3) return;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 1; i < n; i++) {
    const a = trail.points[i - 1];
    const b = trail.points[i];
    const pa = project(a.x, a.y, a.z, camX);
    const ax = pa.sx;
    const ay = pa.sy;
    const pb = project(b.x, b.y, b.z, camX);
    const f = i / n;
    ctx.strokeStyle = `rgba(255,200,150,${0.22 * f})`;
    ctx.lineWidth = BALL.RADIUS * 2 * pb.k * f * 0.9;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(pb.sx, pb.sy);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawBall(ctx, ball, camX, { reflection = false } = {}) {
  const p = project(ball.x, ball.y, reflection ? -ball.z : ball.z, camX);
  const r = Math.max(3, BALL.RADIUS * p.k);
  const x = p.sx;
  const y = p.sy;
  ctx.save();
  if (reflection) ctx.globalAlpha = 0.16;
  // Body with a key light from above-left.
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.1, x, y, r * 1.05);
  g.addColorStop(0, PALETTE.ballHighlight);
  g.addColorStop(0.35, PALETTE.ballOrange);
  g.addColorStop(1, PALETTE.ballDark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  // Channels: a great circle and two curves, turning with the spin.
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  const a = ball.spin ?? 0;
  ctx.strokeStyle = PALETTE.ballSeam;
  ctx.globalAlpha *= 0.75;
  ctx.lineWidth = Math.max(0.7, r * 0.09);
  const c = Math.cos(a);
  const s = Math.sin(a);
  ctx.beginPath();
  ctx.moveTo(x - c * r * 1.1, y - s * r * 1.1);
  ctx.lineTo(x + c * r * 1.1, y + s * r * 1.1);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * Math.abs(Math.sin(a * 0.7)) * 0.9 + 0.1, a + Math.PI / 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x + c * r * 0.9, y + s * r * 0.9, r * 0.7, r * 0.95, a, Math.PI * 0.5, Math.PI * 1.5);
  ctx.stroke();
  ctx.restore();
}

/** Soft contact shadow on the floor; it shrinks and fades as the ball rises. */
export function drawBallShadow(ctx, ball, camX) {
  const p = project(ball.x, ball.y, 0, camX);
  const lift = Math.min(1, ball.z / 12);
  const r = BALL.RADIUS * p.k * (1.3 - lift * 0.4);
  ctx.save();
  ctx.globalAlpha = 0.45 * (1 - lift * 0.75);
  const g = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, r * 1.4);
  g.addColorStop(0, 'rgba(10,6,2,0.9)');
  g.addColorStop(1, 'rgba(10,6,2,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(p.sx, p.sy, r * 1.4, r * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
