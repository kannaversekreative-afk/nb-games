import { seasonLabel } from '../../../league/league.js';
import { esc, panel, playerLink, table, teamChip } from '../format.js';

/** News feed and the league's history book. */
export const leagueScreen = {
  label: 'League',
  render(ctx) {
    const { league } = ctx;
    const news = league.news.slice(0, 40).map((n) => `<li class="news-${n.type}"><small>${seasonLabel(n.year)} · day ${n.day + 1}</small> ${esc(n.text)}</li>`).join('');
    const name = (a) => (a ? playerLink(league.players[a.id]) : '—');
    const history = league.history.map((h) => [seasonLabel(h.year), h.champion ? teamChip(h.champion) : '—', name(h.awards.mvp), name(h.awards.finalsMvp), name(h.awards.dpoy), name(h.awards.roy)]);
    return `${panel('History', table(['Season', 'Champion', 'MVP', 'Finals MVP', 'DPOY', 'ROY'], history))}${panel('News', `<ul class="news">${news}</ul>`)}`;
  },
};
