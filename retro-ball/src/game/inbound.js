import { COURT } from '../config/constants.js';
import { clamp } from '../core/math.js';

/**
 * Where a throw-in happens and who takes it — NBA rules:
 *
 *  - After a made basket (or made last free throw) the team scored on
 *    inbounds from behind the baseline under the basket it defends, so the
 *    ball has to travel the full court.
 *  - After a violation, out-of-bounds ball or a non-shooting foul, the
 *    throw-in is from the sideline (or baseline) nearest the spot.
 *  - A timeout in the last two minutes of the 4th/OT advances the ball to the
 *    frontcourt line, 28 ft from the offense's baseline.
 */

const OUT = 1.3; // inbounder stands this far outside the line
const LANE_CLEAR = 9; // stay outside the lane/backboard when inbounding from the baseline

export const INBOUND = Object.freeze({ BASELINE: 'baseline', SIDELINE: 'sideline', FRONTCOURT: 'frontcourt' });

/** Throw-in after a made basket: under the basket the new offense defends. */
export function baselineSpot(team, side = 1) {
  const hoop = team.defending;
  const x = hoop.end < 0 ? -OUT : COURT.LENGTH + OUT;
  return { kind: INBOUND.BASELINE, x, y: COURT.MID_Y + side * LANE_CLEAR, intoCourt: { x: -hoop.end, y: 0 } };
}

/** Throw-in nearest to where play stopped. */
export function spotNear(point) {
  const x = clamp(point.x, 0, COURT.LENGTH);
  const y = clamp(point.y, 0, COURT.WIDTH);
  const nearBaseline = x < 3 || x > COURT.LENGTH - 3;
  if (nearBaseline) {
    const end = x < COURT.MID_X ? -1 : 1;
    const side = y < COURT.MID_Y ? -1 : 1;
    return {
      kind: INBOUND.BASELINE,
      x: end < 0 ? -OUT : COURT.LENGTH + OUT,
      y: COURT.MID_Y + side * Math.max(LANE_CLEAR, Math.abs(y - COURT.MID_Y)),
      intoCourt: { x: -end, y: 0 },
    };
  }
  const far = y < COURT.MID_Y;
  return {
    kind: INBOUND.SIDELINE,
    x: clamp(x, 4, COURT.LENGTH - 4),
    y: far ? -OUT : COURT.WIDTH + OUT,
    intoCourt: { x: 0, y: far ? 1 : -1 },
  };
}

/** Advance-the-ball throw-in at the frontcourt line (near sideline, where the camera sees it). */
export function frontcourtSpot(team) {
  const end = team.attacking.end;
  const baseline = end < 0 ? 0 : COURT.LENGTH;
  return { kind: INBOUND.FRONTCOURT, x: baseline - end * 28, y: COURT.WIDTH + OUT, intoCourt: { x: 0, y: -1 } };
}

/**
 * Who takes the ball out. After a make it's usually a big (the nearest one)
 * so the point guard is free to receive; otherwise the nearest player.
 */
export function chooseInbounder(team, spot, handler) {
  const candidates = team.players.length > 1 ? team.players.filter((p) => p !== handler) : team.players;
  let best = null;
  let bestScore = Infinity;
  for (const p of candidates) {
    const d = Math.hypot(p.x - spot.x, p.y - spot.y);
    const bigBonus = spot.kind === INBOUND.BASELINE && (p.position === 'C' || p.position === 'PF') ? -8 : 0;
    const score = d + bigBonus;
    if (score < bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

/** The team's primary ball handler. */
export function primaryHandler(team) {
  return team.players.reduce((a, b) => (b.ratings.handle + b.ratings.pass > a.ratings.handle + a.ratings.pass ? b : a), team.players[0]);
}

/** Where the primary receiver comes to meet a throw-in. */
export function receiveSpot(spot) {
  return {
    x: clamp(spot.x + spot.intoCourt.x * 11 + (spot.kind === INBOUND.BASELINE ? 0 : 4), 3, COURT.LENGTH - 3),
    y: clamp(spot.kind === INBOUND.BASELINE ? COURT.MID_Y + (spot.y - COURT.MID_Y) * 0.4 : spot.y + spot.intoCourt.y * 10, 4, COURT.WIDTH - 4),
  };
}

/** Is this floor point in the frontcourt of the team attacking `hoop`? */
export const inFrontcourt = (point, hoop) => (point.x - COURT.MID_X) * hoop.end > 0;

export const isOutOfBounds = (point, margin = 0) =>
  point.x < -margin || point.x > COURT.LENGTH + margin || point.y < -margin || point.y > COURT.WIDTH + margin;
