import { SLIDERS } from '../config/sliders.js';
import { clamp, dirTo2 } from '../core/math.js';

/**
 * Dribble moves — the ball handler's toolbox.
 *
 *   crossover     ball snaps to the other hand, burst that way
 *   behind back   same change of direction without exposing the ball (at speed)
 *   spin          a full turn around the defender, at speed
 *   hesitation    sell the stop, then explode toward the rim
 *   stepback      hop back off the defender; a jumper right out of it counts as set
 *
 * Pick a move by pushing the stick where you want to go when you press
 * MOVE (or flick the right stick): sideways for a crossover (behind the
 * back or a spin when you're already flying), toward the rim for a hesi,
 * away from it for a stepback.
 *
 * Why it works: a defender reacts to where he SAW you a beat ago
 * (ai/defense.js), so a burst that changes direction faster than running
 * can puts you a step past him. If he was committed the wrong way when you
 * cut — moving fast enough, close enough, with less balance than your
 * handle — he goes down. Ankle breakers are earned, not rolled.
 *
 * Every move costs a little energy and adds move fatigue: spam them and
 * each one gets slower, exactly like running out of gas.
 */

export const MOVE_KIND = Object.freeze({
  CROSSOVER: 'crossover',
  BEHIND_BACK: 'behindBack',
  SPIN: 'spin',
  HESI: 'hesi',
  STEPBACK: 'stepback',
});

const SPEC = {
  crossover: 'CROSSOVER',
  behindBack: 'BEHIND_BACK',
  spin: 'SPIN',
  hesi: 'HESI',
  stepback: 'STEPBACK',
};

/** Which move does this stick direction call for? */
export function chooseMove(p, stick) {
  const rim = p.team.attacking.rim;
  const toRim = dirTo2(p, rim);
  const mag = Math.hypot(stick.x, stick.y);
  const speed = Math.hypot(p.vx, p.vy);
  if (mag < 0.3) return { kind: speed > 6 ? MOVE_KIND.HESI : MOVE_KIND.CROSSOVER, dir: lateral(toRim, -(p.dribbleSide ?? 1)) };
  const s = { x: stick.x / mag, y: stick.y / mag };
  const dot = s.x * toRim.x + s.y * toRim.y;
  if (dot < -0.55) return { kind: MOVE_KIND.STEPBACK, dir: { x: -toRim.x, y: -toRim.y } };
  if (dot > 0.75) return { kind: MOVE_KIND.HESI, dir: toRim };
  // Sideways: which side of the rim line is he heading?
  const cross = toRim.x * s.y - toRim.y * s.x;
  const side = cross >= 0 ? 1 : -1;
  const fast = speed > p.topSpeed * 0.72;
  const kind = fast ? (p.dribbleSide === side ? MOVE_KIND.SPIN : MOVE_KIND.BEHIND_BACK) : MOVE_KIND.CROSSOVER;
  // The burst goes where the stick points, leaning a little toward the rim.
  const dir = normalize({ x: s.x + toRim.x * 0.35, y: s.y + toRim.y * 0.35 });
  return { kind, dir, side };
}

function lateral(toRim, side) {
  return normalize({ x: -toRim.y * side + toRim.x * 0.3, y: toRim.x * side + toRim.y * 0.3 });
}

function normalize(v) {
  const l = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / l, y: v.y / l };
}

/** Can he go into a move right now? */
export function canMove(match, p) {
  if (match.ball.holder !== p || p.isAirborne || match.state !== 'live') return false;
  if (p.action && p.action.type !== 'move') return false;
  if (p.action?.type === 'move' && p.action.t < p.action.duration * 0.7) return false;
  return true;
}

export function startMove(match, p, stick) {
  if (!canMove(match, p)) return false;
  const choice = chooseMove(p, stick);
  const spec = SLIDERS.moves[SPEC[choice.kind]];
  const M = SLIDERS.moves;
  const handle = p.ratings.handle;
  const tired = p.moveFatigue;
  const duration = spec.duration * (1.15 - handle / 500) * (1 + tired * 0.3);
  const burst = spec.burst * (0.78 + handle / 450) * (1 - tired * 0.35) * (0.85 + 0.15 * p.stamina);
  const toRim = dirTo2(p, p.team.attacking.rim);
  // Which hand the ball ends up in (side of the rim line).
  const cross = toRim.x * choice.dir.y - toRim.y * choice.dir.x;
  const toSide = choice.kind === MOVE_KIND.STEPBACK || choice.kind === MOVE_KIND.HESI ? (p.dribbleSide ?? 1) : cross >= 0 ? 1 : -1;
  p.action = {
    type: 'move',
    kind: choice.kind,
    t: 0,
    duration,
    burst,
    dir: choice.dir,
    fromSide: p.dribbleSide ?? 1,
    toSide,
    fired: false,
    locksMovement: true,
  };
  p.stamina = Math.max(0, p.stamina - M.STAMINA_COST);
  p.moveFatigue = Math.min(1.5, tired + M.FATIGUE_PER_MOVE);
  match.events.emit('dribbleMove', { player: p, kind: choice.kind });
  return true;
}

/** Per-step update of a move (called from actions.updateAction). */
export function updateMove(match, p, a, dt) {
  if (match.ball.holder !== p) {
    p.action = null;
    return;
  }
  const f = a.t / a.duration;
  // Load: a hesi sells the stop; everything else shortens the stride.
  const loadEnd = a.kind === MOVE_KIND.HESI ? 0.55 : 0.32;
  if (f < loadEnd) {
    const keep = a.kind === MOVE_KIND.HESI ? 0.82 : 0.9;
    const k = Math.pow(keep, dt * 60);
    p.vx *= k;
    p.vy *= k;
  } else if (!a.fired) {
    a.fired = true;
    // Burst: most of the old momentum goes, the new direction takes over.
    const carry = a.kind === MOVE_KIND.STEPBACK ? 0 : 0.35;
    p.vx = p.vx * carry + a.dir.x * a.burst;
    p.vy = p.vy * carry + a.dir.y * a.burst;
    p.dribbleSide = a.toSide;
    p.planted = true;
    checkAnkles(match, p, a);
  } else if (a.kind === MOVE_KIND.STEPBACK && f > 0.8) {
    // Land the stepback balanced, ready to rise.
    const k = Math.pow(0.7, dt * 60);
    p.vx *= k;
    p.vy *= k;
    p.stepbackAt = match.time;
  }
  if (a.t >= a.duration) {
    if (a.kind === MOVE_KIND.STEPBACK) p.stepbackAt = match.time;
    p.action = null;
  }
}

/**
 * The on-ball defender loses his footing when he was moving fast, close,
 * and the WRONG way at the moment of the burst, with less balance (lateral
 * quickness, perimeter D) than the handler has handle.
 */
function checkAnkles(match, p, a) {
  const M = SLIDERS.moves;
  const rim = p.team.attacking.rim;
  for (const d of match.teams[1 - p.team.index].players) {
    if (d.isAirborne || d.action) continue;
    const dist = Math.hypot(d.x - p.x, d.y - p.y);
    if (dist > M.ANKLE_RANGE) continue;
    const inFront = (d.x - p.x) * (rim.x - p.x) + (d.y - p.y) * (rim.y - p.y) > 0;
    if (!inFront) continue;
    const wrongWay = -(d.vx * a.dir.x + d.vy * a.dir.y);
    if (wrongWay < M.ANKLE_MIN_WRONG_WAY) continue;
    const commit = clamp((wrongWay - M.ANKLE_MIN_WRONG_WAY) / 8, 0, 1);
    const edge = clamp(1 + (p.ratings.handle - d.ratings.perimD) / 55, 0.2, 1.8);
    const closeness = clamp((M.ANKLE_RANGE - dist) / 2.5, 0.3, 1);
    const chance = Math.min(M.ANKLE_MAX, M.ANKLE_BASE * commit * edge * closeness);
    if (!match.rng.chance(chance)) continue;
    d.action = { type: 'stumble', t: 0, duration: M.STUMBLE_TIME, locksMovement: true };
    d.vx *= 0.5;
    d.vy *= 0.5;
    d.brain.reactTimer = -1;
    match.events.emit('anklebreak', { player: p, defender: d, kind: a.kind });
    return;
  }
}
