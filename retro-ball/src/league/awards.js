import { gameScore, perGame } from '../players/stats.js';
import { overall } from '../players/ratings.js';

/**
 * Season awards from the box scores (with the NBA's games-played rule
 * scaled to the season length): MVP, Defensive Player, Rookie, Sixth Man,
 * Most Improved and two All-League teams.
 */
export function computeAwards(league) {
  const games = league.settings.seasonLength;
  const minGames = Math.max(1, Math.round(games * 0.65));
  const winPct = (teamId) => {
    const t = league.teamStats[teamId];
    return t && t.w + t.l ? t.w / (t.w + t.l) : 0;
  };
  const rows = Object.entries(league.seasonStats)
    .map(([id, s]) => ({ id, s, p: league.players[id] }))
    .filter((r) => r.p && r.p.teamId && r.s.gp >= minGames);
  const gs = (r) => gameScore(r.s) / r.s.gp;
  const best = (list, score) => list.slice().sort((a, b) => score(b) - score(a));

  const mvpScore = (r) => gs(r) + winPct(r.p.teamId) * 12;
  const mvpList = best(rows, mvpScore);
  const dpoyScore = (r) => (r.s.stl * 2.2 + r.s.blk * 2 + r.s.dreb * 0.35) / r.s.gp + (r.p.ratings.perimD + r.p.ratings.interiorD) / 25 + winPct(r.p.teamId) * 4;
  // A draft held after season Y-1 is the 'Y draft'; its picks are rookies in season Y.
  const rookies = rows.filter((r) => r.p.draft?.year === league.year);
  const sixth = rows.filter((r) => r.s.gs / r.s.gp < 0.3);
  const improved = rows.filter((r) => r.p.ovrStart !== undefined).map((r) => ({ ...r, gain: overall(r.p) - r.p.ovrStart }));

  const pick = (list, score) => {
    const r = best(list, score)[0];
    return r ? { id: r.id, teamId: r.p.teamId, line: summary(r.s) } : null;
  };
  return {
    mvp: pick(rows, mvpScore),
    dpoy: pick(rows, dpoyScore),
    roy: pick(rookies, gs),
    sixthMan: pick(sixth, gs),
    mip: pick(improved, (r) => r.gain * 3 + gs(r) / 4),
    allLeague: [mvpList.slice(0, 5), mvpList.slice(5, 10)].map((team) => team.map((r) => ({ id: r.id, teamId: r.p.teamId, line: summary(r.s) }))),
  };
}

export function summary(s) {
  return {
    ppg: round1(perGame(s, 'pts')),
    rpg: round1((s.oreb + s.dreb) / Math.max(1, s.gp)),
    apg: round1(perGame(s, 'ast')),
    spg: round1(perGame(s, 'stl')),
    bpg: round1(perGame(s, 'blk')),
    gp: s.gp,
  };
}

const round1 = (v) => Math.round(v * 10) / 10;

/** Finals MVP: best player on the champion over the Finals games. */
export function finalsMvp(league) {
  const finals = league.playoffs?.series.find((s) => s.id === 'finals');
  if (!finals?.winner) return null;
  const totals = new Map();
  for (const gid of finals.games) {
    const g = league.schedule.find((x) => x.id === gid);
    for (const top of [g.result?.topHome, g.result?.topAway]) {
      if (!top) continue;
      const p = league.players[top.id];
      if (p?.teamId !== finals.winner) continue;
      totals.set(top.id, (totals.get(top.id) ?? 0) + top.pts + top.reb * 0.7 + top.ast);
    }
  }
  const [id] = [...totals.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  return id ? { id, teamId: finals.winner } : null;
}
