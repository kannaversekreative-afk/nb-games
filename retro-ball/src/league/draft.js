import { clamp } from '../core/math.js';
import { generatePlayer } from '../players/generate.js';
import { overall, POSITIONS } from '../players/ratings.js';
import { rookieContract } from './finances.js';

/**
 * Draft: prospect classes, the lottery (2019+ NBA odds) and selections.
 */

/** Chance of landing the #1 pick, worst record first (NBA since 2019). */
export const LOTTERY_ODDS = Object.freeze([14, 14, 14, 12.5, 10.5, 9, 7.5, 6, 4.5, 3, 2, 1.5, 1, 0.5]);

export function generateDraftClass(rng, year, size = 70) {
  const list = [];
  for (let i = 0; i < size; i++) {
    const age = clamp(Math.round(19 + Math.abs(rng.gaussian()) * 1.6), 19, 23);
    // Most prospects are raw; a few each year are ready to help now.
    const tier = rng.next();
    const target = tier < 0.04 ? 70 + rng.next() * 5 : tier < 0.2 ? 62 + rng.next() * 7 : 46 + rng.next() * 16;
    const p = generatePlayer(rng, { pos: rng.pick(POSITIONS), target, age });
    // Younger prospects have more runway.
    p.potential = clamp(Math.round(overall(p) + (23 - age) * 3 + 6 + rng.next() * 16 + (tier < 0.04 ? 6 : 0)), overall(p) + 3, 97);
    p.teamId = null;
    p.contract = null;
    p.prospect = { year, scouted: 0 };
    list.push(p);
  }
  return list;
}

/** Projected value of a prospect to a CPU front office (with scouting error). */
export function prospectValue(rng, p, noise = 4) {
  return p.potential * 0.6 + overall(p) * 0.4 + rng.gaussian() * noise;
}

/**
 * Draft order for `year`. `ranking` is every team id, worst record first;
 * `playoffTeams` is the set that made the playoffs (they skip the lottery).
 * Returns slots of { pick, round, original, owner }.
 */
export function draftOrder(rng, league, ranking, playoffTeams, year) {
  const lotteryTeams = ranking.filter((id) => !playoffTeams.has(id)).slice(0, 14);
  const rest = ranking.filter((id) => !lotteryTeams.includes(id));
  // Draw the top four by weighted lottery, the rest of the lottery by record.
  const pool = lotteryTeams.map((id, i) => ({ id, w: LOTTERY_ODDS[i] ?? 0.5 }));
  const winners = [];
  for (let k = 0; k < 4 && pool.length; k++) {
    const total = pool.reduce((s, t) => s + t.w, 0);
    let roll = rng.next() * total;
    let idx = 0;
    for (; idx < pool.length - 1; idx++) {
      roll -= pool[idx].w;
      if (roll <= 0) break;
    }
    winners.push(pool.splice(idx, 1)[0].id);
  }
  const first = [...winners, ...pool.map((t) => t.id), ...rest];
  const second = ranking.slice();
  const slots = [];
  first.forEach((id, i) => slots.push({ pick: i + 1, round: 1, original: id, owner: ownerOf(league, id, year, 1) }));
  second.forEach((id, i) => slots.push({ pick: 31 + i, round: 2, original: id, owner: ownerOf(league, id, year, 2) }));
  return { slots, lotteryWinners: winners };
}

function ownerOf(league, original, year, round) {
  for (const t of league.teams) if (t.picks.some((p) => p.year === year && p.round === round && p.original === original)) return t.id;
  return original;
}

/** CPU team's choice: best available by its board, nudged toward positions it lacks. */
export function cpuPick(rng, league, teamId, available) {
  const team = league.teams.find((t) => t.id === teamId);
  const have = new Set(team.roster.map((id) => league.players[id].pos));
  let best = null;
  let bestV = -Infinity;
  for (const id of available) {
    const p = league.players[id];
    const v = prospectValue(rng, p) + (have.has(p.pos) ? 0 : 1.5);
    if (v > bestV) {
      bestV = v;
      best = id;
    }
  }
  return best;
}

/** Put a drafted prospect on a team with a rookie-scale deal. */
export function signDraftee(league, playerId, teamId, slot) {
  const p = league.players[playerId];
  p.teamId = teamId;
  p.contract = rookieContract(slot.pick);
  p.draft = { year: p.prospect?.year ?? league.year, pick: slot.pick, round: slot.round, team: teamId };
  delete p.prospect;
  league.teams.find((t) => t.id === teamId).roster.push(playerId);
}
