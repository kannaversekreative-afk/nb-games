import { HOOP, PHYSICS } from '../config/constants.js';
import { cloneBallPhysics, stepFreeBall } from './ball.js';

const G = PHYSICS.GRAVITY;

/**
 * Launch angle (radians) that reaches `to` from `from` with the least speed.
 * Classic result: 45° plus half the elevation angle.
 */
export function minimumEnergyAngle(from, to) {
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  const h = to.z - from.z;
  return Math.PI / 4 + Math.atan2(h, d) / 2;
}

/**
 * Exact launch velocity that lands a drag-free projectile on `to`
 * when fired at `angle` radians above horizontal. Returns null when the
 * angle is too flat to reach the target.
 */
export function launchVelocity(from, to, angle) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  const h = to.z - from.z;
  const cos = Math.cos(angle);
  const denom = 2 * cos * cos * (d * Math.tan(angle) - h);
  if (denom <= 0 || d < 1e-6) return null;
  const speed = Math.sqrt((G * d * d) / denom);
  const horiz = speed * cos;
  return {
    x: (dx / d) * horiz,
    y: (dy / d) * horiz,
    z: speed * Math.sin(angle),
  };
}

/**
 * Velocity that carries a pass from `from` to `to` in exactly `time` seconds.
 * Used for chest and lob passes.
 */
export function velocityForFlightTime(from, to, time) {
  return {
    x: (to.x - from.x) / time,
    y: (to.y - from.y) / time,
    z: (to.z - from.z + 0.5 * G * time * time) / time,
  };
}

/**
 * Simulate a ball forward to find where it will be catchable — the first
 * moment it is descending below `catchHeight`. Runs the real collision code
 * so predictions include rim and backboard bounces.
 */
export function predictLanding(ball, hoops, { catchHeight = HOOP.RIM_HEIGHT - 1.5, maxTime = 3 } = {}) {
  const sim = cloneBallPhysics(ball);
  const scratch = [];
  const dt = PHYSICS.SIM_STEP;
  for (let t = 0; t < maxTime; t += dt) {
    scratch.length = 0;
    stepFreeBall(sim, dt, hoops, scratch);
    if (sim.vz < 0 && sim.z < catchHeight) {
      return { x: sim.x, y: sim.y, z: sim.z, time: t };
    }
  }
  return { x: sim.x, y: sim.y, z: sim.z, time: maxTime };
}
