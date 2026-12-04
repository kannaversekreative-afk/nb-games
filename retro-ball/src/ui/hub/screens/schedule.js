import { findTeam } from '../../../config/teams.js';
import { panel, playerLink, table, teamChip } from '../format.js';

/** The user's games: results and what's coming. */
export const schedule = {
  label: 'Schedule',
  render(ctx) {
    const { league } = ctx;
    const me = league.user.teamId;
    const games = league.schedule.filter((g) => g.home === me || g.away === me);
    const rows = games.map((g, i) => {
      const home = g.home === me;
      const opp = home ? g.away : g.home;
      let result = '';
      let top = '';
      if (g.result) {
        const us = home ? g.result.home : g.result.away;
        const them = home ? g.result.away : g.result.home;
        result = `<b class="${us > them ? 'good' : 'bad'}">${us > them ? 'W' : 'L'}</b> ${us}-${them}${g.result.ot ? ` (${g.result.ot > 1 ? `${g.result.ot}OT` : 'OT'})` : ''}${g.result.live ? ' ★' : ''}`;
        const t = home ? g.result.topHome : g.result.topAway;
        if (t) top = `${playerLink(league.players[t.id])} ${t.pts} pts, ${t.reb} reb, ${t.ast} ast`;
      } else if (g.day === league.day) result = '<b>Today</b>';
      return [g.series ? '🏆' : i + 1, `${home ? 'vs' : '@'} ${teamChip(opp)} <small>${findTeam(opp).city}</small>`, result, top];
    });
    return panel('Schedule', `${table(['#', 'Opponent', 'Result', 'Top performer'], rows)}<p class="muted">★ played live (stats projected to 48 minutes).</p>`);
  },
};
