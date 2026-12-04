import { clamp } from '../core/math.js';
import { ARCHETYPES, archetypesFor } from './archetypes.js';
import { randomLook } from './appearance.js';
import { FIRST_NAMES, LAST_NAMES } from './names.js';
import { POSITION_BASE, POSITION_HEIGHT, RATING_KEYS, TENDENCY_KEYS, clampRating, overall, positionWeight } from './ratings.js';

/**
 * Player factory. A player is plain serialisable data — everything a save
 * file, the possession simulator and the live engine need:
 *
 *   { id, first, last, pos, height (in), weight (lb), age, archetype,
 *     ratings, potential, tendencies, look, number, contract, injury }
 */

const ATHLETIC = new Set(['speed', 'strength', 'vertical', 'stamina']);

/** Random id from the seeded RNG, so a seeded league always gets the same ids. */
export function nextPlayerId(rng) {
  const part = () => Math.floor(rng.next() * 2 ** 31).toString(36).padStart(6, '0');
  return `p${part()}${part()}`;
}

/**
 * @param {object} rng
 * @param {object} o
 *   pos        'PG'..'C'
 *   target     target OVR the player should land near
 *   age        years
 *   archetype  optional archetype id
 */
export function generatePlayer(rng, { pos, target = 70, age = 26, archetype = null }) {
  const arch = archetype ?? rng.pick(archetypesFor(pos));
  const def = ARCHETYPES[arch];
  const heightDelta = Math.round(rng.gaussian() * 1.6);
  const height = POSITION_HEIGHT[pos] + clamp(heightDelta, -4, 4);
  const weight = Math.round(185 + (height - 75) * 7.5 + rng.gaussian() * 12 + (pos === 'C' ? 10 : 0));

  // Baseline + archetype + body + personal quirks.
  const ratings = {};
  for (const key of RATING_KEYS) {
    let v = POSITION_BASE[pos][key] + (def.ratings[key] ?? 0) + rng.gaussian() * 4.5;
    // Taller than his position average: better around the rim, slower on the perimeter.
    if (key === 'block' || key === 'dreb' || key === 'oreb' || key === 'interiorD') v += heightDelta * 1.4;
    if (key === 'speed' || key === 'handle') v -= heightDelta * 1.3;
    ratings[key] = v;
  }

  // Talent: shift skills until the OVR lands near the target.
  for (let i = 0; i < 6; i++) {
    const ovr = overall({ pos, ratings: Object.fromEntries(RATING_KEYS.map((k) => [k, clampRating(ratings[k])])) });
    const diff = target - ovr;
    if (Math.abs(diff) < 0.6) break;
    // Skills that define the position move most, so stars stay specialists.
    for (const key of RATING_KEYS) ratings[key] += diff * ((ATHLETIC.has(key) ? 0.3 : 0.45) + positionWeight(pos, key) * 6);
  }
  // Age shapes athleticism: young legs, veteran savvy.
  const youth = clamp((27 - age) / 8, -1, 1);
  ratings.speed += youth * 3;
  ratings.vertical += youth * 4;
  ratings.stamina += youth * 2;
  ratings.iq -= youth * 4;
  // Elite marks are rare: compress everything above 88 so a 99 is a once-a-generation skill.
  for (const key of RATING_KEYS) ratings[key] = clampRating(ratings[key] > 88 ? 88 + (ratings[key] - 88) * 0.45 : ratings[key]);

  const tendencies = {};
  for (const key of TENDENCY_KEYS) tendencies[key] = clamp(Math.round(def.tendencies[key] + rng.gaussian() * 9), 0, 100);
  // Better players get the ball more.
  tendencies.usage = clamp(Math.round(tendencies.usage + (target - 72) * 0.9), 5, 95);

  const player = {
    id: nextPlayerId(rng),
    first: rng.pick(FIRST_NAMES),
    last: rng.pick(LAST_NAMES),
    pos,
    height,
    weight,
    age,
    archetype: arch,
    ratings,
    potential: 0,
    tendencies,
    look: randomLook(rng),
    number: pickNumber(rng, pos),
    contract: null,
    injury: null,
  };
  player.potential = potentialFor(rng, overall(player), age);
  return player;
}

/** Ceiling: young players have room to grow, veterans are what they are. */
export function potentialFor(rng, ovr, age) {
  const room = age <= 20 ? 14 : age <= 22 ? 10 : age <= 24 ? 6 : age <= 26 ? 3 : 0;
  return clamp(Math.round(ovr + room * (0.4 + rng.next() * 0.9) + rng.gaussian() * 2), ovr, 99);
}

function pickNumber(rng, pos) {
  const pool = pos === 'C' || pos === 'PF' ? [0, 1, 4, 5, 8, 12, 13, 14, 15, 21, 22, 23, 25, 31, 32, 33, 34, 35, 40, 41, 42, 44, 45, 50, 54, 55] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 20, 22, 23, 24, 25, 30];
  return rng.pick(pool);
}

/** Realistic league age distribution (peak 23–28, tail to 37). */
export function randomAge(rng) {
  const a = 19 + Math.abs(rng.gaussian()) * 5.5 + rng.next() * 4;
  return Math.round(clamp(a, 19, 37));
}

export const fullName = (p) => `${p.first} ${p.last}`;
