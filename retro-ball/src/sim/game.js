import { SIM } from '../config/sim.js';
import { createRng } from '../core/rng.js';
import { restAll, substitute } from './bench.js';
import { runPossession } from './possession.js';
import { createSimPlayer, refreshEffective } from './sim-player.js';
import { teamStrategy } from './strategy.js';

/**
 * Simulate a full 48-minute game (plus overtime) possession by possession.
 *
 * @param {object[]} homeRotation  league player data, rotation order (starters first)
 * @param {object[]} awayRotation
 * @param {object}   o  seed, homeCoach, awayCoach, neutral (no home court), log(fn)
 * @returns {{ home, away, periods, possessions, overtime }} box scores keyed by player id
 */
export function simulateGame(homeRotation, awayRotation, { seed = Date.now(), homeCoach = null, awayCoach = null, neutral = false, log = null } = {}) {
  const rng = createRng(seed);
  const teams = [makeTeam(homeRotation, 0, homeCoach), makeTeam(awayRotation, 1, awayCoach)];
  const game = {
    rng,
    teams,
    period: 1,
    clock: SIM.QUARTER_SECONDS,
    poss: rng.chance(0.5) ? 0 : 1,
    start: 'periodStart',
    homeIndex: neutral ? -1 : 0,
    periodScores: [[], []],
    run: { team: -1, points: 0 },
    possessions: [0, 0],
    log: log ? (type, data) => log({ type, period: game.period, clock: game.clock, ...data }) : null,
  };
  const tipWinner = game.poss;

  for (;;) {
    startPeriod(game, tipWinner);
    let tvIndex = 0;
    while (!game.periodOver) {
      // Substitutions and timeouts happen at dead balls.
      if (game.deadBall || game.start === 'dead') {
        if (tvIndex < SIM.TV_TIMEOUTS.length && game.clock <= SIM.TV_TIMEOUTS[tvIndex]) {
          tvIndex++;
          timeout(game);
        }
        for (const team of teams) substitute(game, team);
      }
      teamTimeouts(game);
      game.possessions[game.poss]++;
      runPossession(game);
    }
    if (game.period >= 4 && teams[0].score !== teams[1].score) break;
    game.period++;
  }

  for (const team of teams) {
    for (const p of team.roster) {
      if (p.line.min > 0) p.line.gp = 1;
      p.line.min = Math.round(p.line.min * 10) / 10;
    }
  }
  const box = (team) => ({
    score: team.score,
    strategy: team.strategy,
    players: team.roster.map((p) => ({ id: p.id, line: p.line })),
    totals: totals(team),
  });
  return {
    home: box(teams[0]),
    away: box(teams[1]),
    periods: game.periodScores,
    possessions: (game.possessions[0] + game.possessions[1]) / 2,
    overtime: game.period - 4,
  };
}

function makeTeam(rotation, index, coach) {
  const team = { index, score: 0, fouls: 0, lateFouls: 0, timeouts: 7, roster: [] };
  team.roster = rotation.slice(0, 13).map((data, slot) => createSimPlayer(data, slot, team));
  team.strategy = teamStrategy(team.roster, coach);
  team.roster.slice(0, 5).forEach((p) => {
    p.onCourt = true;
    p.line.gs = 1;
  });
  return team;
}

function startPeriod(game, tipWinner) {
  game.periodOver = false;
  game.clock = game.period > 4 ? SIM.OVERTIME_SECONDS : SIM.QUARTER_SECONDS;
  game.start = 'periodStart';
  game.deadBall = true;
  game.nextShotClock = 24;
  for (const t of game.teams) {
    t.fouls = 0;
    t.lateFouls = 0;
  }
  // NBA: the tip loser gets the 2nd and 3rd quarters, the winner the 4th. OT is a jump ball.
  if (game.period === 2 || game.period === 3) game.poss = 1 - tipWinner;
  else if (game.period === 4) game.poss = tipWinner;
  else if (game.period > 4) game.poss = game.rng.chance(0.5) ? 0 : 1;
  if (game.period > 1) for (const t of game.teams) restAll(t, game.period === 3 ? 0.3 : 0.1);
  for (const t of game.teams) t.roster.forEach(refreshEffective);
}

function timeout(game) {
  for (const t of game.teams) restAll(t, 0.05);
}

/** Stop a run: 9 straight points and the other coach calls time. */
function teamTimeouts(game) {
  const run = game.run;
  if (run.points < 9) return;
  const team = game.teams[1 - run.team];
  if (team.timeouts <= 0) return;
  team.timeouts--;
  game.run = { team: run.team, points: 0 };
  timeout(game);
  substitute(game, team);
}

function totals(team) {
  const t = {};
  for (const p of team.roster) for (const [k, v] of Object.entries(p.line)) t[k] = (t[k] ?? 0) + v;
  return t;
}
