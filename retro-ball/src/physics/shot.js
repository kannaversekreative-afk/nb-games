import { PHYSICS, SHOOTING } from '../config/constants.js';
import { SLIDERS } from '../config/sliders.js';
import { clamp, lerp } from '../core/math.js';
import { launchVelocity, minimumEnergyAngle, velocityForFlightTime } from './trajectory.js';

const MAX_ARC = (78 * Math.PI) / 180;

/**
 * Shot resolution, in two honest steps:
 *
 *   1. Skill and circumstance (rating, distance, contest, release timing,
 *      movement, fatigue) set a SPREAD — how far from the rim centre the
 *      shooter's aim point may wander.
 *   2. A real ballistic arc is launched at that aim point and the rim /
 *      backboard physics decides make or miss.
 *
 * So a "bad" shot is a ball that actually flies short or wide, and a
 * shooter's roll-in is a ball that genuinely kissed the rim.
 */

export const SHOT_TYPE = Object.freeze({
  JUMPER: 'jumper',
  LAYUP: 'layup',
  DUNK: 'dunk',
  FREE_THROW: 'freeThrow',
});

/** Which rating applies to a shot from this distance (see players/ratings.js). */
export function shotRating(ratings, distance, type) {
  if (type === SHOT_TYPE.FREE_THROW) return ratings.freeThrow;
  if (type === SHOT_TYPE.LAYUP || type === SHOT_TYPE.DUNK || distance < 4) return ratings.layup;
  if (distance < 14) return ratings.close;
  if (distance < 22) return ratings.mid;
  return ratings.three;
}

/**
 * Standard deviation (feet) of the aim point on the rim plane.
 * All modifiers are 0..1 inputs, documented in SHOOTING.
 */
export function shotSpread({ rating, distance, type = SHOT_TYPE.JUMPER, contest = 0, timing = 0, movement = 0, fatigue = 0, multiplier = 1 }) {
  const r = clamp(rating, 0, 100) / 100;
  const free = type === SHOT_TYPE.FREE_THROW;
  const base = free ? 1 : SHOOTING.BASE_SPREAD + SHOOTING.SPREAD_PER_FOOT * distance;
  const skill = free ? lerp(SHOOTING.FREE_THROW_SPREAD_WORST, SHOOTING.FREE_THROW_SPREAD_BEST, r) : lerp(SHOOTING.SKILL_WORST, SHOOTING.SKILL_BEST, r);
  return (
    base *
    skill *
    (type === SHOT_TYPE.LAYUP ? SHOOTING.LAYUP_DIFFICULTY : 1) *
    (1 + SHOOTING.CONTEST_PENALTY * clamp(contest, 0, 1) * (type === SHOT_TYPE.LAYUP ? SHOOTING.LAYUP_CONTEST_SCALE : 1)) *
    (1 + SHOOTING.TIMING_PENALTY * clamp(timing, 0, 1)) *
    (1 + SHOOTING.MOVING_PENALTY * clamp(movement, 0, 1)) *
    (1 + SHOOTING.FATIGUE_PENALTY * clamp(fatigue, 0, 1)) *
    multiplier
  );
}

/**
 * Half-width (seconds either side of the apex) of a human shooter's green
 * window. Inputs are the same circumstances the spread model uses.
 */
export function greenWindow({ rating, distance, contest = 0, movement = 0, fatigue = 0, freeThrow = false, scale = 1 }) {
  const S = SLIDERS.shooting;
  const r = clamp(rating, 0, 100);
  const skill = clamp(0.35 + r / 115, 0.45, 1.25); // 75 → 1.0, 90 → 1.13, 50 → 0.78
  const range = freeThrow ? 1.1 : distance < 16 ? 1.12 : 1 - clamp((distance - S.GREEN_RANGE_START) / S.GREEN_RANGE_FALLOFF, 0, 0.85);
  const w =
    S.GREEN_WINDOW *
    skill *
    range *
    (1 - S.GREEN_CONTEST_SHRINK * clamp(contest, 0, 1)) *
    (1 - S.GREEN_MOVING_SHRINK * clamp(movement, 0, 1)) *
    (1 - S.GREEN_FATIGUE_SHRINK * clamp(fatigue, 0, 1)) *
    scale;
  return Math.max(S.GREEN_MIN, w);
}

/** Launch angle for a shot type: a bit above the minimum-energy arc. */
function shotArcAngle(type, from, target) {
  const bonus = type === SHOT_TYPE.LAYUP ? SHOOTING.LAYUP_ARC_BONUS : SHOOTING.JUMPER_ARC_BONUS;
  return minimumEnergyAngle(from, target) + (bonus * Math.PI) / 180;
}

/**
 * Build the launch for a shot from `from` (release point) at `hoop`.
 * @returns {{ velocity: {x,y,z}, aim: {x,y,z} }}
 */
export function buildShotLaunch(from, hoop, type, spread, rng) {
  const rim = hoop.rim;
  const dx = rim.x - from.x;
  const dy = rim.y - from.y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d; // depth axis (toward the rim)
  const uy = dy / d;
  const lateral = rng.gaussian() * spread;
  const depth = rng.gaussian() * spread * SHOOTING.LONG_RATIO + SHOOTING.AIM_DEPTH_BIAS;
  const aim = {
    x: rim.x + ux * depth - uy * lateral,
    y: rim.y + uy * depth + ux * lateral,
    z: rim.z,
  };
  if (type === SHOT_TYPE.LAYUP) return { velocity: fingerRollVelocity(from, aim), aim };
  // Cap the arc so near-vertical shots stay well-defined.
  const angle = Math.min(shotArcAngle(type, from, aim), MAX_ARC);
  const velocity = launchVelocity(from, aim, angle) ?? velocityForFlightTime(from, aim, 0.6);
  return { velocity, aim };
}

/**
 * Layups are released close to (often below) the rim, where a normal arc
 * would clip the front iron. A finger roll lofts the ball to a fixed peak
 * above the rim and lets it drop in.
 */
function fingerRollVelocity(from, aim) {
  const g = PHYSICS.GRAVITY;
  const peak = Math.max(from.z, aim.z) + SHOOTING.LAYUP_PEAK_ABOVE_RIM;
  const up = Math.sqrt((2 * (peak - from.z)) / g);
  const down = Math.sqrt((2 * (peak - aim.z)) / g);
  return velocityForFlightTime(from, aim, up + down);
}

/**
 * How contested a shot is, 0 (wide open) to 1 (smothered), from the real
 * positions of the defenders at the moment of release.
 */
export function computeContest(shooter, defenders, hoop, releaseZ) {
  const tx = hoop.rim.x - shooter.x;
  const ty = hoop.rim.y - shooter.y;
  const tl = Math.hypot(tx, ty) || 1;
  let best = 0;
  let second = 0;
  for (const d of defenders) {
    const dx = d.x - shooter.x;
    const dy = d.y - shooter.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 6) continue;
    const proximity = clamp((6 - dist) / 4.2, 0, 1);
    const front = dist > 0.01 ? (dx * tx + dy * ty) / (dist * tl) : 1;
    const facing = clamp((front + 0.6) / 1.6, 0, 1);
    const reachTop = d.z + d.standingReach + (d.isAirborne ? 0.3 : 0);
    const height = clamp(0.55 + (reachTop - (releaseZ - 1)) / 4, 0.35, 1.15);
    // contestBoost: the defender's Challenger badge (entities/player.js).
    const c = proximity * (0.3 + 0.7 * facing) * height * (1 + (d.contestBoost ?? 0));
    if (c > best) {
      second = best;
      best = c;
    } else if (c > second) second = c;
  }
  return clamp(best + second * 0.3, 0, 1);
}

/** Error-function approximation (Abramowitz & Stegun 7.1.26). */
function erf(x) {
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}

/**
 * Fast make-probability estimate for AI decision making. It approximates
 * the physics (the effective opening of the rim) without simulating it;
 * `tools/calibrate-shooting.mjs` reports how close it tracks the real thing.
 */
export function estimateMakeChance(spread, distance = 20, { freeThrow = false } = {}) {
  // Steeper close-range arcs see a wider effective opening.
  // Free throws: the effective opening narrows for very accurate shooters
  // (rim-outs on near-perfect shots), fit to the physics.
  const window = freeThrow
    ? SHOOTING.ESTIMATE_FREE_THROW_WINDOW - 0.224 * (0.275 - spread)
    : SHOOTING.ESTIMATE_WINDOW + Math.max(0, 10 - distance) * SHOOTING.ESTIMATE_CLOSE_BONUS;
  const p = erf(window / Math.max(spread, 1e-3));
  return clamp(p * p, 0, 0.98);
}
