import { SLIDERS } from '../config/sliders.js';
import { clamp, dirTo2, lerp } from '../core/math.js';
import { distanceToRim } from '../physics/hoop.js';
import { SHOT_TYPE } from '../physics/shot.js';
import { startJump, startSteal } from '../game/actions.js';
import { isCrunchTime } from '../game/clock.js';
import { face, moveTo, steerAround } from './movement.js';

/**
 * Man-to-man defense with help rotations.
 *
 * Shot contests are timed like a real defender: the CPU reacts to what it
 * SEES (a gather, a takeoff) after a reaction delay set by difficulty. That
 * is why a pump fake can genuinely get a defender in the air, and why a
 * well-timed contest gets a real hand on the ball.
 */
/**
 * @param {object} [opts]
 * @param {boolean} [opts.assist]  positioning only, for the human's defensive
 *   assist: no contests, steals or fouls — those stay the player's call.
 */
export function defend(match, p, dt, { assist = false } = {}) {
  const ball = match.ball;
  const opponents = match.teams[1 - p.team.index].players;
  if (opponents.length === 0) return;
  // Matchups follow the lineup order (PG on PG …) — a sub takes over his man.
  const man = opponents[p.team.players.indexOf(p)] ?? nearest(p, opponents);
  const rim = p.team.defending.rim;

  if (!assist) reactToShooter(match, p);
  if (p.isLocked) return;

  const handler = ball.holder && ball.holder.team !== p.team ? ball.holder : null;
  if (!assist && handler && shouldFoul(match, p, handler)) {
    // Down late: the closest man fouls to stop the clock.
    if (moveTo(p, handler, dt, { turbo: true, slowRadius: 0.5 }) < 3 && match.state === 'live') match.intentionalFoul(p, handler);
    return;
  }
  const seen = perceive(match, p, man, dt);
  let target;

  if (handler === man) {
    const gap = 3 + (1 - p.ratings.perimD / 100) * 1.6;
    const dir = dirTo2(seen, rim);
    target = { x: seen.x + dir.x * gap, y: seen.y + dir.y * gap };
    if (!assist) maybeSteal(match, p, man, dt);
  } else {
    const ballPos = handler ?? ball;
    const distBall = Math.hypot(seen.x - ballPos.x, seen.y - ballPos.y);
    const gap = clamp(3.5 + distBall * 0.2, 3.5, 11);
    const dir = dirTo2(seen, rim);
    target = {
      x: lerp(seen.x + dir.x * gap, ballPos.x, 0.15),
      y: lerp(seen.y + dir.y * gap, ballPos.y, 0.15),
    };
    // Help: the nearest big rotates to wall off the rim — a spot ahead of the
    // driver, so he can get there and get set instead of crashing into him.
    if (handler && distanceToRim(handler, p.team.defending) < 13 && isBestHelper(p, handler, match)) {
      const toRim = dirTo2(handler, rim);
      const lead = Math.min(5, Math.max(2.8, distanceToRim(handler, p.team.defending) * 0.45));
      target = { x: handler.x + toRim.x * lead, y: handler.y + toRim.y * lead };
    }
  }
  // Half-court defense: after a make or a dead ball, NBA defenses get back
  // and pick the ball up near half court instead of denying the inbound.
  if (!isPressing(match, p.team)) target = withinPickup(target, p.team.defending, handler === man || (!handler && man === ballSideMan(match, opponents)));
  if (handler) {
    target = keepOffBody(target, handler);
    // Recovering from behind (or just getting back): go around the ball, not through it.
    if (handler !== man || beatenBy(p, handler)) target = steerAround(p, [handler], target);
  }
  const far = Math.hypot(target.x - p.x, target.y - p.y);
  if (handler && handler === man && !beatenBy(p, handler)) {
    // In his stance in front of the ball: slide, don't sprint.
    moveTo(p, target, dt, { slowRadius: 2.2, speedScale: p.slideSpeed });
  } else moveTo(p, target, dt, { turbo: far > 7, slowRadius: 2.2 });
  face(p, man);
}


/** Full-court pressure only when it's needed: trailing late. */
export function isPressing(match, team) {
  if (match.mode === 'practice' || !isCrunchTime(match, 120)) return false;
  const margin = team.score - match.teams[1 - team.index].score;
  const D = SLIDERS.defense;
  return margin <= -D.PRESS_TRAILING_MIN && margin >= -D.PRESS_TRAILING_MAX;
}

function withinPickup(target, hoop, onBall) {
  const along = hoop.courtDir;
  const max = onBall ? SLIDERS.defense.PICKUP_DEPTH : SLIDERS.defense.HELP_DEPTH;
  const depth = (target.x - hoop.rim.x) * along;
  if (depth <= max) return target;
  return { x: hoop.rim.x + along * max, y: target.y };
}

/** Whoever has, or is about to get, the ball when it's dead or being inbounded. */
function ballSideMan(match, opponents) {
  const play = match.inboundPlay;
  if (play && opponents.includes(play.handler)) return play.handler;
  return nearest(match.ball, opponents);
}

/** Beaten: the ball handler is closer to the rim than his defender. */
export function beatenBy(p, handler) {
  return distanceToRim(p, p.team.defending) > distanceToRim(handler, p.team.defending);
}

/** Defenders guard the ball handler — they don't run through him. */
function keepOffBody(target, handler) {
  const dx = target.x - handler.x;
  const dy = target.y - handler.y;
  const d = Math.hypot(dx, dy);
  const min = 2.4;
  if (d >= min) return target;
  if (d < 1e-3) return { x: handler.x + min, y: handler.y };
  return { x: handler.x + (dx / d) * min, y: handler.y + (dy / d) * min };
}

/**
 * Defenders react to where they SAW their man a moment ago. Lag shrinks
 * with defense rating and difficulty — it's what lets a quick first step
 * or a crossover genuinely beat somebody.
 */
function perceive(match, p, man, dt) {
  const b = p.brain;
  if (b.seenOf !== man) {
    b.seenOf = man;
    b.seenX = man.x;
    b.seenY = man.y;
  }
  const lag = match.difficulty.reaction * 0.9 + (1 - p.ratings.perimD / 100) * 0.22;
  const k = Math.min(1, dt / Math.max(lag, 1e-3));
  b.seenX += (man.x - b.seenX) * k;
  b.seenY += (man.y - b.seenY) * k;
  return { x: b.seenX, y: b.seenY };
}

/**
 * Trailing late with the other team running the clock: foul (the classic
 * end-game strategy). Never for the human's team — that's his call.
 */
function shouldFoul(match, p, handler) {
  if (p.team.index === match.humanTeam || match.state !== 'live' || handler.action) return false;
  const margin = p.team.score - match.teams[1 - p.team.index].score;
  if (margin > -1 || margin < -9 || !isCrunchTime(match, 35)) return false;
  // A one- or two-point game with the shot clock off: play defense, a stop wins it.
  if (margin >= -2 && match.clock < match.shotClock) return false;
  const closest = p.team.players.reduce((a, b) => (Math.hypot(b.x - handler.x, b.y - handler.y) < Math.hypot(a.x - handler.x, a.y - handler.y) ? b : a));
  return closest === p;
}

function nearest(p, list) {
  return list.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? b : a));
}

function isBestHelper(p, handler, match) {
  const mates = p.team.players.filter((t) => !t.humanControlled);
  const helper = mates.reduce((a, b) => {
    const score = (q) => Math.hypot(q.x - handler.x, q.y - handler.y) - q.ratings.block / 25;
    return score(b) < score(a) ? b : a;
  }, mates[0]);
  return helper === p && Math.hypot(p.x - handler.x, p.y - handler.y) < 14 && match.ball.holder !== null;
}

/**
 * On-ball steal attempts, 2K26-style: no free plucks. The CPU only reaches
 * when the ball is exposed — the dribble is on his side and he is in front
 * of the handler, not trailing behind him.
 */
function maybeSteal(match, p, man, dt) {
  if (p.stealCooldown > 0 || man.isAirborne || man.action) return;
  if (Math.hypot(man.x - p.x, man.y - p.y) > 3.9) return;
  const ballSide = Math.sign(p.x - man.x) === man.facing;
  const rim = p.team.defending.rim;
  const inFront = Math.hypot(rim.x - p.x, rim.y - p.y) < Math.hypot(rim.x - man.x, rim.y - man.y);
  if (!ballSide || !inFront) return;
  const rate = match.difficulty.stealRate * (p.ratings.steal / 75);
  if (match.rng.chance(rate * dt)) startSteal(match, p);
}

/**
 * Watch the ball handler. Seeing a gather may bait a jump (pump fake);
 * seeing a takeoff schedules a contest jump after the reaction delay.
 */
/**
 * Count down a scheduled contest jump. Runs every tick regardless of role,
 * because the shot is often already in the air when the defender leaves
 * the floor. Returns true while a jump is pending.
 */
export function updatePendingJump(match, p, dt) {
  const b = p.brain;
  if (!(b.reactTimer > 0)) return false;
  b.reactTimer -= dt;
  const shot = match.ball.shot;
  if (shot && !shot.resolved && shot.apexReached) {
    // Too late — the shot is coming down. Leaving now would be goaltending.
    b.reactTimer = -1;
    return false;
  }
  if (b.reactTimer <= 0) {
    b.reactTimer = -1;
    const towards = match.ball.holder ?? match.ball;
    const shotType = match.ball.holder?.action?.shotType;
    // Perimeter contests are a hand-up closeout; rim protectors go all the way up.
    const effort = shotType === SHOT_TYPE.JUMPER ? 0.35 + p.ratings.block / 400 : 1;
    const dist = Math.hypot(towards.x - p.x, towards.y - p.y);
    // Going straight up is a skill: disciplined, high-IQ defenders keep verticality;
    // others lean in — and that's where shooting fouls come from.
    const discipline = 0.35 + Math.max(p.ratings.interiorD, p.ratings.perimD) / 300 + p.ratings.iq / 500;
    const vertical = dist < 6 && match.rng.chance(Math.min(0.92, discipline));
    startJump(match, p, towards, { vertical, effort: Math.min(1, effort) });
  }
  return true;
}

function reactToShooter(match, p) {
  const b = p.brain;
  const shooter = match.ball.holder;
  if (b.reactTimer > 0) return;
  if (!shooter || shooter.team === p.team || p.isAirborne || p.action) return;
  const a = shooter.action;
  if (!a || (a.type !== 'gather' && a.type !== 'shoot' && a.type !== 'pumpfake')) return;
  if (b.watched === a) return;
  b.watched = a;

  const d = Math.hypot(shooter.x - p.x, shooter.y - p.y);
  const nearRim = distanceToRim(shooter, shooter.team.attacking) < 8;
  const inside = a.shotType === SHOT_TYPE.LAYUP || a.shotType === SHOT_TYPE.DUNK || (a.type === 'pumpfake' && nearRim);
  if (a.shotType === SHOT_TYPE.FREE_THROW) return;
  // Only the man guarding the shooter and (on drives) the one rotating helper go up.
  const myMan = match.teams[1 - p.team.index].players[p.slot] === shooter;
  const helper = inside && isBestHelper(p, shooter, match);
  if (!myMan && !helper) return;
  if (d > (inside ? 8 : 6.5)) return;

  const reaction = match.difficulty.reaction * match.rng.range(0.8, 1.25) * (1.25 - Math.max(p.ratings.perimD, p.ratings.interiorD) / 400);
  if (a.type === 'gather' || a.type === 'pumpfake') {
    // A shot fake looks exactly like a gather to the defender.
    if ((a.type === 'pumpfake' || a.shotType === SHOT_TYPE.JUMPER) && match.rng.chance(match.difficulty.biteChance * (1.2 - p.ratings.iq / 100))) {
      b.reactTimer = reaction; // bit on the gather — a pump fake will catch this
    } else {
      b.watched = null; // wait for the takeoff instead
    }
    return;
  }
  // Shooter is airborne: time the jump so the hand peaks near the release.
  // If the reaction is too slow to beat the ball's peak, stay down — a late
  // jump only produces goaltending or a foul.
  const releaseIn = Math.max(0, a.apexT - a.t);
  const myRise = p.leapVelocity / 32.2;
  const ideal = releaseIn - myRise * 0.85;
  if (reaction > ideal + 0.22) return;
  b.reactTimer = Math.max(reaction, ideal);
}
