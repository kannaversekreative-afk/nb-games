import { marketValue } from '../../../league/finances.js';
import { askingYears, capSpace, interest } from '../../../league/free-agency.js';
import { userTeam } from '../../../league/league.js';
import { overall } from '../../../players/ratings.js';
import { button, money, ovrBadge, panel, playerLink, table } from '../format.js';

/** Free agents: who's out there, what they want, and room to sign them. */
export const freeAgents = {
  label: 'Free Agents',
  render(ctx) {
    const { league } = ctx;
    const team = userTeam(league);
    const list = league.freeAgents
      .map((id) => league.players[id])
      .filter((p) => p && !p.prospect && !p.retired)
      .sort((a, b) => overall(b) - overall(a))
      .slice(0, 60);
    const rows = list.map((p) => [playerLink(p), p.pos, p.age, ovrBadge(p), p.potential, money(marketValue(p)), `${askingYears(p)} yr`, `${Math.round(interest(league, p, team.id) * 100)}%`, button('Offer', 'player', { data: { id: p.id } })]);
    const space = capSpace(league, team);
    return panel('Free agents', `<p>${space > 0 ? `Cap space: <b>${money(space)}</b>.` : `Over the cap by ${money(-space)}: you can offer the mid-level exception (${money(12.8)}) once${team.usedMle ? ' — already used' : ''}, or minimum deals.`} Roster ${team.roster.length}/15.</p>
      ${table(['Player', 'Pos', 'Age', 'OVR', 'POT', 'Asking', 'Wants', 'Interest', ''], rows)}`);
  },
};
