import { createRng } from '../core/rng.js';
import { overall } from '../players/ratings.js';
import { fillRosters } from './free-agency.js';
import { news } from './league.js';
import { beginOffseason } from './offseason.js';
import { startPlayoffs, updatePlayoffs } from './playoffs.js';
import { gamesOnDay, lastDay, simGame } from './season.js';
import { cpuTrades } from './trades.js';

/**
 * Moving the league forward one day: regular season → play-in/playoffs
 * → offseason. The user's game today can be held back to play it live.
 *
 * @returns {{ phaseChanged: boolean }}
 */
export function advanceDay(league, { skipUserGame = false } = {}) {
  const before = league.phase;
  if (league.phase !== 'regular' && league.phase !== 'playoffs') return { phaseChanged: false };
  const today = gamesOnDay(league);
  for (const g of today) {
    if (g.result) continue;
    if (skipUserGame && isUsers(league, g)) continue;
    simGame(league, g);
  }
  if (!today.every((g) => g.result)) return { phaseChanged: false }; // waiting on the user's live game

  const rng = createRng((league.seed * 53 + league.year * 7 + league.day) >>> 0);
  if (league.phase === 'regular') {
    cpuTrades(league, rng);
    if (league.day === league.tradeDeadlineDay) news(league, 'The trade deadline has passed.', 'trade');
    // Injured players get replaced if a roster runs too thin.
    fillRosters(league, rng);
    league.day++;
    if (league.day > lastDay(league)) startPlayoffs(league, { bestOf: league.settings.seasonLength >= 58 ? 7 : league.settings.seasonLength >= 29 ? 5 : 3 });
  } else {
    updatePlayoffs(league);
    league.day++;
    if (league.playoffs.champion) beginOffseason(league);
    else for (const g of league.schedule) if (g.series && !g.result) g.day = league.day;
  }
  return { phaseChanged: before !== league.phase };
}

export const isUsers = (league, g) => g.home === league.user.teamId || g.away === league.user.teamId;

/** Simulate forward until the user's next game (or the phase changes). */
export function simToNextUserGame(league) {
  for (let guard = 0; guard < 400; guard++) {
    const today = gamesOnDay(league).filter((g) => !g.result);
    if (today.some((g) => isUsers(league, g))) return;
    const { phaseChanged } = advanceDay(league);
    if (phaseChanged || league.phase === 'offseason') return;
  }
}

/** Simulate a number of days (user games included). */
export function simDays(league, days) {
  for (let i = 0; i < days; i++) {
    const { phaseChanged } = advanceDay(league);
    if (phaseChanged) return;
  }
}

/** League leaders for a stat, per game, with a games-played minimum. */
export function leaders(league, key, { count = 10, perGame = true, source = league.seasonStats } = {}) {
  const teamGames = Math.max(1, ...Object.values(league.teamStats).map((t) => t.w + t.l));
  const min = Math.max(1, Math.round(teamGames * 0.5));
  const value = (s) => (key === 'reb' ? s.oreb + s.dreb : s[key]);
  return Object.entries(source)
    .filter(([id, s]) => league.players[id] && s.gp >= min)
    .map(([id, s]) => ({ id, value: perGame ? value(s) / s.gp : value(s), ovr: overall(league.players[id]) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, count);
}
