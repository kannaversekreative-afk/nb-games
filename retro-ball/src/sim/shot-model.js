import { SHOT_TYPE, estimateMakeChance, shotSpread } from '../physics/shot.js';

/**
 * Shot zones for the possession simulator, with the distance range a shot
 * from that zone is taken at. Make probability uses the SAME spread model as
 * live games (physics/shot.js) via its calibrated analytic approximation, so
 * a player shoots the same in a simulated game as when you play him.
 */
export const ZONES = Object.freeze({
  rim: { distance: [1.5, 4], points: 2, rating: 'layup', type: SHOT_TYPE.LAYUP },
  paint: { distance: [5, 13], points: 2, rating: 'close', type: SHOT_TYPE.JUMPER },
  mid: { distance: [14, 21.5], points: 2, rating: 'mid', type: SHOT_TYPE.JUMPER },
  corner3: { distance: [22, 22.8], points: 3, rating: 'three', type: SHOT_TYPE.JUMPER },
  three: { distance: [23.75, 27], points: 3, rating: 'three', type: SHOT_TYPE.JUMPER },
});

export const isThree = (zone) => zone === 'three' || zone === 'corner3';
export const foulZone = (zone) => (zone === 'corner3' ? 'three' : zone);

/**
 * Probability the shot goes in.
 * @param {object} shooter  sim player (uses effective ratings)
 * @param {object} o        zone, contest 0–1, movement 0–1, fatigue 0–1, distance, dunk, multiplier
 */
export function makeProbability(shooter, { zone, contest, movement, fatigue, distance, dunk = false, multiplier = 1 }) {
  const z = ZONES[zone];
  if (dunk) {
    // A dunk only misses when it's contested hard or the dunker isn't a natural finisher.
    return Math.min(0.98, 0.9 + shooter.r.dunk / 1000 - contest * 0.2);
  }
  const spread = shotSpread({ rating: shooter.r[z.rating], distance, type: z.type, contest, movement, fatigue, multiplier });
  return estimateMakeChance(spread, distance);
}

export function freeThrowProbability(shooter, multiplier = 1) {
  const spread = shotSpread({ rating: shooter.r.freeThrow, distance: 13.75, type: SHOT_TYPE.FREE_THROW, fatigue: shooter.fatigue, multiplier });
  return estimateMakeChance(spread, 13.75, { freeThrow: true });
}

/** Expected points of a look (for shot-vs-pass decisions), before blocks and fouls. */
export function expectedPoints(shooter, look) {
  return makeProbability(shooter, look) * ZONES[look.zone].points;
}
