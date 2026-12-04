import { clamp } from '../core/math.js';
import { overall } from '../players/ratings.js';
import { CAP, marketValue, payroll } from './finances.js';
import { news, teamById, teamName } from './league.js';
import { standings } from './season.js';

/**
 * Trades. Every asset has a value to a front office: a player's current
 * quality, his future (age and potential) and his contract (surplus value
 * over what he's paid), plus draft picks. A CPU team says yes when it gets
 * more value than it gives — and the deal is legal under the cap:
 *   a team over the cap after the trade may take back at most 125% (+$0.1M)
 *   of the salary it sends out; rosters stay between 12 and 15 during the
 *   season; no trades after the deadline.
 */

export function playerValue(league, p, forTeam = null) {
  const ovr = overall(p);
  let v = Math.max(0, (ovr - 50) / 10) ** 2.6;
  // Youth: a 21-year-old with a 90 ceiling is worth more than his OVR says.
  if (p.age <= 25) v += Math.max(0, p.potential - ovr) ** 1.6 * 0.12 * (26 - p.age) / 4;
  if (p.age >= 31) v *= Math.max(0.35, 1 - (p.age - 30) * 0.1);
  // Contract: cheap production is valuable, overpays are a burden.
  if (p.contract) v += clamp((marketValue(p) - p.contract.salary) * 0.08, -4, 4) * Math.min(p.contract.years, 3);
  // Rebuilding teams prefer youth; contenders want help now.
  if (forTeam && rebuilding(league, forTeam)) v *= p.age <= 24 ? 1.2 : p.age >= 29 ? 0.75 : 1;
  return Math.max(0, v);
}

export function pickValue(league, pick) {
  const ranking = projectedRank(league, pick.original); // 0 = worst team
  if (pick.round === 2) return 0.6;
  const yearsOut = pick.year - league.year - 1;
  const base = 22 - ranking * 0.55; // a top pick ≈ a good young starter
  return Math.max(4, base) * (yearsOut > 0 ? 0.85 : 1);
}

function projectedRank(league, teamId) {
  const table = standings(league).sort((a, b) => a.pct - b.pct || a.diff - b.diff);
  const i = table.findIndex((r) => r.id === teamId);
  return i < 0 ? 15 : i;
}

function rebuilding(league, teamId) {
  return projectedRank(league, teamId) < 10;
}

export function tradeAllowed(league) {
  if (league.phase === 'regular') return league.day <= league.tradeDeadlineDay;
  return league.phase === 'offseason';
}

/**
 * @param {object} offer { from, to, give: {players, picks}, get: {players, picks} }
 *   `from` gives `give` and receives `get`.
 * @returns {{ ok, reason, giveValue, getValue }}
 */
export function evaluateTrade(league, offer) {
  const { from, to, give, get } = offer;
  if (!tradeAllowed(league)) return { ok: false, reason: 'The trade deadline has passed.' };
  if (!give.players.length && !give.picks.length) return { ok: false, reason: 'Add something to offer.' };
  const legal = salaryCheck(league, from, give.players, get.players) ?? salaryCheck(league, to, get.players, give.players);
  if (legal) return { ok: false, reason: legal };
  const rosterFrom = teamById(league, from).roster.length - give.players.length + get.players.length;
  const rosterTo = teamById(league, to).roster.length - get.players.length + give.players.length;
  const minRoster = league.phase === 'regular' ? 12 : 8;
  if (rosterFrom > CAP.ROSTER_MAX || rosterTo > CAP.ROSTER_MAX) return { ok: false, reason: 'That would put a roster over 15 players.' };
  if (rosterFrom < minRoster || rosterTo < minRoster) return { ok: false, reason: `Rosters must keep at least ${minRoster} players.` };

  const value = (assets, team) =>
    assets.players.reduce((s, id) => s + playerValue(league, league.players[id], team), 0) + assets.picks.reduce((s, pk) => s + pickValue(league, pk), 0);
  const getValue = value(give, to); // what `to` receives
  const giveValue = value(get, to); // what `to` gives up
  // CPU teams want to win the trade, and 2-for-1 consolidation costs a premium.
  const premium = 1.06 + Math.max(0, give.players.length - get.players.length) * 0.04;
  const ok = getValue >= giveValue * premium && getValue > 0.5;
  return {
    ok,
    reason: ok ? `${teamName(to)} accept.` : `${teamName(to)} want more value back.`,
    giveValue: getValue,
    getValue: giveValue,
    fairness: giveValue > 0 ? getValue / (giveValue * premium) : 9,
  };
}

/** Returns an error message, or null if the salaries work for `teamId`. */
function salaryCheck(league, teamId, outIds, inIds) {
  const team = teamById(league, teamId);
  const out = outIds.reduce((s, id) => s + (league.players[id].contract?.salary ?? 0), 0);
  const inn = inIds.reduce((s, id) => s + (league.players[id].contract?.salary ?? 0), 0);
  const after = payroll(league, team) - out + inn;
  if (after <= CAP.SALARY_CAP) return null;
  if (inn <= out * CAP.TRADE_MATCH_RATIO + CAP.TRADE_MATCH_CUSHION) return null;
  return `${teamName(teamId)} would be over the cap and taking back too much salary (max 125% of what they send out).`;
}

export function executeTrade(league, offer) {
  const { from, to, give, get } = offer;
  const move = (ids, a, b) => {
    for (const id of ids) {
      const ta = teamById(league, a);
      const tb = teamById(league, b);
      ta.roster = ta.roster.filter((x) => x !== id);
      ta.rotation = ta.rotation.filter((x) => x !== id);
      tb.roster.push(id);
      league.players[id].teamId = b;
    }
  };
  const movePicks = (picks, a, b) => {
    for (const pk of picks) {
      const ta = teamById(league, a);
      const i = ta.picks.findIndex((x) => x.year === pk.year && x.round === pk.round && x.original === pk.original);
      if (i >= 0) teamById(league, b).picks.push(...ta.picks.splice(i, 1));
    }
  };
  move(give.players, from, to);
  move(get.players, to, from);
  movePicks(give.picks, from, to);
  movePicks(get.picks, to, from);
  const names = (ids) => ids.map((id) => `${league.players[id].first} ${league.players[id].last}`);
  const pickNames = (picks) => picks.map((p) => `${p.year} ${p.round === 1 ? '1st' : '2nd'} (${teamById(league, p.original) ? p.original.toUpperCase() : p.original})`);
  news(league, `TRADE: ${teamName(from)} send ${[...names(give.players), ...pickNames(give.picks)].join(', ') || 'nothing'} to the ${teamName(to)} for ${[...names(get.players), ...pickNames(get.picks)].join(', ') || 'nothing'}.`, 'trade');
}

/**
 * "What would it take?" Given what the user offers, find the best package
 * of the CPU team's players it would give back.
 */
export function suggestReturn(league, from, to, give) {
  const team = teamById(league, to);
  const candidates = team.roster.map((id) => league.players[id]).sort((a, b) => playerValue(league, b, to) - playerValue(league, a, to));
  let best = null;
  for (const p of candidates) {
    for (const extra of [null, ...candidates.filter((q) => q !== p).slice(-6)]) {
      const get = { players: extra ? [p.id, extra.id] : [p.id], picks: [] };
      const r = evaluateTrade(league, { from, to, give, get });
      if (r.ok && (!best || r.getValue > best.value)) best = { get, value: r.getValue };
    }
  }
  return best?.get ?? null;
}

/** Now and then two CPU teams make a deal (keeps the league alive). */
export function cpuTrades(league, rng) {
  if (!tradeAllowed(league) || !rng.chance(0.08)) return;
  const userTeamId = league.mode === 'career' ? null : league.user.teamId;
  const teams = league.teams.filter((t) => t.id !== userTeamId);
  const a = rng.pick(teams);
  const b = rng.pick(teams.filter((t) => t !== a));
  const pa = rng.pick(a.roster.filter((id) => id !== league.user.playerId));
  const pb = rng.pick(b.roster.filter((id) => id !== league.user.playerId));
  if (!pa || !pb) return;
  const offer = { from: a.id, to: b.id, give: { players: [pa], picks: [] }, get: { players: [pb], picks: [] } };
  const r = evaluateTrade(league, offer);
  // Both sides must like it a little (rebuilding vs contending views differ).
  const back = evaluateTrade(league, { from: b.id, to: a.id, give: offer.get, get: offer.give });
  if (r.fairness > 0.92 && back.fairness > 0.92 && (r.ok || back.ok)) executeTrade(league, offer);
}
