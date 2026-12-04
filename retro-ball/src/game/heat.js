import { SLIDERS } from '../config/sliders.js';
import { clamp } from '../core/math.js';

/**
 * Heat — how hot (or cold) a player is running.
 *
 * Makes warm a player up (threes and dunks a bit more), misses cool him
 * down, a block or a steal fires up a defender, and the clock drifts
 * everyone back toward neutral. Reaching the top tier is TAKEOVER: for a
 * while his green window opens up and his misses tighten. Fall to the
 * bottom and the rim shrinks a little.
 *
 * The same rules apply to the CPU, so its stars can catch fire too.
 * Effects are read by game/shooting.js (green window) and match.js (spread).
 */
const H = SLIDERS.heat;

export function heatTier(p) {
  let tier = H.TIERS[0];
  for (const t of H.TIERS) if (p.heat >= t.from) tier = t;
  return tier;
}

function bump(match, p, amount) {
  if (!p) return;
  const before = heatTier(p).id;
  p.heat = clamp(p.heat + amount, 0, 1);
  if (p.heat >= H.TIERS[H.TIERS.length - 1].from && before !== 'takeover') p.takeoverUntil = match.time + H.TAKEOVER_TIME;
  const after = heatTier(p).id;
  if (after !== before) match.events.emit('heat', { player: p, tier: after, rising: amount > 0 });
}

/** Wire heat to the match's events. Returns an unsubscribe function. */
export function attachHeat(match) {
  const offs = [
    match.events.on('score', (e) => {
      if (e.freeThrow || !e.player) return;
      const dunk = e.shot?.type === 'dunk';
      bump(match, e.player, e.points === 3 ? H.MAKE_THREE : dunk ? H.MAKE_DUNK : H.MAKE);
    }),
    match.events.on('miss', (e) => {
      if (!e.shot || e.shot.type === 'freeThrow') return;
      bump(match, e.shot.shooter, H.MISS);
    }),
    match.events.on('block', (e) => bump(match, e.player, H.BLOCK_FOR)),
    match.events.on('steal', (e) => bump(match, e.player, H.STEAL_FOR)),
  ];
  return () => offs.forEach((off) => off());
}

/** Drift toward neutral (Takeover holds until its time runs out). Call every tick. */
export function updateHeat(match, dt) {
  for (const p of match.players) {
    if (p.takeoverUntil && match.time < p.takeoverUntil) continue;
    const d = H.NEUTRAL - p.heat;
    if (Math.abs(d) < 1e-4) continue;
    const before = heatTier(p).id;
    p.heat += Math.sign(d) * Math.min(Math.abs(d), H.DRIFT * dt);
    const after = heatTier(p).id;
    if (after !== before) match.events.emit('heat', { player: p, tier: after, rising: d > 0 });
  }
}
