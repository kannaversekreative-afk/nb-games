import { FIRST_NAMES, LAST_NAMES } from '../players/names.js';
import { OFFENSES, SCHEMES } from '../sim/strategy.js';

/**
 * Head coaches. A coach's rating sharpens sets and rotations in the
 * simulator; development speeds up young players' growth; his styles set
 * how the team plays (pace/threes/inside, and the defensive scheme).
 */
export function generateCoach(rng, { quality = null } = {}) {
  const rating = quality ?? Math.round(45 + rng.next() * 45);
  return {
    name: `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`,
    rating,
    development: Math.round(40 + rng.next() * 50),
    offense: rng.pick(OFFENSES),
    defense: rng.pick(SCHEMES.filter((s) => s !== 'zone' || rng.chance(0.25))),
    salary: Math.round((2 + rating / 12) * 10) / 10,
    age: 38 + Math.floor(rng.next() * 30),
  };
}

export const OFFENSE_LABELS = Object.freeze({ balanced: 'Balanced', pace: 'Seven Seconds (pace)', threes: 'Five-Out (threes)', inside: 'Inside-Out (post)' });
export const DEFENSE_LABELS = Object.freeze({ man: 'Man-to-Man', switch: 'Switch Everything', drop: 'Drop Coverage', zone: '2-3 Zone' });
