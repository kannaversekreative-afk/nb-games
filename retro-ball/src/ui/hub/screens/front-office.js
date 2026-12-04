import { DEFENSE_LABELS, OFFENSE_LABELS } from '../../../league/coaches.js';
import { payroll } from '../../../league/finances.js';
import { seasonLabel, userTeam } from '../../../league/league.js';
import { coachCandidates, expenses, hireCoach, homeGameRevenue, revenue } from '../../../modes/gm.js';
import { bar, button, esc, money, panel, table } from '../format.js';

/** MyGM front office: finances, ticket prices, the coaching staff, past reviews. */
export const frontOffice = {
  label: 'Front Office',
  render(ctx) {
    const { league } = ctx;
    const gm = league.gm;
    const team = userTeam(league);
    const l = gm.ledger;
    const next = homeGameRevenue(league);
    const offseason = league.phase === 'offseason';
    const coaches = offseason ? coachCandidates(league) : [];
    const ledger = table(['', 'Season to date'], [
      ['Tickets', money(l.tickets)], ['Media rights', money(l.media)], ['Merchandise', money(l.merch)],
      ['<b>Revenue</b>', `<b>${money(revenue(l))}</b>`], ['Payroll', money(l.payroll)], ['Staff', money(l.staff)], ['Luxury tax', money(l.tax)],
      ['<b>Profit</b>', `<b class="${revenue(l) - expenses(l) >= 0 ? 'good' : 'bad'}">${money(revenue(l) - expenses(l))}</b>`],
    ]);
    const reviews = gm.seasons.map((r) => [seasonLabel(r.year), r.record, money(r.profit), r.goals.map((g) => `${g.met ? '✅' : '❌'} ${esc(g.label)}`).join('<br>'), `${r.change >= 0 ? '+' : ''}${r.change} → ${r.security}`]);
    return `
      <div class="cols">
        ${panel('Job security', `${bar(gm.security, 100)}<ul class="goals">${gm.goals.map((g) => `<li>🎯 ${esc(g.label)}</li>`).join('')}</ul><p class="muted">Meet the owner's goals and make money. Fall below 15 at season's end and you're out.</p>`)}
        ${panel('Finances', `${ledger}<p>Payroll ${money(payroll(league, team))}/season</p>`)}
      </div>
      ${panel('Ticket price', `<div class="toolbar"><label>Price $<input type="number" min="20" max="400" step="5" value="${gm.ticketPrice}" data-field="price"></label>
        <span>Next home game: ~${next.attendance.toLocaleString()} fans, ${money(next.tickets)} at the gate.</span></div><p class="muted">Higher prices earn more per seat but empty the arena — winning fills it.</p>`)}
      ${panel('Head coach', `<p><b>${esc(team.coach.name)}</b> · Rating ${team.coach.rating} · Development ${team.coach.development} · ${OFFENSE_LABELS[team.coach.offense]} / ${DEFENSE_LABELS[team.coach.defense]} · ${money(team.coach.salary)}</p>
        ${offseason ? table(['Candidate', 'Rating', 'Dev.', 'Style', 'Salary', ''], coaches.map((c, i) => [esc(c.name), c.rating, c.development, `${OFFENSE_LABELS[c.offense]} / ${DEFENSE_LABELS[c.defense]}`, money(c.salary), button('Hire', 'hire', { data: { i } })])) : '<p class="muted">You can change coaches in the offseason.</p>'}`)}
      ${reviews.length ? panel('Season reviews', table(['Season', 'Record', 'Profit', 'Goals', 'Security'], reviews)) : ''}`;
  },
  actions: {
    hire(ctx, el) {
      hireCoach(ctx.league, Number(el.dataset.i));
      return 'New head coach hired.';
    },
  },
  fields: {
    price(ctx, el) {
      ctx.league.gm.ticketPrice = Math.max(20, Math.min(400, Number(el.value) || 90));
    },
  },
};
