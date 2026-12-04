import { clamp } from '../core/math.js';
import { RATING_KEYS, clampRating, overall, positionWeight } from '../players/ratings.js';

/**
 * Player development and aging, applied once per offseason.
 *
 * NBA aging curve: young players improve fast (most growth by 23–24), peak
 * 25–28, athleticism fades from ~30 and falls off a cliff in the mid-30s.
 * How much a young player grows depends on the room under his potential,
 * how much he played and the coach's development rating.
 */
const ATHLETIC = new Set(['speed', 'vertical', 'stamina', 'strength']);

/** Expected OVR change for one offseason at this age (before minutes and coaching). */
export function agingDelta(age) {
  if (age <= 20) return 4.5;
  if (age <= 22) return 3.2;
  if (age <= 24) return 1.8;
  if (age <= 27) return 0.6;
  if (age <= 29) return -0.3;
  if (age <= 31) return -1.3;
  if (age <= 33) return -2.6;
  return -4.2;
}

/**
 * @param {object} p           player data (mutated)
 * @param {object} o.minutes   minutes per game last season
 * @param {number} o.coachDev  head coach development rating (0–100)
 * @param {number} o.bonus     extra OVR points (Player Career training)
 * @returns {number} OVR change
 */
export function developPlayer(rng, p, { minutes = 15, coachDev = 60, bonus = 0 } = {}) {
  const before = overall(p);
  const room = Math.max(0, p.potential - before);
  let delta = agingDelta(p.age) + rng.gaussian() * 1.6;
  if (delta > 0) {
    // Growth needs room, reps and coaching.
    delta *= clamp(room / 8, 0.15, 1.4) * (0.75 + clamp(minutes, 0, 36) / 72) * (0.8 + coachDev / 250);
  }
  delta += bonus;
  applyDelta(rng, p, delta);
  p.age += 1;
  // Potential is a projection: it moves as the player shows what he is.
  const after = overall(p);
  if (p.age <= 25) p.potential = clamp(Math.round(p.potential + rng.gaussian() * 2.5 + (after - before - agingDelta(p.age - 1)) * 0.5), after, 99);
  else p.potential = Math.max(after, Math.min(p.potential, after + Math.max(0, 27 - p.age)));
  return after - before;
}

/** Spread an OVR change across ratings: skills that define the position move most; decline hits athleticism first. */
export function applyDelta(rng, p, delta) {
  for (const key of RATING_KEYS) {
    let k;
    if (ATHLETIC.has(key)) k = delta < 0 ? 1.7 : 0.45;
    else if (key === 'iq') k = delta < 0 ? -0.3 : 0.6;
    else k = 0.55 + positionWeight(p.pos, key) * 6;
    p.ratings[key] = clampRating(p.ratings[key] + delta * k + rng.gaussian() * 0.8);
  }
}

/** Should he hang them up? Old and slipping, or unsigned and fading. */
export function wantsToRetire(rng, p) {
  const ovr = overall(p);
  if (p.age >= 39) return true;
  if (p.age >= 37) return rng.chance(ovr < 78 ? 0.85 : 0.45);
  if (p.age >= 35) return rng.chance(ovr < 70 ? 0.6 : ovr < 78 ? 0.25 : 0.08);
  if (p.age >= 32 && !p.teamId) return rng.chance(ovr < 62 ? 0.55 : 0.1);
  return false;
}
