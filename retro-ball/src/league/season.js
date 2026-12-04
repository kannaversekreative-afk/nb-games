import { createRng } from '../core/rng.js';
import { addLine, emptyLine, gameScore } from '../players/stats.js';
import { simulateGame } from '../sim/game.js';
import { gameRotation, news, teamById, teamName } from './league.js';

/**
 * Playing the season: one day at a time. The user's own game can be played
 * live (the result comes back through applyResult) or simulated like the rest.
 */

export function gamesOnDay(league, day = league.day) {
  return league.schedule.filter((g) => g.day === day);
}

export const lastDay = (league) => league.schedule.reduce((m, g) => Math.max(m, g.day), 0);

export function userGameToday(league) {
  return gamesOnDay(league).find((g) => !g.result && (g.home === league.user.teamId || g.away === league.user.teamId)) ?? null;
}

export function nextUserGame(league) {
  return league.schedule.find((g) => !g.result && (g.home === league.user.teamId || g.away === league.user.teamId)) ?? null;
}

/** Simulate one game and record it. */
export function simGame(league, game) {
  const home = teamById(league, game.home);
  const away = teamById(league, game.away);
  const seed = (league.seed * 7919 + league.year * 1013 + Number(game.id.slice(1))) >>> 0;
  const result = simulateGame(gameRotation(league, home), gameRotation(league, away), {
    seed,
    homeCoach: home.coach,
    awayCoach: away.coach,
    neutral: game.neutral,
  });
  applyResult(league, game, {
    home: { score: result.home.score, players: result.home.players },
    away: { score: result.away.score, players: result.away.players },
    overtime: result.overtime,
  });
  return game.result;
}

/**
 * Record a finished game: score, standings data, player season stats,
 * game logs for the user's players, and injuries.
 */
export function applyResult(league, game, box, { live = false } = {}) {
  const rng = createRng((league.seed + league.year * 977 + Number(game.id.slice(1)) * 31) >>> 0);
  const top = (side) => {
    let best = null;
    for (const { id, line } of side.players) if (line.gp && (!best || gameScore(line) > gameScore(best.line))) best = { id, line };
    return best && { id: best.id, pts: best.line.pts, reb: best.line.oreb + best.line.dreb, ast: best.line.ast };
  };
  game.result = {
    home: box.home.score,
    away: box.away.score,
    ot: box.overtime ?? 0,
    live,
    topHome: top(box.home),
    topAway: top(box.away),
  };
  const playoff = Boolean(game.series);
  for (const [teamId, side] of [[game.home, box.home], [game.away, box.away]]) {
    const teamLine = (league.teamStats[teamId] ??= { ...emptyLine(), w: 0, l: 0 });
    for (const { id, line } of side.players) {
      if (!line.gp) continue;
      const bucket = playoff ? (league.playoffStats ??= {}) : league.seasonStats;
      addLine((bucket[id] ??= emptyLine()), line);
      if (!playoff) addLine(teamLine, line);
      if (teamId === league.user.teamId || id === league.user.playerId) {
        const log = (league.gameLogs[id] ??= []);
        log.unshift({ gameId: game.id, opp: teamId === game.home ? game.away : game.home, line });
        if (log.length > 15) log.length = 15;
      }
      if (line.pts >= 50) news(league, `${nameOf(league, id)} scores ${line.pts} for the ${teamName(teamId)}!`, 'milestone');
      rollInjury(league, rng, id, line);
    }
  }
  if (!playoff) {
    const homeWon = box.home.score > box.away.score;
    league.teamStats[game.home].w += homeWon ? 1 : 0;
    league.teamStats[game.home].l += homeWon ? 0 : 1;
    league.teamStats[game.away].w += homeWon ? 0 : 1;
    league.teamStats[game.away].l += homeWon ? 1 : 0;
  }
  healInjuries(league, [game.home, game.away]);
}

const nameOf = (league, id) => {
  const p = league.players[id];
  return p ? `${p.first} ${p.last}` : 'Unknown';
};

/**
 * Injury risk scales with minutes on the floor. Most are a few games; a
 * handful are long-term (NBA players miss roughly a tenth of games).
 */
function rollInjury(league, rng, id, line) {
  const p = league.players[id];
  if (!p || p.injury || line.min <= 0) return;
  const risk = 0.0042 * (line.min / 30) * (1.25 - p.ratings.stamina / 200);
  if (!rng.chance(risk)) return;
  const roll = rng.next();
  const games = roll < 0.7 ? 1 + Math.floor(rng.next() * 5) : roll < 0.95 ? 6 + Math.floor(rng.next() * 15) : 21 + Math.floor(rng.next() * 40);
  const types = games <= 5 ? ['Ankle sprain', 'Bruised knee', 'Back spasms', 'Sore hamstring'] : games <= 20 ? ['Sprained ankle', 'Strained hamstring', 'Knee soreness', 'Broken finger'] : ['Torn meniscus', 'Broken foot', 'Torn ligament'];
  p.injury = { type: rng.pick(types), games, fresh: true };
  if (games >= 10 || p.teamId === league.user.teamId) news(league, `${p.first} ${p.last} (${teamById(league, p.teamId)?.id ? teamName(p.teamId) : 'FA'}) out ${games} game${games > 1 ? 's' : ''} — ${p.injury.type}.`, 'injury');
}

/** Each team game an injured player misses counts down his injury. */
function healInjuries(league, teamIds) {
  for (const teamId of teamIds) {
    for (const id of teamById(league, teamId).roster) {
      const p = league.players[id];
      if (!p.injury) continue;
      if (p.injury.fresh) {
        delete p.injury.fresh; // got hurt tonight; the countdown starts next game
        continue;
      }
      p.injury.games--;
      if (p.injury.games <= 0) p.injury = null;
    }
  }
}

/**
 * Simulate the rest of today's games (everything except, optionally, the
 * user's game), then move to the next day.
 */
export function simDay(league, { skipUserGame = false } = {}) {
  for (const g of gamesOnDay(league)) {
    if (g.result) continue;
    if (skipUserGame && (g.home === league.user.teamId || g.away === league.user.teamId)) continue;
    simGame(league, g);
  }
  if (gamesOnDay(league).every((g) => g.result)) league.day++;
  return league.day > lastDay(league);
}

// ─── Standings ─────────────────────────────────────────────────────────────

export function standings(league) {
  const rows = new Map(league.teams.map((t) => [t.id, { id: t.id, w: 0, l: 0, home: [0, 0], away: [0, 0], pf: 0, pa: 0, streak: 0, last: [] }]));
  for (const g of league.schedule) {
    if (!g.result || g.series) continue; // regular season only
    const homeWon = g.result.home > g.result.away;
    const h = rows.get(g.home);
    const a = rows.get(g.away);
    h.pf += g.result.home; h.pa += g.result.away;
    a.pf += g.result.away; a.pa += g.result.home;
    record(h, homeWon, 'home');
    record(a, !homeWon, 'away');
  }
  const list = [...rows.values()].map((r) => ({ ...r, pct: r.w + r.l ? r.w / (r.w + r.l) : 0, diff: r.pf - r.pa, last10: r.last.slice(-10) }));
  return list;
}

function record(row, won, where) {
  if (won) row.w++;
  else row.l++;
  row[where][won ? 0 : 1]++;
  row.streak = won ? (row.streak > 0 ? row.streak + 1 : 1) : row.streak < 0 ? row.streak - 1 : -1;
  row.last.push(won ? 'W' : 'L');
}

/** One conference, seeded: win %, then point differential. */
export function conferenceStandings(league, conference, findIdentity) {
  const rows = standings(league).filter((r) => findIdentity(r.id).conference === conference);
  rows.sort((a, b) => b.pct - a.pct || b.diff - a.diff || a.id.localeCompare(b.id));
  const leader = rows[0];
  return rows.map((r, i) => ({ ...r, seed: i + 1, gb: leader ? (leader.w - r.w + (r.l - leader.l)) / 2 : 0 }));
}
