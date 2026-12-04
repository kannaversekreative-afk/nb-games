import { RATINGS, overall } from '../../../players/ratings.js';
import { careerPlayer, role, upgradeCost, upgradeRating } from '../../../modes/career.js';
import { seasonLabel } from '../../../league/league.js';
import { bar, button, esc, money, one, panel, per, reb, table, teamChip } from '../format.js';

/** Player Career: your ratings, XP upgrades, contract and game log. */
export const myPlayer = {
  label: 'My Player',
  render(ctx) {
    const { league } = ctx;
    const p = careerPlayer(league);
    const c = league.career;
    const r = role(league);
    const groups = [...new Set(RATINGS.map((x) => x.group))];
    const upgrades = groups.map((g) => `<div class="rating-group"><h4>${g}</h4>${RATINGS.filter((x) => x.group === g).map((x) => {
      const cost = upgradeCost(p.ratings[x.key]);
      return `<div class="rating-row"><span>${x.label}</span>${bar(p.ratings[x.key])}${button(`+1 · ${cost}`, 'up', { data: { key: x.key }, cls: 'tiny', disabled: c.xp < cost })}</div>`;
    }).join('')}</div>`).join('');
    const log = (league.gameLogs[p.id] ?? []).map((g) => [teamChip(g.opp), one(g.line.min), g.line.pts, g.line.oreb + g.line.dreb, g.line.ast, g.line.stl, g.line.blk, `${g.line.fgm}-${g.line.fga}`, `${g.line.tpm}-${g.line.tpa}`]);
    const s = league.seasonStats[p.id];
    const history = (p.history ?? []).slice().reverse().map((h) => [seasonLabel(h.year), teamChip(h.teamId), h.ovr, h.line.gp, one(per(h.line, 'pts')), one(reb(h.line) / Math.max(1, h.line.gp)), one(per(h.line, 'ast'))]);
    return `
      ${panel(`${esc(p.first)} ${esc(p.last)} · OVR ${overall(p)} / POT ${p.potential}`, `
        <p>${r.label} · ~${r.minutes} minutes · ${p.contract ? `${money(p.contract.salary)} × ${p.contract.years} yr` : ''} · <b>${c.xp} XP</b></p>
        <p class="muted">Earn XP by playing well (Game Score), winning and practicing. Upgrades can't take your overall past your potential; your potential grows with what you show.</p>
        ${s ? `<p class="stat-line">${s.gp} GP · ${one(per(s, 'pts'))} PTS · ${one(reb(s) / s.gp)} REB · ${one(per(s, 'ast'))} AST · ${one(per(s, 'min'))} MIN</p>` : ''}
        <div class="card-grid">${upgrades}</div>`)}
      <div class="cols">${panel('Last games', table(['Opp', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'FG', '3P'], log))}${panel('Career', table(['Season', 'Team', 'OVR', 'GP', 'PTS', 'REB', 'AST'], history))}</div>`;
  },
  actions: {
    up(ctx, el) {
      const r = upgradeRating(ctx.league, el.dataset.key);
      return r.ok ? undefined : r.reason;
    },
  },
};
