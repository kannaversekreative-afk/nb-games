import { findTeam } from '../../config/teams.js';
import { seasonLabel, userTeam } from '../../league/league.js';
import { saveLeague } from '../../league/storage.js';
import { esc } from './format.js';
import { playerCard, playerCardActions } from './player-card.js';
import { SCREENS, tabsFor } from './screens/index.js';

/**
 * The season-mode hub: a top bar, mode-specific tabs and one screen at a
 * time. Screens are plain render functions returning HTML plus an action
 * map; all clicks go through one delegated handler (`data-act`).
 */
export function createHub(root, { onPlayGame, onQuit, onClick }) {
  let ctx = null;

  function open(league, slot) {
    ctx = {
      league,
      slot,
      tab: 'home',
      view: {},
      modal: null,
      refresh: render,
      toast,
      save,
      openPlayer: (id) => {
        ctx.modal = { type: 'player', id };
        render();
      },
      go: (tab, view = {}) => {
        ctx.tab = tab;
        ctx.view = { ...ctx.view, ...view };
        ctx.modal = null;
        render();
        root.querySelector('.hub-body')?.scrollTo(0, 0);
      },
      playGame: (game) => {
        save();
        close();
        onPlayGame(league, game);
      },
    };
    root.hidden = false;
    render();
  }

  function close() {
    root.hidden = true;
    root.innerHTML = '';
  }

  function save() {
    const r = saveLeague(ctx.slot, ctx.league);
    if (!r.ok) toast(r.reason, 'warn');
    return r.ok;
  }

  let toastTimer = null;
  function toast(text, kind = 'info') {
    const el = root.querySelector('.hub-toast');
    if (!el) return;
    el.textContent = text;
    el.className = `hub-toast show ${kind}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  function render() {
    const { league } = ctx;
    const tabs = tabsFor(league);
    if (!tabs.includes(ctx.tab)) ctx.tab = 'home';
    const team = userTeam(league);
    const t = findTeam(team.id);
    const rec = league.teamStats[team.id] ?? { w: 0, l: 0 };
    const modeLabel = { franchise: 'Franchise', gm: 'MyGM', career: 'Player Career' }[league.mode];
    const screen = SCREENS[ctx.tab];
    root.style.setProperty('--team', t.colors.primary);
    root.style.setProperty('--team2', t.colors.trim);
    root.innerHTML = `
      <header class="hub-top">
        <div class="hub-team"><span class="badge" style="background:${t.colors.primary};color:${t.colors.secondary}">${esc(t.abbr)}</span>
          <div><b>${esc(t.city)} ${esc(t.name)}</b><small>${modeLabel} · ${seasonLabel(league.year)} · ${phaseLabel(league)} · ${rec.w}-${rec.l}</small></div></div>
        <div class="hub-actions"><button class="btn small" data-act="save">Save</button><button class="btn small" data-act="quit">Menu</button></div>
      </header>
      <nav class="hub-tabs">${tabs.map((id) => `<button class="${id === ctx.tab ? 'on' : ''}" data-act="tab" data-id="${id}">${SCREENS[id].label}</button>`).join('')}</nav>
      <main class="hub-body">${screen.render(ctx)}</main>
      ${ctx.modal ? `<div class="hub-modal" data-act="closeModal"><div class="hub-modal-box" data-stop>${playerCard(ctx, ctx.modal.id)}</div></div>` : ''}
      <div class="hub-toast" role="status" aria-live="polite"></div>`;
  }

  root.addEventListener('click', (e) => {
    if (!ctx) return;
    const target = e.target.closest('[data-act]');
    if (!target) return;
    // Clicks inside the modal box don't close it.
    if (target.dataset.act === 'closeModal' && e.target.closest('[data-stop]')) return;
    const act = target.dataset.act;
    onClick?.();
    const global = {
      tab: () => ctx.go(target.dataset.id),
      save: () => save() && toast(`Saved to slot ${ctx.slot}.`),
      quit: () => {
        save();
        close();
        onQuit();
      },
      player: () => ctx.openPlayer(target.dataset.id),
      team: () => ctx.go('roster', { teamId: target.dataset.id }),
      closeModal: () => {
        ctx.modal = null;
        render();
      },
    };
    const handler = global[act] ?? (ctx.modal ? playerCardActions[act] : null) ?? SCREENS[ctx.tab].actions?.[act];
    if (!handler) return;
    const result = handler(ctx, target, e);
    if (result !== false && !global[act]) {
      render();
      if (typeof result === 'string') toast(result);
    }
  });

  // Form fields (selects, number inputs) report through `data-field`.
  root.addEventListener('change', (e) => {
    if (!ctx) return;
    const el = e.target.closest('[data-field]');
    if (!el) return;
    const handler = SCREENS[ctx.tab].fields?.[el.dataset.field] ?? (ctx.modal ? playerCardActions[`field:${el.dataset.field}`] : null);
    if (!handler) return;
    handler(ctx, el);
    render();
  });

  return { open, close, get context() { return ctx; } };
}

function phaseLabel(league) {
  if (league.phase === 'regular') return `Day ${league.day + 1}`;
  if (league.phase === 'playoffs') return 'Playoffs';
  const step = league.offseason?.step;
  return { awards: 'Season Over', draft: 'Draft', resign: 'Re-signing', freeAgency: 'Free Agency', camp: 'Training Camp' }[step] ?? 'Offseason';
}
