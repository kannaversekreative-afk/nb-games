import { findTeam } from '../../../config/teams.js';
import { ROUNDS } from '../../../league/playoffs.js';
import { seasonLabel } from '../../../league/league.js';
import { panel, teamChip } from '../format.js';

/** Bracket: play-in, then each round, series by series. */
export const playoffs = {
  label: 'Playoffs',
  render(ctx) {
    const { league } = ctx;
    const po = league.playoffs;
    if (!po) {
      const h = league.history[0];
      return panel('Playoffs', h ? `<p>Last champion (${seasonLabel(h.year)}): ${teamChip(h.champion, { full: true })}</p>` : '<p>The playoffs start after the regular season.</p>');
    }
    const card = (s) => {
      const w = (id) => s.wins[id] ?? 0;
      const row = (id, seed) => `<div class="series-team ${s.winner === id ? 'won' : s.winner ? 'lost' : ''} ${id === league.user.teamId ? 'me' : ''}">${seed ? `<small>${seed}</small>` : ''}${teamChip(id)}<b>${s.bestOf > 1 ? w(id) : ''}</b></div>`;
      return `<div class="series-card"><span>${s.label.replace(/^(East|West) /, '')}</span>${row(s.high, s.seedHigh)}${row(s.low, s.seedLow)}</div>`;
    };
    const section = (title, list) => (list.length ? `<div class="round"><h4>${title}</h4><div class="round-series">${list.map(card).join('')}</div></div>` : '');
    const confRounds = (conf) => [section('Play-In', po.series.filter((s) => s.conf === conf && s.round === -1)), ...[0, 1, 2].map((r) => section(ROUNDS[r], po.series.filter((s) => s.conf === conf && s.round === r)))].join('');
    const finals = po.series.find((s) => s.id === 'finals');
    return `${po.champion ? `<p class="champ">🏆 ${teamChip(po.champion, { full: true })} are champions!</p>` : ''}
      <div class="cols">${panel('East', confRounds('East'))}${panel('West', confRounds('West'))}</div>
      ${finals ? panel('Finals', card(finals)) : ''}<p class="muted">Best of ${po.bestOf} · higher seed hosts games 1, 2, 5, 7. ${findTeam(league.user.teamId).abbr} highlighted.</p>`;
  },
};
