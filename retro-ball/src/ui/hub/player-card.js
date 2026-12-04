import { ARCHETYPES } from '../../players/archetypes.js';
import { badgeList } from '../../players/badges.js';
import { RATINGS, TENDENCIES } from '../../players/ratings.js';
import { marketValue } from '../../league/finances.js';
import { askingYears, offerContract, releasePlayer } from '../../league/free-agency.js';
import { seasonLabel } from '../../league/league.js';
import { morale, scoutedView } from '../../modes/gm.js';
import { bar, button, esc, height, money, one, ovrBadge, per, pct, reb, table, teamChip } from './format.js';

/** The player card: bio, ratings, tendencies, stats, career — and what you can do with him. */
export function playerCard(ctx, id) {
  const { league } = ctx;
  const p = league.players[id];
  if (!p) return '<p>Player not found.</p>';
  const s = league.seasonStats[id];
  const mine = p.teamId === league.user.teamId && league.mode !== 'career';
  const fa = !p.teamId && !p.prospect && league.mode !== 'career';
  const fog = league.mode === 'gm' && p.prospect ? scoutedView(league, p) : null;
  const ovrText = fog ? `${fog.ovr[0]}–${fog.ovr[1]}` : ovrBadge(p);
  const potText = fog ? `${fog.pot[0]}–${fog.pot[1]}` : p.potential;

  const groups = [...new Set(RATINGS.map((r) => r.group))];
  const ratings = groups
    .map((g) => `<div class="rating-group"><h4>${g}</h4>${RATINGS.filter((r) => r.group === g).map((r) => `<div class="rating-row"><span>${r.label}</span>${fog ? '<span class="muted">?</span>' : bar(p.ratings[r.key])}</div>`).join('')}</div>`)
    .join('');
  const badges = fog ? [] : badgeList(p.ratings);
  const badgeHtml = badges.length
    ? `<div class="badges">${badges.map((b) => `<span class="badge-chip tier-${b.tier}" title="${esc(b.describe)}">${esc(b.label)} <small>${b.tierLabel}</small></span>`).join('')}</div>`
    : '';
  const tendencies = TENDENCIES.map((t) => `<div class="tend"><span>${t.label}</span><i style="--v:${p.tendencies[t.key]}%"></i></div>`).join('');
  const history = (p.history ?? []).slice().reverse().map((h) => [seasonLabel(h.year), h.teamId ? teamChip(h.teamId) : 'FA', h.ovr, h.line.gp, one(per(h.line, 'pts')), one(reb(h.line) / Math.max(1, h.line.gp)), one(per(h.line, 'ast')), pct(h.line.fga ? h.line.fgm / h.line.fga : NaN)]);

  const actions = [];
  if (mine) {
    actions.push(button('Trade him', 'cardTrade', { data: { id } }), button(ctx.view.confirmRelease === id ? 'Confirm release' : 'Release', 'cardRelease', { data: { id }, cls: 'danger' }));
  } else if (fa) {
    const ask = marketValue(p);
    const offer = ctx.view.offer?.id === id ? ctx.view.offer : { id, salary: ask, years: askingYears(p) };
    actions.push(`<label>Salary $M <input type="number" step="0.1" min="1.2" max="49.2" value="${offer.salary}" data-field="offerSalary"></label>`,
      `<label>Years <select data-field="offerYears">${[1, 2, 3, 4, 5].map((y) => `<option ${y === offer.years ? 'selected' : ''}>${y}</option>`).join('')}</select></label>`,
      button('Offer contract', 'cardOffer', { data: { id }, cls: 'primary' }));
  } else if (p.teamId && p.teamId !== league.user.teamId && league.mode !== 'career') {
    actions.push(button('Trade for him', 'cardTradeFor', { data: { id, team: p.teamId } }));
  }

  return `
    <button class="modal-close" data-act="closeModal" aria-label="Close">✕</button>
    <div class="card-head">
      <div class="card-num">#${p.number}</div>
      <div><h2>${esc(p.first)} ${esc(p.last)}</h2>
        <p>${p.pos} · ${height(p.height)} · ${p.weight} lb · Age ${p.age} · ${ARCHETYPES[p.archetype]?.label ?? ''}</p>
        <p>${p.teamId ? teamChip(p.teamId, { full: true }) : p.prospect ? `${p.prospect.year} Draft prospect` : 'Free agent'}
          ${p.contract ? ` · ${money(p.contract.salary)} × ${p.contract.years} yr` : ''}
          ${p.injury ? ` · <span class="hurt">${esc(p.injury.type)} (${p.injury.games} g)</span>` : ''}
          ${p.teamId && league.mode === 'gm' ? ` · Morale ${morale(league, p)}` : ''}</p>
        ${p.awards?.length ? `<p class="awards">${p.awards.map((a) => `🏅 ${a.award} ${seasonLabel(a.year)}`).join(' · ')}</p>` : ''}
        ${p.rings?.length ? `<p class="awards">🏆 × ${p.rings.length}</p>` : ''}
      </div>
      <div class="card-ovr"><small>OVR</small>${ovrText}<small>POT</small><b>${potText}</b></div>
    </div>
    ${fa ? `<p class="muted">Asking about ${money(marketValue(p))} a year for ${askingYears(p)} years.</p>` : ''}
    ${actions.length ? `<div class="card-actions">${actions.join('')}</div>` : ''}
    ${badgeHtml}
    ${s ? `<p class="stat-line">This season: ${s.gp} GP · ${one(per(s, 'min'))} MIN · ${one(per(s, 'pts'))} PTS · ${one(reb(s) / s.gp)} REB · ${one(per(s, 'ast'))} AST · ${one(per(s, 'stl'))} STL · ${one(per(s, 'blk'))} BLK · ${pct(s.fga ? s.fgm / s.fga : NaN)} FG% · ${pct(s.tpa ? s.tpm / s.tpa : NaN)} 3P% · ${pct(s.fta ? s.ftm / s.fta : NaN)} FT%</p>` : ''}
    <div class="card-grid">${ratings}<div class="rating-group"><h4>tendencies</h4>${tendencies}</div></div>
    ${history.length ? `<h4>Career</h4>${table(['Season', 'Team', 'OVR', 'GP', 'PTS', 'REB', 'AST', 'FG%'], history)}` : ''}`;
}

export const playerCardActions = {
  cardRelease(ctx, el) {
    const id = el.dataset.id;
    if (ctx.view.confirmRelease !== id) {
      ctx.view.confirmRelease = id;
      return undefined;
    }
    const p = ctx.league.players[id];
    releasePlayer(ctx.league, id);
    ctx.view.confirmRelease = null;
    ctx.modal = null;
    return `Released ${p.first} ${p.last}.`;
  },
  cardTrade(ctx, el) {
    ctx.view.trade = { ...(ctx.view.trade ?? {}), give: [el.dataset.id], get: [], givePicks: [], getPicks: [] };
    ctx.go('trade');
    return false;
  },
  cardTradeFor(ctx, el) {
    ctx.view.trade = { partner: el.dataset.team, give: [], get: [el.dataset.id], givePicks: [], getPicks: [] };
    ctx.go('trade');
    return false;
  },
  cardOffer(ctx, el) {
    const id = el.dataset.id;
    const p = ctx.league.players[id];
    const offer = ctx.view.offer?.id === id ? ctx.view.offer : { id, salary: marketValue(p), years: askingYears(p) };
    const r = offerContract(ctx.league, id, ctx.league.user.teamId, Number(offer.salary), Number(offer.years));
    if (r.ok) ctx.modal = null;
    return r.ok ? `${p.first} ${p.last} signs (${r.mechanism}).` : r.reason;
  },
  'field:offerSalary'(ctx, el) {
    ctx.view.offer = { ...(ctx.view.offer?.id === ctx.modal.id ? ctx.view.offer : { id: ctx.modal.id, years: askingYears(ctx.league.players[ctx.modal.id]) }), salary: Number(el.value) };
  },
  'field:offerYears'(ctx, el) {
    const p = ctx.league.players[ctx.modal.id];
    ctx.view.offer = { ...(ctx.view.offer?.id === ctx.modal.id ? ctx.view.offer : { id: ctx.modal.id, salary: marketValue(p) }), years: Number(el.value) };
  },
};
