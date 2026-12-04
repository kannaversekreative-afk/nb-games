import { BALL, COURT, HOOP } from '../config/constants.js';

/**
 * A hoop is a rim (modelled as a torus: a circle of radius RIM_RADIUS swept
 * by a tube of RIM_TUBE_RADIUS) plus a flat rectangular backboard.
 *
 * @param {-1|1} end  -1 = left baseline, +1 = right baseline
 */
export function createHoop(end) {
  const fromBaseline = (d) => (end < 0 ? d : COURT.LENGTH - d);
  return {
    end,
    rim: { x: fromBaseline(HOOP.RIM_FROM_BASELINE), y: COURT.MID_Y, z: HOOP.RIM_HEIGHT },
    boardX: fromBaseline(HOOP.BOARD_FROM_BASELINE),
    /** Direction pointing from the backboard toward mid-court. */
    courtDir: -end,
    /** Visual swish/shake timers, read by the renderer. */
    netSwish: 0,
    rimShake: 0,
  };
}

/**
 * Resolve ball vs rim. The closest point on the rim circle to the ball
 * centre is found analytically; if the ball overlaps the tube it is pushed
 * out along the contact normal and its normal velocity is reflected.
 *
 * @returns {number} impact speed (0 if no contact)
 */
export function collideRim(ball, hoop) {
  const { rim } = hoop;
  const dx = ball.x - rim.x;
  const dy = ball.y - rim.y;
  const radial = Math.hypot(dx, dy);
  if (radial < 1e-6) return 0;

  const px = rim.x + (dx / radial) * HOOP.RIM_RADIUS;
  const py = rim.y + (dy / radial) * HOOP.RIM_RADIUS;
  let nx = ball.x - px;
  let ny = ball.y - py;
  let nz = ball.z - rim.z;
  const dist = Math.hypot(nx, ny, nz);
  const minDist = BALL.RADIUS + HOOP.RIM_TUBE_RADIUS;
  if (dist >= minDist || dist < 1e-9) return 0;

  nx /= dist;
  ny /= dist;
  nz /= dist;
  const push = minDist - dist;
  ball.x += nx * push;
  ball.y += ny * push;
  ball.z += nz * push;

  const vn = ball.vx * nx + ball.vy * ny + ball.vz * nz;
  if (vn >= 0) return 0;

  // Split velocity into normal and tangential parts.
  const tx = ball.vx - vn * nx;
  const ty = ball.vy - vn * ny;
  const tz = ball.vz - vn * nz;
  const keepT = 1 - BALL.RIM_FRICTION;
  const bounce = -vn * BALL.RIM_RESTITUTION;
  ball.vx = tx * keepT + nx * bounce;
  ball.vy = ty * keepT + ny * bounce;
  ball.vz = tz * keepT + nz * bounce;
  hoop.rimShake = Math.min(1, hoop.rimShake + -vn / 12);
  return -vn;
}

/**
 * Resolve ball vs the court-facing side of the backboard.
 * @returns {number} impact speed (0 if no contact)
 */
export function collideBackboard(ball, hoop) {
  if (Math.abs(ball.y - COURT.MID_Y) > HOOP.BOARD_HALF_WIDTH) return 0;
  if (ball.z < HOOP.BOARD_BOTTOM || ball.z > HOOP.BOARD_TOP) return 0;

  const rel = (ball.x - hoop.boardX) * hoop.courtDir;
  if (rel >= BALL.RADIUS || rel < -BALL.RADIUS) return 0;
  const approaching = ball.vx * hoop.courtDir;
  if (approaching >= 0) return 0;

  ball.x = hoop.boardX + hoop.courtDir * BALL.RADIUS;
  ball.vx = -ball.vx * BALL.BOARD_RESTITUTION;
  ball.vy *= 0.9;
  ball.vz *= 0.9;
  return -approaching;
}

/** Horizontal distance from a floor point to a hoop's rim centre. */
export function distanceToRim(point, hoop) {
  return Math.hypot(point.x - hoop.rim.x, point.y - hoop.rim.y);
}

/** Is a floor position behind the three-point line for this hoop? */
export function isThreePointSpot(point, hoop) {
  const fromBaseline = Math.abs(point.x - (hoop.end < 0 ? 0 : COURT.LENGTH));
  if (fromBaseline <= COURT.CORNER_THREE_LENGTH) {
    return Math.abs(point.y - COURT.MID_Y) >= COURT.CORNER_THREE_OFFSET;
  }
  return distanceToRim(point, hoop) >= COURT.THREE_RADIUS;
}
