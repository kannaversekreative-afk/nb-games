import { leaders } from '../../../league/calendar.js';
import { rosterOf, userTeam } from '../../../league/league.js';
import { trueShooting } from '../../../players/stats.js';
import { one, panel, pct, per, playerLink, reb, table, teamChip } from '../format.js';

/** League leaders and your team's stats. */
export const stats = {
  label: 'Stats',
  render(ctx) {
    const { league } = ctx;
    const cats = [['Points', 'pts'], ['Rebounds', 'reb'], ['Assists', 'ast'], ['Steals', 'stl'], ['Blocks', 'blk'], ['3PM', 'tpm']];
    const boards = cats.map(([label, key]) => {
      const rows = leaders(league, key, { count: 5 }).map((l, i) => {
        const p = league.players[l.id];
        return [i + 1, playerLink(p), teamChip(p.teamId), one(l.value)];
      });
      return panel(label, table(['', 'Player', 'Team', 'Per game'], rows, { cls: 'compact' }));
    });
    const team = userTeam(league);
    const mine = rosterOf(league, team)
      .map((p) => ({ p, s: league.seasonStats[p.id] }))
      .filter((r) => r.s?.gp)
      .sort((a, b) => b.s.pts / b.s.gp - a.s.pts / a.s.gp)
      .map(({ p, s }) => [playerLink(p), s.gp, one(per(s, 'min')), one(per(s, 'pts')), one(reb(s) / s.gp), one(per(s, 'ast')), one(per(s, 'stl')), one(per(s, 'blk')), one(per(s, 'to')), pct(s.fga ? s.fgm / s.fga : NaN), pct(s.tpa ? s.tpm / s.tpa : NaN), pct(s.fta ? s.ftm / s.fta : NaN), pct(trueShooting(s)), (s.pm / s.gp >= 0 ? '+' : '') + one(s.pm / s.gp)]);
    return `<div class="leader-grid">${boards.join('')}</div>${panel('Your team', table(['Player', 'GP', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'TO', 'FG%', '3P%', 'FT%', 'TS%', '+/-'], mine))}`;
  },
};
