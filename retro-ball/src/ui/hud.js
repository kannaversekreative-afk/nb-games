import { inPenalty } from '../game/fouls.js';
import { heatTier } from '../game/heat.js';

const HEAT_LABELS = { frozen: 'Ice cold', cold: 'Cold', neutral: 'Steady', warm: 'Warming up', hot: 'Hot', takeover: 'Takeover' };

/**
 * In-game HUD (DOM, so text stays crisp at any scale): the broadcast
 * scorebug (score, period, game and shot clocks, timeouts, the bonus), the
 * play-by-play banner and 2K-style shot feedback.
 */
export function createHud(root) {
  const el = {
    root,
    homeAbbr: root.querySelector('[data-hud="home-abbr"]'),
    homeScore: root.querySelector('[data-hud="home-score"]'),
    awayAbbr: root.querySelector('[data-hud="away-abbr"]'),
    awayScore: root.querySelector('[data-hud="away-score"]'),
    period: root.querySelector('[data-hud="period"]'),
    clock: root.querySelector('[data-hud="clock"]'),
    shotClock: root.querySelector('[data-hud="shot-clock"]'),
    homeTo: root.querySelector('[data-hud="home-to"]'),
    awayTo: root.querySelector('[data-hud="away-to"]'),
    homeBonus: root.querySelector('[data-hud="home-bonus"]'),
    awayBonus: root.querySelector('[data-hud="away-bonus"]'),
    home: root.querySelector('[data-hud="home"]'),
    away: root.querySelector('[data-hud="away"]'),
    banner: root.querySelector('[data-hud="banner"]'),
    feedback: root.querySelector('[data-hud="shot-feedback"]'),
    fbTiming: root.querySelector('[data-hud="fb-timing"]'),
    fbCoverage: root.querySelector('[data-hud="fb-coverage"]'),
    heat: root.querySelector('[data-hud="heat"]'),
    heatLabel: root.querySelector('[data-hud="heat-label"]'),
    heatFill: root.querySelector('[data-hud="heat-fill"]'),
  };
  const last = {};

  function set(key, node, value) {
    if (last[key] === value) return;
    last[key] = value;
    node.textContent = value;
  }

  return {
    show(match) {
      root.hidden = false;
      const [home, away] = match.teams;
      el.home.style.setProperty('--team', home.colors.primary);
      el.away.style.setProperty('--team', away.colors.primary);
      Object.keys(last).forEach((k) => delete last[k]);
      el.away.hidden = match.mode === 'practice';
      el.shotClock.hidden = match.mode === 'practice';
    },
    hide() {
      root.hidden = true;
    },
    update(match) {
      const [home, away] = match.teams;
      set('ha', el.homeAbbr, home.abbr);
      set('hs', el.homeScore, String(home.score));
      set('aa', el.awayAbbr, away.abbr);
      set('as', el.awayScore, String(away.score));
      set('p', el.period, match.periodLabel);
      set('c', el.clock, match.mode === 'practice' ? '' : formatClock(match.clock));
      // Like a real arena: the shot clock goes dark once it can't expire before the game clock.
      const clockOff = match.shotClock > match.clock && Number.isFinite(match.clock);
      const sc = (match.shotClockOn || match.state === 'live') && !clockOff ? Math.ceil(match.shotClock) : '';
      set('sc', el.shotClock, String(sc));
      el.shotClock.classList.toggle('urgent', match.shotClock <= 5 && match.state === 'live');
      el.home.classList.toggle('has-ball', match.offense === 0 && match.mode !== 'practice');
      el.away.classList.toggle('has-ball', match.offense === 1);
      // Shot feedback (set by game/actions.js on your releases).
      const fb = match.shotFeedback && match.time < match.shotFeedback.until ? match.shotFeedback : null;
      // Timeouts left as pips, and the bonus once the OTHER team is in the penalty.
      set('hto', el.homeTo, '■'.repeat(Math.min(7, home.timeouts)));
      set('ato', el.awayTo, '■'.repeat(Math.min(7, away.timeouts)));
      el.homeBonus.classList.toggle('on', match.mode !== 'practice' && inPenalty(away));
      el.awayBonus.classList.toggle('on', match.mode !== 'practice' && inPenalty(home));
      set('fbt', el.fbTiming, fb?.timing ?? '');
      set('fbc', el.fbCoverage, fb?.coverage ?? '');
      el.feedback.classList.toggle('show', Boolean(fb));
      el.feedback.classList.toggle('green', Boolean(fb?.green));
      // Your player's heat.
      const me = match.controlled;
      el.heat.hidden = !me || match.mode === 'practice';
      if (me) {
        const tier = heatTier(me).id;
        if (el.heat.dataset.tier !== tier) el.heat.dataset.tier = tier;
        set('hl', el.heatLabel, `${me.lastName} · ${HEAT_LABELS[tier]}`);
        const w = `${Math.round(me.heat * 100)}%`;
        if (el.heatFill.style.width !== w) el.heatFill.style.width = w;
      }
      const message = match.message?.text ?? inboundHint(match);
      if (last.msg !== message) {
        last.msg = message;
        el.banner.textContent = message;
        el.banner.classList.toggle('show', Boolean(message));
      }
    },
  };
}

/** Tell the human what to do on a throw-in (it's a new rule for an arcade game). */
function inboundHint(match) {
  if (match.lockedPlayerId && !match.controlled && match.humanTeam >= 0 && match.state !== 'final') return 'On the bench — the coach will sub you in';
  const play = match.inboundPlay;
  if (match.state !== 'inbound' || !play || match.humanTeam < 0) return '';
  if (play.team.index === match.humanTeam) {
    if (play.phase === 'walk') return '';
    return match.controlled === play.inbounder || !match.lockedPlayerId ? 'Inbound it — pass within 5 seconds' : 'Get open';
  }
  return 'Get back on defense';
}

export function formatClock(seconds) {
  if (!Number.isFinite(seconds)) return '';
  if (seconds < 10) return seconds.toFixed(1);
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
