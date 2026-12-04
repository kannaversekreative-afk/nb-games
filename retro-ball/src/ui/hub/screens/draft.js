import { prospectValue } from '../../../league/draft.js';
import { userDraftPick } from '../../../league/offseason.js';
import { createRng } from '../../../core/rng.js';
import { scoutProspect, scoutedView, SCOUT_COST } from '../../../modes/gm.js';
import { button, esc, ovrBadge, panel, playerLink, table, teamChip } from '../format.js';
import { ARCHETYPES } from '../../../players/archetypes.js';

/**
 * The draft board. During the season it's a scouting list; on draft night
 * it's live — pick when you're on the clock. In MyGM ratings are a range
 * until your scouts have seen the player.
 */
export const draft = {
  label: 'Draft',
  render(ctx) {
    const { league } = ctx;
    const d = league.offseason?.step === 'draft' ? league.offseason.draft : null;
    const slot = d?.slots[d.index];
    const onClock = slot && slot.owner === league.user.teamId;
    const gm = league.mode === 'gm';
    const rng = createRng(league.seed + league.year);
    const board = league.draftClass
      .map((id) => league.players[id])
      .filter(Boolean)
      .map((p) => ({ p, v: prospectValue(rng, p, 2) }))
      .sort((a, b) => b.v - a.v)
      .map(({ p }, i) => {
        const view = gm ? scoutedView(league, p) : null;
        const ovr = view ? `${view.ovr[0]}–${view.ovr[1]}` : ovrBadge(p);
        const pot = view ? `${view.pot[0]}–${view.pot[1]}` : p.potential;
        const scout = gm ? button(`Scout (${p.prospect.scouted}/3)`, 'scout', { data: { id: p.id }, cls: 'tiny', disabled: p.prospect.scouted >= 3 || league.gm.scoutingPoints < SCOUT_COST }) : '';
        return [i + 1, playerLink(p), p.pos, p.age, esc(ARCHETYPES[p.archetype].label), ovr, pot, `${scout} ${onClock ? button('Draft', 'pick', { data: { id: p.id }, cls: 'primary tiny' }) : ''}`];
      });
    const made = d ? d.made.slice().reverse().slice(0, 12).map((m) => [`#${m.pick}`, teamChip(m.owner), playerLink(league.players[m.playerId])]) : [];
    const header = d
      ? onClock ? `<p class="good"><b>You're on the clock with pick #${slot.pick}.</b></p>` : `<p>Pick #${slot?.pick ?? '—'}: ${slot ? teamChip(slot.owner) : ''} on the clock. ${button('Continue', 'continue')}</p>`
      : `<p>The ${league.year + 1} draft class. ${gm ? `Scouting points: <b>${league.gm.scoutingPoints}</b> (${SCOUT_COST} per trip).` : ''}</p>`;
    return `${panel('Draft board', header + table(['Rank', 'Prospect', 'Pos', 'Age', 'Archetype', 'OVR', 'POT', ''], board))}${made.length ? panel('Picks so far', table(['Pick', 'Team', 'Player'], made)) : ''}`;
  },
  actions: {
    pick(ctx, el) {
      const p = ctx.league.players[el.dataset.id];
      userDraftPick(ctx.league, el.dataset.id);
      ctx.save();
      return `You drafted ${p.first} ${p.last}.`;
    },
    continue(ctx) {
      const d = ctx.league.offseason.draft;
      d.autoUser = false;
      return undefined;
    },
    scout(ctx, el) {
      return scoutProspect(ctx.league, el.dataset.id) ? 'Scouting report updated.' : 'Not enough scouting points.';
    },
  },
};
