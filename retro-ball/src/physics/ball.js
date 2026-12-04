import { BALL, HOOP, PHYSICS } from '../config/constants.js';
import { collideBackboard, collideRim } from './hoop.js';

/**
 * Ball states:
 *   held   — attached to `holder` (dribbling, gathering, passing)
 *   flight — a released shot or pass
 *   loose  — nobody controls it (rebounds, blocks, deflections)
 *   dead   — out of play while the game resets
 */
export function createBall() {
  return {
    x: 47, y: 25, z: 4,
    vx: 0, vy: 0, vz: 0,
    state: 'dead',
    holder: null,
    /** Shot metadata while a shot is live (see game/actions.js). */
    shot: null,
    /** Pass metadata while a pass is in the air. */
    pass: null,
    lastTouch: null,
    netTimer: 0,
    /** Cosmetic spin angle for the renderer. */
    spin: 0,
  };
}

/** Copy only the physical state (used for trajectory prediction). */
export function cloneBallPhysics(ball) {
  return {
    x: ball.x, y: ball.y, z: ball.z,
    vx: ball.vx, vy: ball.vy, vz: ball.vz,
    netTimer: ball.netTimer, spin: 0,
  };
}

/**
 * Advance a free (non-held) ball by `dt` seconds, colliding with both hoops
 * and the floor. Collision and scoring events are pushed onto `events`.
 */
export function stepFreeBall(ball, dt, hoops, events) {
  const steps = PHYSICS.BALL_SUBSTEPS;
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const prevZ = ball.z;

    ball.vz -= PHYSICS.GRAVITY * h;
    if (ball.netTimer > 0) {
      // The net grabs the ball and drops it almost straight down.
      const keep = Math.pow(BALL.NET_DAMPING, h);
      ball.vx *= keep;
      ball.vy *= keep;
      if (ball.vz < -9) ball.vz = -9;
      ball.netTimer -= h;
    }
    ball.x += ball.vx * h;
    ball.y += ball.vy * h;
    ball.z += ball.vz * h;
    ball.spin += Math.hypot(ball.vx, ball.vy) * h * 1.2;

    for (const hoop of hoops) {
      const rimHit = collideRim(ball, hoop);
      if (rimHit > 0) events.push({ type: 'rim', hoop, speed: rimHit });
      const boardHit = collideBackboard(ball, hoop);
      if (boardHit > 0) events.push({ type: 'board', hoop, speed: boardHit });

      // A basket is the ball centre passing down through the rim circle.
      if (prevZ >= HOOP.RIM_HEIGHT && ball.z < HOOP.RIM_HEIGHT && ball.vz < 0) {
        const r = Math.hypot(ball.x - hoop.rim.x, ball.y - hoop.rim.y);
        if (r < HOOP.RIM_RADIUS) {
          ball.netTimer = BALL.NET_TIME;
          hoop.netSwish = 1;
          events.push({ type: 'score', hoop });
        }
      }
    }

    if (ball.z < BALL.RADIUS) {
      ball.z = BALL.RADIUS;
      if (ball.vz < -1.5) {
        events.push({ type: 'floor', speed: -ball.vz });
        ball.vz = -ball.vz * BALL.FLOOR_RESTITUTION;
      } else {
        ball.vz = 0;
        const speed = Math.hypot(ball.vx, ball.vy);
        if (speed > 0) {
          const next = Math.max(0, speed - BALL.ROLL_FRICTION * h);
          ball.vx *= next / speed;
          ball.vy *= next / speed;
        }
      }
    }
  }
}
