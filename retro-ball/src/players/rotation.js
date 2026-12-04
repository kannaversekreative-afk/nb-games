import { overall } from './ratings.js';

/**
 * Lineups and minutes. A coach starts the best player he has at each
 * position (allowing a guard to slide over, or a big to play the 4), then
 * brings the bench in by quality.
 */

const ORDER = ['PG', 'SG', 'SF', 'PF', 'C'];
const posIndex = (pos) => ORDER.indexOf(pos);

/** How well a player fits a lineup slot: exact 0, neighbour -3, two away -9. */
export function positionPenalty(playerPos, slotPos) {
  const d = Math.abs(posIndex(playerPos) - posIndex(slotPos));
  return d === 0 ? 0 : d === 1 ? -3 : -9 - (d - 2) * 6;
}

/** Order a roster: five starters (PG→C) then the bench, best first. Injured players go last. */
export function defaultRotation(players) {
  const healthy = players.filter((p) => !p.injury);
  const hurt = players.filter((p) => p.injury);
  const pool = new Set(healthy);
  const starters = {};
  // Fill the scarcest spots first so a team's only center isn't spent at PF.
  for (const slot of ['C', 'PG', 'PF', 'SG', 'SF']) {
    let best = null;
    let bestScore = -Infinity;
    for (const p of pool) {
      const s = overall(p) + positionPenalty(p.pos, slot);
      if (s > bestScore) {
        bestScore = s;
        best = p;
      }
    }
    if (best) {
      starters[slot] = best;
      pool.delete(best);
    }
  }
  const lineup = ORDER.map((slot) => starters[slot]).filter(Boolean);
  const bench = [...pool].sort((a, b) => overall(b) - overall(a));
  return [...lineup, ...bench, ...hurt];
}

/**
 * Players for a small-sided game (1v1 … 4v4), taken from the starters so
 * the matchups make sense: 2 → guard + big, 3 → guard, wing, big…
 */
export function smallLineup(rotation, size) {
  const starters = rotation.slice(0, 5);
  const picks = { 1: null, 2: [0, 4], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4] }[size];
  if (!picks) return [starters.reduce((a, b) => (overall(b) > overall(a) ? b : a))];
  return picks.map((i) => starters[i]).filter(Boolean);
}

/**
 * Target minutes per game (48-minute game) by rotation slot — a typical
 * nine-man NBA rotation: starters ~32–36, sixth man ~26, deep bench spot minutes.
 */
export const TARGET_MINUTES = Object.freeze([35, 33, 32, 31, 30, 25, 20, 17, 12, 7, 4, 2, 2, 0, 0]);
