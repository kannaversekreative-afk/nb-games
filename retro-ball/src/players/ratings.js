/**
 * Player ratings, tendencies and the overall (OVR) formula.
 *
 * Ratings (25–99) measure ABILITY. They are never used as a percentage
 * chance of anything: the shot model turns them into an aim spread and the
 * physics (live games) or its calibrated approximation (simulated games)
 * turns that into a make probability.
 *
 * Tendencies (0–100) measure what a player LIKES to do. They steer
 * decisions only; they never change whether an action succeeds.
 */

export const RATINGS = Object.freeze([
  // key          label           group
  ['three',      '3-Point',      'shooting'],
  ['mid',        'Mid-Range',    'shooting'],
  ['close',      'Close Shot',   'shooting'],
  ['freeThrow',  'Free Throw',   'shooting'],
  ['layup',      'Layup',        'finishing'],
  ['dunk',       'Dunk',         'finishing'],
  ['post',       'Post Control', 'finishing'],
  ['pass',       'Passing',      'playmaking'],
  ['handle',     'Ball Handle',  'playmaking'],
  ['perimD',     'Perimeter D',  'defense'],
  ['interiorD',  'Interior D',   'defense'],
  ['steal',      'Steal',        'defense'],
  ['block',      'Block',        'defense'],
  ['oreb',       'Off. Rebound', 'rebounding'],
  ['dreb',       'Def. Rebound', 'rebounding'],
  ['speed',      'Speed',        'athletic'],
  ['strength',   'Strength',     'athletic'],
  ['vertical',   'Vertical',     'athletic'],
  ['stamina',    'Stamina',      'athletic'],
  ['iq',         'Basketball IQ','mental'],
].map(([key, label, group]) => Object.freeze({ key, label, group })));

export const RATING_KEYS = Object.freeze(RATINGS.map((r) => r.key));

export const TENDENCIES = Object.freeze([
  ['usage',      'Usage'],
  ['threes',     'Shoot 3s'],
  ['midrange',   'Shoot Mid-Range'],
  ['drive',      'Drive to Rim'],
  ['postUp',     'Post Up'],
  ['passFirst',  'Pass First'],
  ['pickRoll',   'Run Pick & Roll'],
  ['rollMan',    'Roll (vs Pop)'],
  ['cut',        'Cut Off Ball'],
  ['transition', 'Push in Transition'],
  ['crash',      'Crash Offensive Glass'],
  ['gamble',     'Gamble for Steals'],
].map(([key, label]) => Object.freeze({ key, label })));

export const TENDENCY_KEYS = Object.freeze(TENDENCIES.map((t) => t.key));

export const POSITIONS = Object.freeze(['PG', 'SG', 'SF', 'PF', 'C']);

/**
 * Position baselines: an average NBA rotation player (OVR 70) at each spot.
 * The generator starts here, then applies archetype, height and talent.
 */
export const POSITION_BASE = Object.freeze({
  PG: { three: 70, mid: 68, close: 60, freeThrow: 77, layup: 70, dunk: 40, post: 35, pass: 76, handle: 78, perimD: 64, interiorD: 35, steal: 62, block: 30, oreb: 30, dreb: 45, speed: 80, strength: 45, vertical: 68, stamina: 78, iq: 70 },
  SG: { three: 72, mid: 69, close: 60, freeThrow: 77, layup: 68, dunk: 55, post: 40, pass: 62, handle: 68, perimD: 65, interiorD: 40, steal: 58, block: 35, oreb: 35, dreb: 48, speed: 76, strength: 50, vertical: 70, stamina: 76, iq: 66 },
  SF: { three: 67, mid: 66, close: 62, freeThrow: 73, layup: 67, dunk: 62, post: 50, pass: 58, handle: 60, perimD: 66, interiorD: 50, steal: 55, block: 45, oreb: 45, dreb: 58, speed: 70, strength: 60, vertical: 70, stamina: 75, iq: 66 },
  PF: { three: 58, mid: 60, close: 65, freeThrow: 69, layup: 65, dunk: 68, post: 62, pass: 52, handle: 50, perimD: 58, interiorD: 64, steal: 48, block: 58, oreb: 62, dreb: 70, speed: 62, strength: 70, vertical: 65, stamina: 72, iq: 64 },
  C:  { three: 42, mid: 50, close: 66, freeThrow: 63, layup: 66, dunk: 72, post: 64, pass: 48, handle: 38, perimD: 48, interiorD: 72, steal: 42, block: 70, oreb: 72, dreb: 78, speed: 52, strength: 80, vertical: 62, stamina: 70, iq: 64 },
});

/** Average height (inches) by position, 2024-25 NBA rotation players. */
export const POSITION_HEIGHT = Object.freeze({ PG: 75, SG: 77, SF: 79, PF: 81, C: 84 });

/** How much each rating counts toward OVR at each position (weights sum to 1 per position). */
const OVR_WEIGHTS = {
  PG: { three: 0.13, mid: 0.08, close: 0.03, freeThrow: 0.03, layup: 0.08, dunk: 0.01, pass: 0.14, handle: 0.13, perimD: 0.08, steal: 0.04, dreb: 0.02, speed: 0.08, vertical: 0.02, stamina: 0.02, iq: 0.11 },
  SG: { three: 0.16, mid: 0.1, close: 0.04, freeThrow: 0.03, layup: 0.08, dunk: 0.03, pass: 0.07, handle: 0.09, perimD: 0.1, steal: 0.04, dreb: 0.03, speed: 0.07, vertical: 0.03, stamina: 0.02, iq: 0.11 },
  SF: { three: 0.12, mid: 0.09, close: 0.06, freeThrow: 0.02, layup: 0.08, dunk: 0.04, post: 0.03, pass: 0.06, handle: 0.06, perimD: 0.11, interiorD: 0.04, steal: 0.03, block: 0.03, dreb: 0.05, speed: 0.05, strength: 0.03, vertical: 0.03, iq: 0.07 },
  PF: { three: 0.07, mid: 0.06, close: 0.1, freeThrow: 0.02, layup: 0.07, dunk: 0.06, post: 0.07, pass: 0.04, handle: 0.03, perimD: 0.06, interiorD: 0.1, block: 0.07, oreb: 0.05, dreb: 0.08, strength: 0.05, vertical: 0.02, iq: 0.05 },
  C:  { three: 0.03, mid: 0.03, close: 0.12, freeThrow: 0.02, layup: 0.06, dunk: 0.08, post: 0.08, pass: 0.03, handle: 0.01, perimD: 0.03, interiorD: 0.14, block: 0.12, oreb: 0.07, dreb: 0.1, strength: 0.05, iq: 0.03 },
};

/** How much a rating matters at a position (0 if it isn't part of the OVR formula). */
export function positionWeight(pos, key) {
  return OVR_WEIGHTS[pos][key] ?? 0;
}

function weighted(ratings, pos) {
  let sum = 0;
  for (const [key, w] of Object.entries(OVR_WEIGHTS[pos])) sum += (ratings[key] ?? 50) * w;
  return sum;
}

// Offsets so an exact position baseline is a 70 overall.
const OVR_OFFSET = Object.fromEntries(POSITIONS.map((pos) => [pos, 70 - weighted(POSITION_BASE[pos], pos)]));

/** Overall rating, 40–99. */
export function overall(player) {
  const raw = weighted(player.ratings, player.pos) + OVR_OFFSET[player.pos];
  // Stretch the top end: elite players separate from very good ones.
  const stretched = raw > 80 ? 80 + (raw - 80) * 1.25 : raw;
  return Math.max(40, Math.min(99, Math.round(stretched)));
}

/** Rating that governs a shot from a given distance (feet). */
export function shootingRating(ratings, distance, { layup = false, freeThrow = false } = {}) {
  if (freeThrow) return ratings.freeThrow;
  if (layup || distance < 4) return ratings.layup;
  if (distance < 14) return ratings.close;
  if (distance < 22) return ratings.mid;
  return ratings.three;
}

export const clampRating = (v) => Math.max(25, Math.min(99, Math.round(v)));
