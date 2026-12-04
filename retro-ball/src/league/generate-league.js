import { TEAMS } from '../config/teams.js';
import { clamp } from '../core/math.js';
import { createRng } from '../core/rng.js';
import { generatePlayer, randomAge } from '../players/generate.js';
import { overall } from '../players/ratings.js';
import { marketValue } from './finances.js';

/**
 * Builds a league's people: 30 teams × 13 players plus a free-agent pool.
 * The same seed always produces the same league (exhibition games use
 * DEFAULT_LEAGUE_SEED so rosters are stable between sessions).
 */
export const DEFAULT_LEAGUE_SEED = 2026;

/** Talent by roster slot, best → 13th man (OVR targets before team strength). */
const SLOT_TARGETS = [80, 76, 74, 72, 70, 69, 67, 66, 64, 62, 60, 58, 56];
const STARTER_POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
const BENCH_POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C', 'G', 'F', 'C'];

export function generatePeople(seed = DEFAULT_LEAGUE_SEED) {
  const rng = createRng(seed);
  const players = {};
  const teams = TEAMS.map((identity) => ({ id: identity.id, roster: [] }));

  // A handful of franchise players and All-Stars, spread around the league.
  const order = teams.map((_, i) => i).sort(() => rng.next() - 0.5);
  const starBoost = new Map();
  order.slice(0, 9).forEach((i) => starBoost.set(i, 8 + rng.next() * 7)); // superstars 88–95
  order.slice(9, 20).forEach((i) => starBoost.set(i, 3 + rng.next() * 4)); // all-stars 83–87

  teams.forEach((team, ti) => {
    const strength = rng.gaussian() * 2.2;
    const targets = SLOT_TARGETS.map((t, i) => t + strength * (i < 8 ? 1 : 0.5) + rng.gaussian() * 1.5);
    if (starBoost.has(ti)) targets[0] += starBoost.get(ti);
    // Randomise who the star is: talent order is shuffled across starters, and across the bench.
    const starters = shuffle(rng, targets.slice(0, 5));
    const bench = shuffle(rng, targets.slice(5));
    const positions = [...STARTER_POSITIONS, ...BENCH_POSITIONS];
    const talents = [...starters, ...bench];
    positions.forEach((slotPos, i) => {
      const pos = resolvePosition(rng, slotPos);
      const target = talents[i];
      const age = target > 82 ? Math.round(23 + rng.next() * 8) : randomAge(rng);
      const p = generatePlayer(rng, { pos, target: clamp(target, 45, 97), age });
      p.teamId = team.id;
      p.contract = { salary: initialSalary(rng, p), years: 1 + Math.floor(rng.next() * 4) };
      players[p.id] = p;
      team.roster.push(p.id);
    });
    dedupeNumbers(rng, team.roster.map((id) => players[id]));
  });

  // Unsigned veterans and fringe players.
  const freeAgents = [];
  for (let i = 0; i < 30; i++) {
    const pos = rng.pick(STARTER_POSITIONS);
    const p = generatePlayer(rng, { pos, target: 54 + rng.next() * 12, age: randomAge(rng) });
    p.teamId = null;
    p.contract = null;
    players[p.id] = p;
    freeAgents.push(p.id);
  }
  return { teams, players, freeAgents };
}

function initialSalary(rng, p) {
  // Existing deals were signed in the past: some players are bargains, some overpaid.
  const v = marketValue(p) * (0.7 + rng.next() * 0.6);
  return Math.round(Math.max(1.2, Math.min(49.2, v)) * 10) / 10;
}

function resolvePosition(rng, slot) {
  if (slot === 'G') return rng.chance(0.5) ? 'PG' : 'SG';
  if (slot === 'F') return rng.chance(0.5) ? 'SF' : 'PF';
  return slot;
}

function shuffle(rng, list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function dedupeNumbers(rng, roster) {
  const used = new Set();
  for (const p of roster) {
    while (used.has(p.number)) p.number = Math.floor(rng.next() * 56);
    used.add(p.number);
  }
}

/** Players on a team, best first. */
export function sortedRoster(players, roster) {
  return roster.map((id) => players[id]).sort((a, b) => overall(b) - overall(a));
}
