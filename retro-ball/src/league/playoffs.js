import { findTeam } from '../config/teams.js';
import { news, teamName } from './league.js';
import { conferenceStandings } from './season.js';

/**
 * Postseason, NBA format: seeds 1–6 in each conference go straight in;
 * 7–10 play the play-in (7v8 → 7th seed; loser vs winner of 9v10 → 8th seed);
 * then four best-of-seven rounds with 2-2-1-1-1 home court.
 *
 * Playoff games live on league.schedule like any other game (with a
 * `series` id), so the same play/sim machinery handles them.
 */
export const ROUNDS = Object.freeze(['First Round', 'Conference Semifinals', 'Conference Finals', 'Finals']);

export function startPlayoffs(league, { bestOf = 7 } = {}) {
  const seeds = {};
  for (const conf of ['East', 'West']) seeds[conf] = conferenceStandings(league, conf, findTeam).map((r) => r.id);
  league.playoffs = { bestOf, seeds, series: [], playIn: {}, round: -1, champion: null };
  league.phase = 'playoffs';
  // Play-in: single games.
  for (const conf of ['East', 'West']) {
    const s = seeds[conf];
    league.playoffs.playIn[conf] = { seven: null, eight: null };
    addSeries(league, { id: `${conf}-pi-78`, conf, round: -1, high: s[6], low: s[7], bestOf: 1, label: 'Play-In: 7 vs 8' });
    addSeries(league, { id: `${conf}-pi-910`, conf, round: -1, high: s[8], low: s[9], bestOf: 1, label: 'Play-In: 9 vs 10' });
  }
  news(league, 'The regular season is over. On to the play-in!', 'league');
  scheduleNextGames(league);
}

function addSeries(league, s) {
  league.playoffs.series.push({ ...s, wins: { [s.high]: 0, [s.low]: 0 }, games: [], winner: null, loser: null });
}

const activeSeries = (league) => league.playoffs.series.filter((s) => !s.winner);

/** Put the next game of every unfinished series on the schedule (one per series per day). */
export function scheduleNextGames(league) {
  const day = league.day;
  for (const s of activeSeries(league)) {
    if (s.games.some((id) => !gameById(league, id).result)) continue;
    const n = s.games.length; // games played so far
    const highHome = s.bestOf === 1 || [0, 1, 4, 6].includes(n);
    const game = {
      id: `g${league.schedule.length}`,
      day,
      home: highHome ? s.high : s.low,
      away: highHome ? s.low : s.high,
      series: s.id,
      result: null,
    };
    league.schedule.push(game);
    s.games.push(game.id);
  }
}

const gameById = (league, id) => league.schedule.find((g) => g.id === id);

/** After a day's games: update series, advance rounds, crown a champion. */
export function updatePlayoffs(league) {
  const po = league.playoffs;
  for (const s of activeSeries(league)) {
    const last = gameById(league, s.games[s.games.length - 1]);
    if (!last?.result || last.counted) continue;
    last.counted = true;
    const winner = last.result.home > last.result.away ? last.home : last.away;
    s.wins[winner]++;
    const need = Math.ceil(s.bestOf / 2);
    if (s.wins[winner] >= need) {
      s.winner = winner;
      s.loser = winner === s.high ? s.low : s.high;
      if (s.bestOf > 1) news(league, `${teamName(winner)} win the ${s.label} ${s.wins[winner]}-${s.wins[s.loser]}.`, 'playoffs');
    }
  }
  advance(league);
  if (!po.champion) scheduleNextGames(league);
}

function advance(league) {
  const po = league.playoffs;
  const get = (id) => po.series.find((s) => s.id === id);
  for (const conf of ['East', 'West']) {
    const pi = po.playIn[conf];
    const a = get(`${conf}-pi-78`);
    const b = get(`${conf}-pi-910`);
    if (a?.winner && !pi.seven) pi.seven = a.winner;
    if (a?.winner && b?.winner && !get(`${conf}-pi-8`)) {
      addSeries(league, { id: `${conf}-pi-8`, conf, round: -1, high: a.loser, low: b.winner, bestOf: 1, label: 'Play-In: for the 8th seed' });
    }
    const c = get(`${conf}-pi-8`);
    if (c?.winner && !pi.eight) pi.eight = c.winner;
    // First round once the field is set.
    if (pi.seven && pi.eight && !get(`${conf}-r0-0`)) {
      const s = po.seeds[conf];
      const field = [s[0], s[1], s[2], s[3], s[4], s[5], pi.seven, pi.eight];
      const pairs = [[0, 7], [3, 4], [2, 5], [1, 6]];
      pairs.forEach(([hi, lo], i) => addSeries(league, { id: `${conf}-r0-${i}`, conf, round: 0, high: field[hi], low: field[lo], seedHigh: hi + 1, seedLow: lo + 1, bestOf: po.bestOf, label: `${conf} First Round` }));
      po.round = Math.max(po.round, 0);
    }
    // Later conference rounds: winners of adjacent series meet.
    for (const round of [1, 2]) {
      const prev = po.series.filter((s) => s.conf === conf && s.round === round - 1);
      const count = 4 >> round;
      for (let i = 0; i < count; i++) {
        const id = `${conf}-r${round}-${i}`;
        const x = prev.find((s) => s.id === `${conf}-r${round - 1}-${i * 2}`);
        const y = prev.find((s) => s.id === `${conf}-r${round - 1}-${i * 2 + 1}`);
        if (x?.winner && y?.winner && !get(id)) {
          const [high, low] = seedOrder(league, conf, x.winner, y.winner);
          addSeries(league, { id, conf, round, high, low, bestOf: po.bestOf, label: `${conf} ${ROUNDS[round]}` });
          po.round = Math.max(po.round, round);
        }
      }
    }
  }
  const east = get('East-r2-0');
  const west = get('West-r2-0');
  if (east?.winner && west?.winner && !get('finals')) {
    const [high, low] = betterRecord(league, east.winner, west.winner);
    addSeries(league, { id: 'finals', conf: 'League', round: 3, high, low, bestOf: po.bestOf, label: 'Finals' });
    po.round = 3;
    news(league, `The Finals are set: ${teamName(high)} vs ${teamName(low)}.`, 'playoffs');
  }
  const finals = get('finals');
  if (finals?.winner && !po.champion) {
    po.champion = finals.winner;
    po.runnerUp = finals.loser;
    news(league, `🏆 The ${teamName(finals.winner)} are champions!`, 'champion');
  }
}

function seedOrder(league, conf, a, b) {
  const seeds = league.playoffs.seeds[conf];
  return seeds.indexOf(a) <= seeds.indexOf(b) ? [a, b] : [b, a];
}

function betterRecord(league, a, b) {
  const rec = (id) => league.teamStats[id] ?? { w: 0, l: 0 };
  const pa = rec(a).w / Math.max(1, rec(a).w + rec(a).l);
  const pb = rec(b).w / Math.max(1, rec(b).w + rec(b).l);
  return pa >= pb ? [a, b] : [b, a];
}

/** Has this team been eliminated (or not qualified)? */
export function isAlive(league, teamId) {
  if (!league.playoffs) return true;
  const mine = league.playoffs.series.filter((s) => s.high === teamId || s.low === teamId);
  if (!mine.length) return false;
  return mine.every((s) => s.winner !== null ? s.winner === teamId : true) || mine.some((s) => !s.winner);
}

export const playoffTeams = (league) => {
  const set = new Set();
  for (const s of league.playoffs?.series ?? []) if (s.round >= 0) {
    set.add(s.high);
    set.add(s.low);
  }
  return set;
};
