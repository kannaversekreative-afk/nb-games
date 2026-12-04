import { TEAMS } from '../../../config/teams.js';
import { teamById, teamName } from '../../../league/league.js';
import { evaluateTrade, executeTrade, playerValue, suggestReturn, tradeAllowed } from '../../../league/trades.js';
import { button, esc, money, ovrBadge, panel, playerLink, table } from '../format.js';

/**
 * Trade builder: pick a partner, tick players and picks on both sides,
 * ask what they'd want, propose. The CPU answers with real cap rules.
 */
const pickKey = (pk) => `${pk.year}-${pk.round}-${pk.original}`;

export const trade = {
  label: 'Trade',
  render(ctx) {
    const { league } = ctx;
    const me = league.user.teamId;
    const t = (ctx.view.trade ??= { partner: null, give: [], get: [], givePicks: [], getPicks: [] });
    t.partner ??= TEAMS.find((x) => x.id !== me).id;
    if (!tradeAllowed(league)) return panel('Trades', '<p>The trade deadline has passed. Trades reopen after the season.</p>');
    const side = (teamId, chosen, chosenPicks, act, pickAct) => {
      const team = teamById(league, teamId);
      const rows = team.roster.map((id) => {
        const p = league.players[id];
        const on = chosen.includes(id);
        return [`<input type="checkbox" ${on ? 'checked' : ''} data-act="${act}" data-id="${id}">`, playerLink(p), p.pos, p.age, ovrBadge(p), p.contract ? money(p.contract.salary) : '—', `<small>${playerValue(league, p, teamId).toFixed(1)}</small>`];
      });
      const picks = team.picks.map((pk) => `<label class="pick"><input type="checkbox" ${chosenPicks.includes(pickKey(pk)) ? 'checked' : ''} data-act="${pickAct}" data-id="${pickKey(pk)}"> ${pk.year} ${pk.round === 1 ? '1st' : '2nd'}${pk.original !== teamId ? ` (via ${pk.original.toUpperCase()})` : ''}</label>`).join('');
      return `${table(['', 'Player', 'Pos', 'Age', 'OVR', 'Salary', 'Value'], rows, { cls: 'compact' })}<div class="picks">${picks}</div>`;
    };
    const select = `<select data-field="partner">${TEAMS.filter((x) => x.id !== me).map((x) => `<option value="${x.id}" ${x.id === t.partner ? 'selected' : ''}>${x.city} ${x.name}</option>`).join('')}</select>`;
    const result = ctx.view.tradeResult ? `<p class="result ${ctx.view.tradeResult.ok ? 'good' : 'bad'}">${esc(ctx.view.tradeResult.reason)}</p>` : '';
    return `
      ${panel('Trade', `<div class="toolbar">Partner ${select}
        ${button('What would they want?', 'ask')} ${button('Propose trade', 'propose', { cls: 'primary' })} ${button('Clear', 'clear')}</div>${result}
        <p class="muted">Over the cap, you can take back at most 125% of the salary you send out. CPU teams want to win the deal; rebuilding teams value youth and picks.</p>`)}
      <div class="cols">
        ${panel(`You give — ${esc(teamName(me))}`, side(me, t.give, t.givePicks, 'toggleGive', 'toggleGivePick'))}
        ${panel(`You get — ${esc(teamName(t.partner))}`, side(t.partner, t.get, t.getPicks, 'toggleGet', 'toggleGetPick'))}
      </div>`;
  },
  actions: {
    toggleGive: (ctx, el) => toggle(ctx.view.trade.give, el.dataset.id, ctx),
    toggleGet: (ctx, el) => toggle(ctx.view.trade.get, el.dataset.id, ctx),
    toggleGivePick: (ctx, el) => toggle(ctx.view.trade.givePicks, el.dataset.id, ctx),
    toggleGetPick: (ctx, el) => toggle(ctx.view.trade.getPicks, el.dataset.id, ctx),
    clear(ctx) {
      ctx.view.trade = { partner: ctx.view.trade.partner, give: [], get: [], givePicks: [], getPicks: [] };
      ctx.view.tradeResult = null;
    },
    ask(ctx) {
      const offer = build(ctx);
      const get = suggestReturn(ctx.league, offer.from, offer.to, offer.give);
      if (!get) {
        ctx.view.tradeResult = { ok: false, reason: `${teamName(offer.to)} don't have a deal they'd make for that.` };
        return undefined;
      }
      ctx.view.trade.get = get.players;
      ctx.view.trade.getPicks = [];
      ctx.view.tradeResult = { ok: true, reason: 'They would do this. Propose it to make it official.' };
      return undefined;
    },
    propose(ctx) {
      const offer = build(ctx);
      const r = evaluateTrade(ctx.league, offer);
      ctx.view.tradeResult = r;
      if (r.ok) {
        executeTrade(ctx.league, offer);
        ctx.view.trade = { partner: offer.to, give: [], get: [], givePicks: [], getPicks: [] };
        ctx.save();
        return 'Trade complete!';
      }
      return undefined;
    },
  },
  fields: {
    partner(ctx, el) {
      ctx.view.trade = { partner: el.value, give: ctx.view.trade.give, get: [], givePicks: ctx.view.trade.givePicks, getPicks: [] };
      ctx.view.tradeResult = null;
    },
  },
};

function toggle(list, id, ctx) {
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
  else list.push(id);
  ctx.view.tradeResult = null;
}

function build(ctx) {
  const { league } = ctx;
  const t = ctx.view.trade;
  const picks = (teamId, keys) => teamById(league, teamId).picks.filter((pk) => keys.includes(pickKey(pk)));
  return {
    from: league.user.teamId,
    to: t.partner,
    give: { players: t.give.filter((id) => league.players[id]?.teamId === league.user.teamId), picks: picks(league.user.teamId, t.givePicks) },
    get: { players: t.get.filter((id) => league.players[id]?.teamId === t.partner), picks: picks(t.partner, t.getPicks) },
  };
}
