import { TEAMS } from '../../../config/teams.js';
import { DEFENSE_LABELS, OFFENSE_LABELS } from '../../../league/coaches.js';
import { CAP, luxuryTax, payroll } from '../../../league/finances.js';
import { capSpace } from '../../../league/free-agency.js';
import { gameRotation, teamById, teamName, teamRating } from '../../../league/league.js';
import { defaultRotation, TARGET_MINUTES } from '../../../players/rotation.js';
import { button, esc, money, one, ovrBadge, panel, per, playerLink, reb, table } from '../format.js';

/** Roster and rotation. On your own team you set the order the coach plays them in. */
export const roster = {
  label: 'Roster',
  render(ctx) {
    const { league } = ctx;
    const teamId = ctx.view.teamId ?? league.user.teamId;
    const team = teamById(league, teamId);
    const editable = teamId === league.user.teamId && league.mode !== 'career';
    const rotation = gameRotation(league, team);
    const order = rotation.concat(team.roster.map((id) => league.players[id]).filter((p) => !rotation.includes(p)));
    const rows = order.map((p, i) => {
      const s = league.seasonStats[p.id];
      const move = editable ? `${button('▲', 'up', { data: { id: p.id }, cls: 'tiny', disabled: i === 0 })}${button('▼', 'down', { data: { id: p.id }, cls: 'tiny', disabled: i === order.length - 1 })}` : '';
      return [
        `${move}<span class="slot">${i < 5 ? 'S' : i + 1}</span>`,
        playerLink(p) + (p.id === league.user.playerId ? ' <b class="you">YOU</b>' : ''),
        p.pos, p.age, ovrBadge(p), p.potential,
        s ? one(per(s, 'min')) : `<small>${TARGET_MINUTES[i] ?? 0}</small>`,
        one(per(s, 'pts')), s ? one(reb(s) / s.gp) : '—', one(per(s, 'ast')),
        p.contract ? `${money(p.contract.salary)}<small>×${p.contract.years}</small>` : '—',
        p.injury ? `<span class="hurt">${esc(p.injury.type)} · ${p.injury.games}g</span>` : '',
      ];
    });
    const pay = payroll(league, team);
    const select = `<select data-field="team">${TEAMS.map((t) => `<option value="${t.id}" ${t.id === teamId ? 'selected' : ''}>${t.city} ${t.name}</option>`).join('')}</select>`;
    const coach = team.coach;
    const styleControls = editable && league.mode === 'franchise'
      ? `<label>Offense <select data-field="offense">${Object.entries(OFFENSE_LABELS).map(([k, v]) => `<option value="${k}" ${coach.offense === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
         <label>Defense <select data-field="defense">${Object.entries(DEFENSE_LABELS).map(([k, v]) => `<option value="${k}" ${coach.defense === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`
      : `<span>${OFFENSE_LABELS[coach.offense]} · ${DEFENSE_LABELS[coach.defense]}</span>`;
    return `
      ${panel(`${esc(teamName(teamId))} · OVR ${teamRating(league, team)}`, `
        <div class="toolbar">${select}${editable ? button('Auto-sort rotation', 'autoSort') : ''}</div>
        ${table(['', 'Player', 'Pos', 'Age', 'OVR', 'POT', 'MIN', 'PTS', 'REB', 'AST', 'Contract', ''], rows, { cls: 'roster' })}
        <p class="muted">${editable ? 'Top five start. The coach gives minutes in this order and subs on fatigue and fouls.' : ''}</p>`)}
      <div class="cols">
        ${panel('Coach', `<p><b>${esc(coach.name)}</b> · Rating ${coach.rating} · Development ${coach.development}</p><div class="toolbar">${styleControls}</div>`)}
        ${panel('Cap sheet', `<p>Payroll <b>${money(pay)}</b> · Cap ${money(CAP.SALARY_CAP)} · Tax line ${money(CAP.LUXURY_TAX)}</p>
          <p>${capSpace(league, team) > 0 ? `Cap space ${money(capSpace(league, team))}` : `Over the cap by ${money(-capSpace(league, team))}`}${luxuryTax(pay) > 0 ? ` · <span class="bad">Tax bill ${money(luxuryTax(pay))}</span>` : ''}</p>
          <p>Roster ${team.roster.length}/15 · Picks: ${team.picks.map((pk) => `${pk.year} ${pk.round === 1 ? '1st' : '2nd'}${pk.original !== team.id ? ` (${pk.original.toUpperCase()})` : ''}`).join(', ') || 'none'}</p>`)}
      </div>`;
  },
  actions: {
    up: (ctx, el) => move(ctx, el.dataset.id, -1),
    down: (ctx, el) => move(ctx, el.dataset.id, 1),
    autoSort(ctx) {
      const team = teamById(ctx.league, ctx.league.user.teamId);
      team.rotation = defaultRotation(team.roster.map((id) => ctx.league.players[id])).map((p) => p.id);
      return 'Rotation sorted by position and overall.';
    },
  },
  fields: {
    team(ctx, el) {
      ctx.view.teamId = el.value;
    },
    offense(ctx, el) {
      teamById(ctx.league, ctx.league.user.teamId).coach.offense = el.value;
    },
    defense(ctx, el) {
      teamById(ctx.league, ctx.league.user.teamId).coach.defense = el.value;
    },
  },
};

function move(ctx, id, dir) {
  const team = teamById(ctx.league, ctx.league.user.teamId);
  const order = gameRotation(ctx.league, team).map((p) => p.id);
  for (const pid of team.roster) if (!order.includes(pid)) order.push(pid);
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return undefined;
  [order[i], order[j]] = [order[j], order[i]];
  team.rotation = order;
  return undefined;
}
