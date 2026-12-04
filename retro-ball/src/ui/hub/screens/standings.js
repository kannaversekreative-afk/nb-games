import { findTeam } from '../../../config/teams.js';
import { conferenceStandings } from '../../../league/season.js';
import { panel, table, teamLink } from '../format.js';

/** Conference standings with playoff (1–6) and play-in (7–10) lines. */
export const standingsScreen = {
  label: 'Standings',
  render(ctx) {
    const { league } = ctx;
    return `<div class="cols">${['East', 'West'].map((conf) => {
      const rows = conferenceStandings(league, conf, findTeam).map((r) => {
        const cls = r.id === league.user.teamId ? 'me' : '';
        const tag = r.seed <= 6 ? 'po' : r.seed <= 10 ? 'pi' : '';
        return [`<span class="seed ${tag} ${cls}">${r.seed}</span>`, teamLink(r.id, { full: true }), `${r.w}-${r.l}`, r.gb ? r.gb.toFixed(1) : '—', `${r.home[0]}-${r.home[1]}`, `${r.away[0]}-${r.away[1]}`, r.w + r.l ? ((r.diff / (r.w + r.l)) >= 0 ? '+' : '') + (r.diff / (r.w + r.l)).toFixed(1) : '—', r.streak > 0 ? `W${r.streak}` : r.streak < 0 ? `L${-r.streak}` : '—', `${r.last10.filter((x) => x === 'W').length}-${r.last10.filter((x) => x === 'L').length}`];
      });
      return panel(`${conf}ern Conference`, table(['', 'Team', 'W-L', 'GB', 'Home', 'Road', 'Diff', 'Strk', 'L10'], rows, { cls: 'standings' }));
    }).join('')}</div><p class="muted">Seeds 1–6 make the playoffs; 7–10 go to the play-in tournament.</p>`;
  },
};
