import { FONT } from './palette.js';
import { VIEW, project } from './view.js';

/**
 * Short-lived visual effects. World-space ones stay put while the camera
 * moves; screen-space ones (flash, confetti) sit on the glass.
 *
 *   sparks     dunks rattle the rim
 *   impact     a burst where a block meets the ball
 *   points     "+2" / "+3" rising from the rim
 *   callout    big pop text over a player: GREEN, ANKLES!, TAKEOVER…
 *   ripple     a ring on the floor under a dunk
 *   flash      a quick white pop on the whole screen
 *   confetti   the final buzzer
 */
export function createEffects(rng) {
  return { list: [], rng };
}

export function emit(fx, kind, at, opts = {}) {
  const { rng } = fx;
  switch (kind) {
    case 'sparks':
      for (let i = 0; i < 26; i++) {
        fx.list.push({ kind, x: at.x, y: at.y, z: at.z, vx: rng.range(-7, 7), vy: rng.range(-3, 3), vz: rng.range(2, 11), t: 0.45 + rng.next() * 0.35, color: rng.pick(['#ffd43b', '#ff922b', '#ffffff', '#ffe8a3']) });
      }
      break;
    case 'impact':
      fx.list.push({ kind, x: at.x, y: at.y, z: at.z, t: 0.3, t0: 0.3 });
      for (let i = 0; i < 12; i++) fx.list.push({ kind: 'sparks', x: at.x, y: at.y, z: at.z, vx: rng.range(-9, 9), vy: rng.range(-4, 4), vz: rng.range(-2, 8), t: 0.3 + rng.next() * 0.2, color: '#ffffff' });
      break;
    case 'points':
      fx.list.push({ kind, x: at.x, y: at.y, z: at.z + 1.4, t: 1.2, t0: 1.2, text: opts.text, color: opts.color ?? '#ffffff' });
      break;
    case 'callout':
      fx.list.push({ kind, x: at.x, y: at.y, z: at.z, t: opts.time ?? 1.3, t0: opts.time ?? 1.3, text: opts.text, color: opts.color ?? '#ffffff', glow: opts.glow ?? null, size: opts.size ?? 1 });
      break;
    case 'ripple':
      fx.list.push({ kind, x: at.x, y: at.y, z: 0, t: 0.5, t0: 0.5 });
      break;
    case 'flash':
      fx.list.push({ kind, t: opts.time ?? 0.14, t0: opts.time ?? 0.14, color: opts.color ?? '255,255,255', strength: opts.strength ?? 0.35 });
      break;
    case 'confetti':
      for (let i = 0; i < 220; i++) {
        fx.list.push({ kind, sx: rng.next() * VIEW.WIDTH, sy: -rng.next() * 240, vy: 60 + rng.next() * 90, sway: rng.next() * 6, spin: rng.next() * 6, t: 7, color: rng.pick(opts.colors ?? ['#ffd43b', '#ff6b6b', '#4dabf7', '#ffffff']) });
      }
      break;
    default:
      break;
  }
}

export function updateAndDrawEffects(ctx, fx, camX, dt, time) {
  fx.list = fx.list.filter((e) => (e.t -= dt) > 0);
  for (const e of fx.list) {
    switch (e.kind) {
      case 'sparks': {
        e.vz -= 32 * dt;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.z = Math.max(0, e.z + e.vz * dt);
        const p = project(e.x, e.y, e.z, camX);
        const tail = project(e.x - e.vx * 0.03, e.y - e.vy * 0.03, e.z - e.vz * 0.03, camX, { sx: 0, sy: 0, k: 1 });
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(1, e.t * 3);
        ctx.strokeStyle = e.color;
        ctx.lineWidth = Math.max(1, 0.08 * p.k);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tail.sx, tail.sy);
        ctx.lineTo(p.sx, p.sy);
        ctx.stroke();
        ctx.restore();
        break;
      }
      case 'impact': {
        const p = project(e.x, e.y, e.z, camX);
        const f = 1 - e.t / e.t0;
        const r = (0.8 + f * 2.6) * p.k;
        ctx.save();
        ctx.globalAlpha = 1 - f;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.5, 0.25 * p.k * (1 - f));
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        break;
      }
      case 'points': {
        const f = 1 - e.t / e.t0;
        const p = project(e.x, e.y, e.z + f * 2.2, camX);
        const pop = f < 0.12 ? 0.6 + (f / 0.12) * 0.6 : 1.2 - Math.min(0.2, (f - 0.12) * 0.5);
        ctx.save();
        ctx.globalAlpha = Math.min(1, e.t * 2);
        ctx.font = `800 ${Math.round(1.6 * p.k * pop)}px ${FONT.display}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 0.25 * p.k;
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.strokeText(e.text, p.sx, p.sy);
        ctx.fillStyle = e.color;
        ctx.fillText(e.text, p.sx, p.sy);
        ctx.restore();
        break;
      }
      case 'callout': {
        const f = 1 - e.t / e.t0;
        const p = project(e.x, e.y, e.z + f * 0.8, camX);
        const pop = f < 0.1 ? 0.5 + (f / 0.1) * 0.7 : f < 0.2 ? 1.2 - ((f - 0.1) / 0.1) * 0.2 : 1;
        const size = Math.max(18, 1.25 * p.k) * pop * e.size;
        ctx.save();
        ctx.globalAlpha = Math.min(1, e.t * 3);
        ctx.font = `italic 800 ${Math.round(size)}px ${FONT.display}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (e.glow) {
          ctx.shadowColor = e.glow;
          ctx.shadowBlur = size * 0.6;
        }
        ctx.lineWidth = size * 0.14;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.strokeText(e.text, p.sx, p.sy);
        ctx.fillStyle = e.color;
        ctx.fillText(e.text, p.sx, p.sy);
        ctx.restore();
        break;
      }
      case 'ripple': {
        const p = project(e.x, e.y, 0, camX);
        const f = 1 - e.t / e.t0;
        ctx.save();
        ctx.globalAlpha = (1 - f) * 0.8;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1, 0.2 * p.k * (1 - f));
        ctx.beginPath();
        ctx.ellipse(p.sx, p.sy, (1 + f * 5) * p.k, (1 + f * 5) * p.k * 0.4, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        break;
      }
      case 'confetti': {
        e.sy += e.vy * dt;
        const x = e.sx + Math.sin(time * 2 + e.sway) * 14;
        ctx.save();
        ctx.translate(x, e.sy);
        ctx.rotate(time * 4 + e.spin);
        ctx.fillStyle = e.color;
        ctx.globalAlpha = Math.min(1, e.t);
        ctx.fillRect(-4, -2, 8, 4 * Math.abs(Math.sin(time * 5 + e.spin)) + 0.6);
        ctx.restore();
        break;
      }
      default:
        break;
    }
  }
}

/** Screen flashes are drawn last, over everything. */
export function drawScreenFlash(ctx, fx) {
  for (const e of fx.list) {
    if (e.kind !== 'flash') continue;
    ctx.fillStyle = `rgba(${e.color},${(e.t / e.t0) * e.strength})`;
    ctx.fillRect(0, 0, VIEW.WIDTH, VIEW.HEIGHT);
  }
}

/** World position of the rim (where "+2" pops up). */
export function rimSpot(hoop) {
  return { x: hoop.rim.x, y: hoop.rim.y, z: hoop.rim.z };
}
