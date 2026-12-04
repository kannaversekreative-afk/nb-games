import { HOOP } from '../config/constants.js';
import { clamp } from '../core/math.js';
import { pointSegmentDist2 } from '../core/math.js';
import { distanceToRim, isThreePointSpot } from '../physics/hoop.js';
import { SHOT_TYPE, computeContest, estimateMakeChance, shotRating, shotSpread } from '../physics/shot.js';

/**
 * Shared AI judgement: how good is a shot from here, and is a passing
 * lane safe? Uses the same spread model as the real shot, so the CPU's
 * shot selection reflects what the physics will actually do.
 */

const opponentsOf = (match, p) => match.teams[1 - p.team.index].players;

/** Expected points of a shot by `p` from floor point `at` (defaults to where p stands). */
export function shotValue(match, p, at = p) {
  const hoop = p.team.attacking;
  const distance = distanceToRim(at, hoop);
  if (distance > 34) return 0;
  const type = distance < 6 ? SHOT_TYPE.LAYUP : SHOT_TYPE.JUMPER;
  const shooter = { x: at.x, y: at.y };
  const contest = computeContest(shooter, opponentsOf(match, p), hoop, HOOP.RIM_HEIGHT - 1);
  const spread = shotSpread({
    rating: shotRating(p.ratings, distance, type),
    distance,
    type,
    contest,
    movement: 0.15,
    fatigue: p.fatigue,
    multiplier: match.spreadMultiplierFor(p),
  });
  const points = isThreePointSpot(at, hoop) ? 3 : 2;
  return estimateMakeChance(spread, distance) * points * (1 - blockRisk(match, p, at, type));
}

/**
 * Chance a defender in front can get a hand on the shot: compares each
 * defender's max reach with the shooter's release height. Real shooters
 * don't rise up into a 7-footer standing an arm's length away.
 */
export function blockRisk(match, p, at, type) {
  const hoop = p.team.attacking;
  const release = type === SHOT_TYPE.LAYUP ? p.standingReach + p.leap * 0.82 : p.height * 1.15 + p.leap * 0.72;
  let risk = 0;
  for (const o of opponentsOf(match, p)) {
    const dx = o.x - at.x;
    const dy = o.y - at.y;
    const d = Math.hypot(dx, dy);
    if (d > 5) continue;
    const inFront = (dx * (hoop.rim.x - at.x) + dy * (hoop.rim.y - at.y)) > 0;
    if (!inFront) continue;
    const over = o.standingReach + o.leap * 0.85 - release;
    if (over <= -0.4) continue;
    risk = Math.max(risk, clamp((over + 0.4) / 1.6, 0, 1) * clamp((5 - d) / 3, 0, 1) * (0.4 + o.ratings.block / 200));
  }
  return clamp(risk, 0, 0.8);
}

/** Is any opponent close enough to the line of a pass to pick it off? */
export function passLaneOpen(match, from, to, { ignoreNear = 0 } = {}) {
  // Check against where the receiver and defenders are heading, not just where they are.
  const lead = { x: to.x + to.vx * 0.4, y: to.y + to.vy * 0.4 };
  for (const o of opponentsOf(match, from)) {
    // An inbounder throws around the man waving his arms in front of him.
    if (ignoreNear && Math.hypot(o.x - from.x, o.y - from.y) < ignoreNear) continue;
    const ahead = { x: o.x + o.vx * 0.25, y: o.y + o.vy * 0.25 };
    if (pointSegmentDist2(ahead, from, lead) < 2.6 || pointSegmentDist2(o, from, lead) < 2.4) return false;
  }
  return true;
}

/** Is the path to the rim free enough to attack? */
export function driveLaneOpen(match, p, ignore = null) {
  const rim = p.team.attacking.rim;
  for (const o of opponentsOf(match, p)) {
    if (o === ignore) continue;
    const ahead = (o.x - p.x) * (rim.x - p.x) + (o.y - p.y) * (rim.y - p.y) > 0;
    if (ahead && pointSegmentDist2(o, p, rim) < 3.2) return false;
  }
  return true;
}

/** Distance to the nearest opponent — a quick "how open am I" reading. */
export function openness(match, p) {
  let best = Infinity;
  for (const o of opponentsOf(match, p)) best = Math.min(best, Math.hypot(o.x - p.x, o.y - p.y));
  return best;
}
