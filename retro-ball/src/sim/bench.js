import { SIM } from '../config/sim.js';
import { clamp } from '../core/math.js';
import { TARGET_MINUTES, positionPenalty } from '../players/rotation.js';
import { refreshEffective } from './sim-player.js';

/**
 * Minutes, energy and substitutions in a simulated game. The coach works
 * from a rotation (TARGET_MINUTES by slot) and adjusts to what happens:
 * tired legs, foul trouble, fouled-out players, crunch time (best five) and
 * garbage time (empty the bench).
 */
const FOUL_OUT = 6;

export function tickEnergy(team, seconds) {
  for (const p of team.roster) {
    if (p.onCourt) {
      p.energy = clamp(p.energy - SIM.ENERGY_DRAIN * (1.45 - p.base.stamina / 110) * seconds, 0, 1);
      p.line.min += seconds / 60;
    } else {
      p.energy = clamp(p.energy + SIM.ENERGY_RECOVER * seconds, 0, 1);
    }
    refreshEffective(p);
  }
}

export function restAll(team, amount) {
  for (const p of team.roster) {
    p.energy = clamp(p.energy + amount, 0, 1);
    refreshEffective(p);
  }
}

function targetMinutes(team, p) {
  return TARGET_MINUTES[p.slot] ?? 0;
}

/** Context for one substitution window. */
function context(game, team) {
  const total = 4 * SIM.QUARTER_SECONDS;
  const elapsed = Math.min(total, (game.period - 1) * SIM.QUARTER_SECONDS + (SIM.QUARTER_SECONDS - game.clock));
  const margin = Math.abs(game.teams[0].score - game.teams[1].score);
  const fourthLeft = game.period >= 4 ? game.clock : Infinity;
  return {
    progress: elapsed / total,
    crunch: fourthLeft < 300 && margin <= 10,
    garbage: (game.period >= 4 && game.clock < 420 && margin >= 22) || (game.period >= 4 && game.clock < 240 && margin >= 16),
    troubleLimit: game.period >= 4 ? FOUL_OUT : game.period + 1,
  };
}

const available = (p) => p.line.pf < FOUL_OUT;

/** Make substitutions for a team at a dead ball. */
export function substitute(game, team) {
  const ctx = context(game, team);
  const onCourt = () => team.roster.filter((p) => p.onCourt);
  const bench = () => team.roster.filter((p) => !p.onCourt && available(p));

  if (ctx.garbage) {
    // Rest the regulars, play the deep bench.
    for (const p of onCourt()) {
      if (p.slot < 7) {
        const sub = bestFor(bench().filter((b) => b.slot >= 7), p);
        if (sub) swap(p, sub);
      }
    }
    return;
  }

  for (const p of onCourt()) {
    const expected = targetMinutes(team, p) * ctx.progress;
    const over = p.line.min - expected;
    const trouble = p.line.pf >= ctx.troubleLimit && !ctx.crunch;
    const mustSit = !available(p);
    const tired = p.energy < (ctx.crunch ? 0.4 : 0.6);
    const overplayed = !ctx.crunch && over > 4 && p.energy < 0.85;
    if (!mustSit && !trouble && !tired && !overplayed) continue;
    const candidates = bench().filter((b) => b.energy > (mustSit ? 0 : 0.78) && !(b.line.pf >= ctx.troubleLimit && !ctx.crunch));
    const sub = bestFor(candidates, p, ctx);
    if (sub) swap(p, sub);
  }

  // Bring starters / rotation players back when they're rested and owed minutes.
  for (const b of bench()) {
    if (b.energy < (ctx.crunch ? 0.55 : 0.9)) continue;
    if (b.line.pf >= ctx.troubleLimit && !ctx.crunch) continue;
    const owed = targetMinutes(team, b) * ctx.progress - b.line.min;
    if (!ctx.crunch && owed < 1.5) continue;
    if (ctx.crunch && b.slot >= 5) continue;
    const out = onCourt()
      .filter((p) => p.slot > b.slot && (ctx.crunch || p.line.min - targetMinutes(team, p) * ctx.progress > -1))
      .sort((x, y) => positionPenalty(y.pos, b.pos) - positionPenalty(x.pos, b.pos) || y.slot - x.slot)[0];
    if (out && positionPenalty(out.pos, b.pos) > -10) swap(out, b);
  }
}

function bestFor(candidates, out, ctx = {}) {
  let best = null;
  let bestScore = -Infinity;
  for (const b of candidates) {
    const score = b.ovr + positionPenalty(b.pos, out.pos) * 1.5 + b.energy * 8 - (ctx.crunch ? 0 : b.slot * 0.6);
    if (score > bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

function swap(out, inn) {
  out.onCourt = false;
  inn.onCourt = true;
}

/** The five on the floor. */
export const lineup = (team) => team.roster.filter((p) => p.onCourt);
