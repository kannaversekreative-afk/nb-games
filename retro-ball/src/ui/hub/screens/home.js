import { findTeam } from '../../../config/teams.js';
import { leaders } from '../../../league/calendar.js';
import { marketValue, payroll } from '../../../league/finances.js';
import { rosterOf, seasonLabel, teamById, teamName, teamRating, userTeam } from '../../../league/league.js';
import { FREE_AGENCY_ROUNDS, letWalk, resignPlayer } from '../../../league/offseason.js';
import { conferenceStandings, gamesOnDay, nextUserGame } from '../../../league/season.js';
import { acceptOffer, careerPlayer, practice, role } from '../../../modes/career.js';
import { expenses, revenue } from '../../../modes/gm.js';
import { canPlayLive, nextOffseasonStep, simDay, simDays, simUntilUserGame } from '../../../modes/session.js';
import { bar, button, esc, money, one, ovrBadge, panel, per, playerLink, reb, table, teamChip, teamLink } from '../format.js';

/** Home: what's next, and the buttons that move the season. */
export const home = {
  label: 'Home',
  render(ctx) {
    const { league } = ctx;
    const parts = [];
    if (league.gm?.fired) parts.push(firedPanel(league));
    if (league.phase === 'offseason') parts.push(offseasonPanel(ctx));
    else parts.push(nextGamePanel(ctx));
    if (league.mode === 'career') parts.push(careerPanel(ctx));
    if (league.mode === 'gm') parts.push(ownerPanel(ctx));
    parts.push(`<div class="cols">${recentPanel(ctx)}${leadersPanel(ctx)}</div>`);
    parts.push(newsPanel(league));
    return parts.join('');
  },
  actions: {
    play(ctx) {
      const g = gamesOnDay(ctx.league).find((x) => !x.result && (x.home === ctx.league.user.teamId || x.away === ctx.league.user.teamId));
      if (g) ctx.playGame(g);
      return false;
    },
    simGame: (ctx) => report(ctx, gamesOnDay(ctx.league).some((g) => !g.result && isMine(ctx, g)) ? simDay(ctx.league) : simUntilUserGame(ctx.league)),
    simToGame: (ctx) => report(ctx, simUntilUserGame(ctx.league)),
    simWeek: (ctx) => report(ctx, simDays(ctx.league, 7)),
    simMonth: (ctx) => report(ctx, simDays(ctx.league, 30)),
    simPhase: (ctx) => report(ctx, simDays(ctx.league, 400)),
    nextStep(ctx) {
      nextOffseasonStep(ctx.league);
      ctx.save();
      return phaseMessage(ctx.league);
    },
    goDraft: (ctx) => ctx.go('draft'),
    goFa: (ctx) => ctx.go('freeAgents'),
    resign(ctx, el) {
      resignPlayer(ctx.league, el.dataset.id);
      return 'Re-signed.';
    },
    walk(ctx, el) {
      letWalk(ctx.league, el.dataset.id);
      return 'He hits free agency.';
    },
    accept(ctx, el) {
      const offer = ctx.league.career.offers[Number(el.dataset.i)];
      acceptOffer(ctx.league, offer);
      return `You sign with the ${teamName(offer.teamId)}.`;
    },
    practice(ctx) {
      const r = practice(ctx.league);
      return r.ok ? `Good practice: +${r.xp} XP.` : r.reason;
    },
    newJob(ctx, el) {
      const league = ctx.league;
      league.user.teamId = el.dataset.id;
      league.gm.fired = false;
      league.gm.security = 55;
      return `You're the new GM of the ${teamName(el.dataset.id)}.`;
    },
  },
};

const isMine = (ctx, g) => g.home === ctx.league.user.teamId || g.away === ctx.league.user.teamId;

function report(ctx, events) {
  ctx.save();
  const xp = events.filter((e) => e.type === 'xp').reduce((s, e) => s + e.xp, 0);
  const review = events.find((e) => e.type === 'review');
  if (review) return `Season review: ${review.review.change >= 0 ? '+' : ''}${review.review.change} job security.`;
  const last = lastResult(ctx);
  const parts = [];
  if (last) parts.push(last);
  if (xp) parts.push(`+${xp} XP`);
  return parts.join(' · ') || phaseMessage(ctx.league);
}

function lastResult(ctx) {
  const { league } = ctx;
  const g = league.schedule.filter((x) => x.result && isMine(ctx, x)).pop();
  if (!g) return '';
  const home = g.home === league.user.teamId;
  const us = home ? g.result.home : g.result.away;
  const them = home ? g.result.away : g.result.home;
  return `${us > them ? 'W' : 'L'} ${us}-${them} ${home ? 'vs' : '@'} ${findTeam(home ? g.away : g.home).abbr}`;
}

function phaseMessage(league) {
  if (league.phase === 'playoffs') return 'Playoffs!';
  if (league.phase === 'regular') return `Day ${league.day + 1}`;
  return { awards: 'Season over.', draft: 'Draft night.', resign: 'Re-signing period.', freeAgency: `Free agency day ${league.offseason.faRound + 1}.`, camp: 'Training camp.' }[league.offseason?.step] ?? '';
}

function nextGamePanel(ctx) {
  const { league } = ctx;
  const g = nextUserGame(league);
  const today = g && g.day === league.day;
  const liveOk = canPlayLive(league);
  const career = league.mode === 'career';
  const r = career ? role(league) : null;
  if (!g) {
    const msg = league.phase === 'playoffs' ? 'Your season is over. The playoffs go on.' : 'No games left.';
    return panel('Up next', `<p>${msg}</p><div class="btn-row">${button('Sim week', 'simWeek')} ${button('Sim to the end', 'simPhase', { cls: 'primary' })}</div>`);
  }
  const homeGame = g.home === league.user.teamId;
  const opp = homeGame ? g.away : g.home;
  const series = g.series ? league.playoffs.series.find((s) => s.id === g.series) : null;
  const rec = (id) => league.teamStats[id] ?? { w: 0, l: 0 };
  const seriesLine = series ? `<p class="series">${esc(series.label)} · ${findTeam(series.high).abbr} ${series.wins[series.high]}–${series.wins[series.low]} ${findTeam(series.low).abbr}</p>` : '';
  const benchNote = career && r.minutes < 6 ? '<p class="muted">You\'re deep on the bench — earn minutes by improving your ratings.</p>' : '';
  return panel(
    today ? 'Tonight' : 'Next game',
    `<div class="matchup">
      <div>${teamChip(league.user.teamId, { full: true })}<small>${rec(league.user.teamId).w}-${rec(league.user.teamId).l} · OVR ${teamRating(league, userTeam(league))}</small></div>
      <b>${homeGame ? 'vs' : '@'}</b>
      <div>${teamLink(opp, { full: true })}<small>${rec(opp).w}-${rec(opp).l} · OVR ${teamRating(league, teamById(league, opp))}</small></div>
    </div>${seriesLine}${benchNote}
    <div class="btn-row">
      ${today && liveOk ? button(career ? '▶ Play (you)' : '▶ Play game', 'play', { cls: 'primary big' }) : ''}
      ${today ? button(league.mode === 'gm' ? 'Sim game' : 'Sim game', 'simGame') : button('Sim to game day', 'simToGame', { cls: 'primary' })}
      ${button('Sim week', 'simWeek')} ${button('Sim month', 'simMonth')}
      ${button(league.phase === 'playoffs' ? 'Sim playoffs' : 'Sim to playoffs', 'simPhase')}
    </div>
    ${!liveOk ? '<p class="muted">As GM you run the front office — the coach and players play the games.</p>' : ''}`,
  );
}

function offseasonPanel(ctx) {
  const { league } = ctx;
  const o = league.offseason;
  const h = league.history[0];
  const award = (label, a) => (a ? `<li><b>${label}</b> ${playerLink(league.players[a.id])} ${teamChip(a.teamId)} <small>${a.line ? `${a.line.ppg} pts · ${a.line.rpg} reb · ${a.line.apg} ast` : ''}</small></li>` : '');
  switch (o.step) {
    case 'awards':
      return panel(`${seasonLabel(h.year)} is in the books`, `
        <p class="champ">🏆 ${h.champion ? teamChip(h.champion, { full: true }) : '—'} ${h.runnerUp ? `def. ${teamChip(h.runnerUp)}` : ''}</p>
        <ul class="awards-list">${award('MVP', h.awards.mvp)}${award('Finals MVP', h.awards.finalsMvp)}${award('Defensive POY', h.awards.dpoy)}${award('Rookie of the Year', h.awards.roy)}${award('Sixth Man', h.awards.sixthMan)}${award('Most Improved', h.awards.mip)}</ul>
        <div class="btn-row">${button('Go to the draft lottery →', 'nextStep', { cls: 'primary big' })}</div>`);
    case 'draft': {
      const d = o.draft;
      const slot = d.slots[d.index];
      const onClock = slot && slot.owner === league.user.teamId && league.mode !== 'career';
      return panel('Draft night', `<p>Pick ${Math.min(d.index + 1, d.slots.length)} of ${d.slots.length}.${onClock ? ` <b>You're on the clock (#${slot.pick}).</b>` : ''}</p>
        <div class="btn-row">${onClock ? button('Make your pick', 'goDraft', { cls: 'primary big' }) : ''}${button(onClock ? 'Auto-draft for me' : 'Continue', 'nextStep')}</div>`);
    }
    case 'resign':
      return resignPanel(ctx);
    case 'freeAgency':
      return panel(`Free agency — day ${o.faRound + 1} of ${FREE_AGENCY_ROUNDS}`, `<p>Teams are making offers. ${league.mode !== 'career' ? 'Make yours on the Free Agents tab before the best names are gone.' : ''}</p>
        <div class="btn-row">${league.mode !== 'career' ? button('Free agents', 'goFa', { cls: 'primary' }) : ''}${button('Next day →', 'nextStep')}</div>`);
    case 'camp': {
      const team = userTeam(league);
      return panel('Training camp', `<p>Players develop over the summer: young ones grow, veterans fade. Then the new season starts.</p>
        <p>Roster: ${team.roster.length} players · Payroll ${money(payroll(league, team))}</p>
        <div class="btn-row">${button(`Start the ${seasonLabel(league.year + 1)} season →`, 'nextStep', { cls: 'primary big' })}</div>`);
    }
    default:
      return '';
  }
}

function resignPanel(ctx) {
  const { league } = ctx;
  if (league.mode === 'career') {
    const offers = league.career.offers;
    if (!offers) return panel('Re-signing period', `<p>You're under contract. Nothing to do.</p>${button('Start free agency →', 'nextStep', { cls: 'primary' })}`);
    return panel('Your contract is up', `<p>Pick your next team:</p>${table(['Team', 'Per year', 'Years', ''], offers.map((o, i) => [teamChip(o.teamId, { full: true }), money(o.salary), o.years, button('Sign', 'accept', { data: { i } })]))}`);
  }
  const rows = league.offseason.expiring.map((id) => {
    const p = league.players[id];
    return [playerLink(p), p.pos, p.age, ovrBadge(p), p.potential, money(marketValue(p)), `${button('Re-sign', 'resign', { data: { id } })} ${button('Let go', 'walk', { data: { id }, cls: 'danger' })}`];
  });
  return panel('Re-signing period', `<p>These contracts are up. Re-sign at the asking price or let them hit free agency.</p>
    ${table(['Player', 'Pos', 'Age', 'OVR', 'POT', 'Asking', ''], rows)}
    <div class="btn-row">${button('Open free agency →', 'nextStep', { cls: 'primary big' })}</div>`);
}

function careerPanel(ctx) {
  const { league } = ctx;
  const p = careerPlayer(league);
  const r = role(league);
  const s = league.seasonStats[p.id];
  return panel('Your career', `<div class="career-strip">
      <div>${ovrBadge(p)} <b>${esc(p.first)} ${esc(p.last)}</b> · ${p.pos} · Age ${p.age} · POT ${p.potential}</div>
      <div>Role: <b>${r.label}</b> (~${r.minutes} min) · XP <b>${league.career.xp}</b> · Fame ${league.career.fame}</div>
      <div>${s ? `${one(per(s, 'pts'))} PPG · ${one(reb(s) / s.gp)} RPG · ${one(per(s, 'ast'))} APG in ${s.gp} games` : 'No games yet this season.'}</div>
    </div>
    <div class="btn-row">${button('Practice (+25 XP)', 'practice', { disabled: league.career.trainedDay === league.day })} ${button('Spend XP', 'tab', { data: { id: 'myPlayer' } })}</div>`);
}

function ownerPanel(ctx) {
  const { league } = ctx;
  const gm = league.gm;
  const l = gm.ledger;
  const profit = revenue(l) - expenses(l);
  return panel('The owner', `<div class="cols">
      <div><p>Job security</p>${bar(gm.security, 100)}<ul class="goals">${gm.goals.map((g) => `<li>🎯 ${esc(g.label)}</li>`).join('')}</ul></div>
      <div><p>This season so far</p><p>Revenue ${money(revenue(l))} · Expenses ${money(expenses(l))}</p><p>Profit <b class="${profit >= 0 ? 'good' : 'bad'}">${money(profit)}</b> · Avg attendance ${l.homeGames ? Math.round(l.attendance / l.homeGames).toLocaleString() : '—'}</p></div>
    </div>`);
}

/** Fired: the worst teams in the league call — they need a GM. */
function firedPanel(league) {
  const offers = league.teams
    .filter((t) => t.id !== league.user.teamId)
    .map((t) => ({ t, r: teamRating(league, t) }))
    .sort((a, b) => a.r - b.r)
    .slice(0, 3);
  return panel('You\'ve been fired', `<p>The owner has seen enough. Three teams want to talk:</p>
    ${table(['Team', 'Team OVR', ''], offers.map(({ t, r }) => [teamChip(t.id, { full: true }), r, button('Take the job', 'newJob', { data: { id: t.id } })]))}`);
}

function recentPanel(ctx) {
  const { league } = ctx;
  const games = league.schedule.filter((g) => g.result && isMine(ctx, g)).slice(-5).reverse();
  const rows = games.map((g) => {
    const home = g.home === league.user.teamId;
    const us = home ? g.result.home : g.result.away;
    const them = home ? g.result.away : g.result.home;
    const top = home ? g.result.topHome : g.result.topAway;
    const tp = top && league.players[top.id];
    return [`<b class="${us > them ? 'good' : 'bad'}">${us > them ? 'W' : 'L'}</b>`, `${home ? 'vs' : '@'} ${teamChip(home ? g.away : g.home)}`, `${us}-${them}${g.result.ot ? ' (OT)' : ''}${g.result.live ? ' ★' : ''}`, tp ? `${playerLink(tp)} ${top.pts}/${top.reb}/${top.ast}` : ''];
  });
  return panel('Recent games', table(['', 'Opp', 'Score', 'Top player'], rows));
}

function leadersPanel(ctx) {
  const { league } = ctx;
  const team = userTeam(league);
  const players = rosterOf(league, team).filter((p) => league.seasonStats[p.id]?.gp);
  const best = (key) => players.map((p) => ({ p, v: key === 'reb' ? reb(league.seasonStats[p.id]) / league.seasonStats[p.id].gp : per(league.seasonStats[p.id], key) })).sort((a, b) => b.v - a.v)[0];
  const rows = [['Points', 'pts'], ['Rebounds', 'reb'], ['Assists', 'ast']].map(([label, k]) => {
    const b = best(k);
    return [label, b ? playerLink(b.p) : '—', b ? one(b.v) : ''];
  });
  const conf = findTeam(team.id).conference;
  const seed = conferenceStandings(league, conf, findTeam).find((r) => r.id === team.id);
  const top = leaders(league, 'pts', { count: 1 })[0];
  return panel('Team leaders', `${table(['', 'Player', 'Per game'], rows)}<p class="muted">${seed ? `#${seed.seed} in the ${conf}` : ''}${top ? ` · League scoring leader: ${playerLink(league.players[top.id])} ${one(top.value)}` : ''}</p>`);
}

function newsPanel(league) {
  const items = league.news.slice(0, 8).map((n) => `<li class="news-${n.type}">${esc(n.text)}</li>`).join('');
  return panel('Around the league', `<ul class="news">${items}</ul>`);
}

