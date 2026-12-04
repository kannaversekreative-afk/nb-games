import { PLAYER, RULES } from '../config/constants.js';
import { clamp } from '../core/math.js';
import { positionPenalty } from '../players/rotation.js';
import { overall } from '../players/ratings.js';
import { isCrunchTime, timeScale } from './clock.js';
import { fouledOut } from './fouls.js';
import { badge } from '../players/badges.js';

/**
 * The bench: energy, minutes, substitutions, timeouts and foul trouble.
 * Substitutions only happen when the ball is dead, as in the real game.
 */

/** Drain energy on the floor and recover it on the bench, per second of running game clock. */
export function tickEnergy(match, dt) {
  const k = dt * timeScale(match);
  for (const team of match.teams) {
    for (const p of team.players) {
      const effort = p.sprinting ? PLAYER.SPRINT_DRAIN_MULTIPLIER : 1;
      const workHorse = 1 - badge(p, 'workHorse');
      p.stamina = clamp(p.stamina - PLAYER.ENERGY_DRAIN * effort * workHorse * (1.45 - p.ratings.stamina / 110) * k, 0, 1);
      p.stats.min += k / 60;
    }
    for (const p of team.bench) p.stamina = clamp(p.stamina + PLAYER.ENERGY_RECOVER * k, 0, 1);
  }
}

/** Breathers in a timeout or between quarters. */
export function restAll(match, amount) {
  for (const team of match.teams) for (const p of [...team.players, ...team.bench]) p.stamina = clamp(p.stamina + amount, 0, 1);
}

/** Foul trouble: how many fouls is too many to keep playing in this quarter? */
function foulTroubleLimit(match) {
  if (match.period >= RULES.QUARTERS) return RULES.FOUL_OUT; // play them in the 4th
  return match.period + 1; // 2 in the 1st, 3 in the 2nd, 4 in the 3rd
}

function canPlay(p) {
  return !fouledOut(p) && !p.data.injury;
}

/** Best bench replacement for a player, or null. */
function replacementFor(team, out, { minEnergy }) {
  let best = null;
  let bestScore = -Infinity;
  for (const b of team.bench) {
    if (!canPlay(b) || b.stamina < minEnergy) continue;
    const score = overall(b.data) + positionPenalty(b.position, out.position) + b.stamina * 6;
    if (score > bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

/**
 * Make the coach's substitutions for one team at a dead ball. Human teams
 * run this too unless auto-subs are off; requested manual swaps go first.
 * `keep` lists players who may not come out (a fouled shooter must shoot).
 */
export function coachSubstitutions(match, team, keep = []) {
  const human = team.index === match.humanTeam;
  const queue = match.subQueue.filter((s) => s.team === team);
  for (const s of queue) if (!keep.includes(s.out)) swap(match, team, s.out, s.in);
  match.subQueue = match.subQueue.filter((s) => s.team !== team);
  if (human && !match.autoSubs) {
    // Even with manual subs, a player who fouled out has to come out.
    for (const p of team.players.slice()) if (fouledOut(p) && !keep.includes(p)) forceSub(match, team, p);
    return;
  }
  if (team.bench.length === 0) return;

  const crunch = isCrunchTime(match, 150);
  const troubleAt = foulTroubleLimit(match);
  for (const p of team.players.slice()) {
    if (keep.includes(p)) continue;
    if (fouledOut(p) || p.data.injury) {
      forceSub(match, team, p);
      continue;
    }
    const tired = p.stamina < (crunch ? 0.35 : 0.6);
    const inTrouble = p.stats.pf >= troubleAt && !crunch;
    if (!tired && !inTrouble) continue;
    const sub = replacementFor(team, p, { minEnergy: 0.8 });
    if (sub && (inTrouble || overall(sub.data) > overall(p.data) - 12 - (1 - p.stamina) * 20)) swap(match, team, p, sub);
  }

  // Get the starters back once they've caught their breath (and always for crunch time).
  for (const b of team.bench.slice()) {
    const inTrouble = b.stats.pf >= troubleAt && !crunch;
    if (b.slot >= 5 || !canPlay(b) || inTrouble) continue;
    if (b.stamina < (crunch ? 0.6 : 0.92)) continue;
    const out = team.players
      .filter((p) => p.slot >= 5 && !keep.includes(p))
      .sort((x, y) => positionPenalty(y.position, b.position) - positionPenalty(x.position, b.position) || x.stamina - y.stamina)[0];
    if (out) swap(match, team, out, b);
  }
}

function forceSub(match, team, p) {
  const sub = replacementFor(team, p, { minEnergy: 0 });
  if (sub) swap(match, team, p, sub);
}

/** Swap a player on the floor for one on the bench, keeping his spot on the court. */
export function swap(match, team, out, inn) {
  const i = team.players.indexOf(out);
  const j = team.bench.indexOf(inn);
  if (i < 0 || j < 0) return false;
  inn.place(out.x, out.y);
  inn.facing = out.facing;
  inn.onCourt = true;
  out.onCourt = false;
  out.action = null;
  out.humanControlled = false;
  team.players[i] = inn;
  team.bench[j] = out;
  match.players = [...match.teams[0].players, ...match.teams[1].players];
  if (match.controlled === out) match.controlled = null;
  match.events.emit('substitution', { team, out, in: inn });
  return true;
}

/**
 * Should the CPU coach call a timeout right now (ball dead, or his team has it)?
 * Real reasons: stop an opponent's run, or set up a late-game possession.
 */
export function wantsTimeout(match, team) {
  if (team.timeouts <= 0 || team.index === match.humanTeam) return false;
  const run = match.run;
  if (run.team !== team.index && run.points >= 8 && !run.timeoutCalled) return 'run';
  const margin = team.score - match.teams[1 - team.index].score;
  if (isCrunchTime(match, 24) && margin <= 0 && margin >= -3 && match.offense === team.index && team.timeouts > 0 && !match.lateTimeoutUsed[team.index]) return 'late';
  return false;
}
