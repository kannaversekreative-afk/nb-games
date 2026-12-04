import { COURT } from '../config/constants.js';
import { clamp, lerp } from '../core/math.js';
import { LENS, VIEW } from './view.js';

/**
 * Broadcast camera operator.
 *
 *   pan     follows the ball with a lead toward the hoop being attacked,
 *           on a critically damped spring (no snapping, no float)
 *   zoom    tighter in the half court, wider in transition, a punch-in on
 *           dunks and big blocks
 *   shake   rim-rattling dunks and blocks, decaying fast
 *
 * It only reads the match. renderer.js applies it with view.setCamera().
 */
export function createCamera() {
  return { x: COURT.MID_X, vx: 0, zoom: 1, vz: 0, shake: 0, punch: 0, punchX: null };
}

/** Kick the camera: `shake` 0–1.5, optional punch-in toward world x. */
export function kick(cam, { shake = 0, punch = 0, at = null } = {}) {
  cam.shake = Math.max(cam.shake, shake);
  if (punch > cam.punch) {
    cam.punch = punch;
    cam.punchX = at;
  }
}

/** Critically damped spring step (stiffness ω): smooth follow without overshoot. */
function spring(pos, vel, target, omega, dt) {
  const f = 1 + 2 * dt * omega;
  const oo = omega * omega;
  const hoo = dt * oo;
  const hhoo = dt * hoo;
  const det = 1 / (f + hhoo);
  const newPos = (f * pos + dt * vel + hhoo * target) * det;
  const newVel = (vel + hoo * (target - pos)) * det;
  return [newPos, newVel];
}

export function updateCamera(cam, match, dt) {
  if (dt <= 0) return;
  const { ball } = match;
  const holder = ball.holder;
  let target = ball.x;
  let zoomTarget = 1;
  if (holder) {
    const hoop = holder.team.attacking;
    const toRim = Math.abs(hoop.rim.x - holder.x);
    // Lead toward the basket; less once he's deep in the half court so the rim stays framed.
    target = holder.x + hoop.end * clamp(toRim * 0.28, 4, 11);
    // Transition (ball far from its hoop, moving fast): pull wide.
    const speed = Math.hypot(holder.vx, holder.vy);
    zoomTarget = toRim > 40 && speed > 10 ? 0.9 : toRim < 30 ? 1.06 : 1;
  } else if (ball.shot && !ball.shot.resolved) {
    target = lerp(ball.x, ball.shot.hoop.rim.x, 0.45);
    zoomTarget = 1.05;
  } else if (ball.pass) {
    target = lerp(ball.x, ball.pass.aim.x, 0.5);
  }
  if (match.state === 'freethrow' && match.ft?.shooter) {
    target = match.ft.shooter.team.attacking.rim.x + match.ft.shooter.team.attacking.courtDir * 12;
    zoomTarget = 1.14;
  }

  // Punch-in (dunks, blocks): ease toward the action and zoom, then let go.
  if (cam.punch > 0) {
    if (cam.punchX !== null) target = lerp(target, cam.punchX, Math.min(1, cam.punch));
    zoomTarget += 0.22 * Math.min(1, cam.punch);
    cam.punch = Math.max(0, cam.punch - dt * 0.9);
  }

  const halfView = VIEW.WIDTH / 2 / ((LENS.FOCAL * cam.zoom) / (LENS.BACK + 25));
  target = clamp(target, halfView - 14, COURT.LENGTH - halfView + 14);
  [cam.x, cam.vx] = spring(cam.x, cam.vx, target, 3.4, dt);
  [cam.zoom, cam.vz] = spring(cam.zoom, cam.vz, zoomTarget, 2.2, dt);
  cam.shake = Math.max(0, cam.shake - dt * 2.6);
}

/** Camera x and vertical jolt including shake, for this frame. */
export function cameraOffsets(cam, time) {
  if (cam.shake <= 0) return { x: cam.x, y: 0 };
  const s = cam.shake * cam.shake;
  return { x: cam.x + Math.sin(time * 61) * s * 0.35, y: Math.cos(time * 47) * s * 5 };
}
