import { PHYSICS } from '../config/constants.js';
import { SLIDERS } from '../config/sliders.js';
import { clamp, dirTo2 } from '../core/math.js';
import { deflectOffHand, handGap, reachingHand, shoulderPoint } from '../physics/contact.js';
import { distanceToRim, isThreePointSpot } from '../physics/hoop.js';
import { SHOT_TYPE, buildShotLaunch, shotSpread } from '../physics/shot.js';
import { velocityForFlightTime } from '../physics/trajectory.js';
import { badge } from '../players/badges.js';
import { coverageLabel, judgeRelease, refreshGreenWindow, shotInputs, timingLabel } from './shooting.js';
import { updateMove } from './moves.js';

/**
 * Player actions — everything a player can DO with or to the ball.
 * Both the human controller and the AI call these same functions, so the
 * CPU never gets abilities (or shortcuts) that you don't.
 */

const G = PHYSICS.GRAVITY;
const opponentsOf = (match, p) => match.teams[1 - p.team.index].players;

// ─── Shooting ──────────────────────────────────────────────────────────────

/** Pick jumper / layup / dunk from position, momentum and ability. */
export function chooseShotType(p, hoop) {
  const d = distanceToRim(p, hoop);
  const toward = dirTo2(p, hoop.rim);
  const attackSpeed = p.vx * toward.x + p.vy * toward.y;
  const canReachRim = p.standingReach + p.leap >= 10.7;
  if (canReachRim && p.ratings.dunk >= 45 && d < 8.5 && (attackSpeed > 5 || d < 3.5)) return SHOT_TYPE.DUNK;
  if (d < 11 && (attackSpeed > 2.5 || d < 7)) return SHOT_TYPE.LAYUP;
  return SHOT_TYPE.JUMPER;
}

export function startShot(match, p, { freeThrow = false } = {}) {
  if (match.ball.holder !== p || p.isAirborne) return false;
  // A shot can come out of the back end of a dribble move (the stepback jumper).
  const outOfMove = p.action?.type === 'move' && p.action.t >= p.action.duration * 0.55;
  if (p.action && p.action.type !== 'pass' && !outOfMove) return false;
  const shotType = freeThrow ? SHOT_TYPE.FREE_THROW : chooseShotType(p, p.team.attacking);
  const duration = { jumper: 0.14, layup: 0.15, dunk: 0.18, freeThrow: 0.22 }[shotType];
  p.action = {
    type: 'gather',
    shotType,
    t: 0,
    duration,
    buttonHeld: p.humanControlled,
    locksMovement: shotType === SHOT_TYPE.JUMPER || shotType === SHOT_TYPE.FREE_THROW,
  };
  p.facing = Math.sign(p.team.attacking.rim.x - p.x) || p.facing;
  match.events.emit('gather', { player: p, shotType });
  return true;
}

/** Fake a shot: sells the jump without leaving the floor. */
export function startPumpFake(match, p) {
  p.action = { type: 'pumpfake', t: 0, duration: 0.36, locksMovement: true };
  match.events.emit('pumpfake', { player: p });
}

/** Finishing spot ~2 ft out from the rim, on the court side, on the shooter's side of the lane. */
function layupFinishSpot(p, hoop) {
  const rim = hoop.rim;
  let ox = (p.x - rim.x) * hoop.courtDir;
  let oy = p.y - rim.y;
  if (ox < 0.6) ox = 0.6; // never finish from behind the rim
  const len = Math.hypot(ox, oy) || 1;
  return { x: rim.x + hoop.courtDir * (ox / len) * 1.9, y: rim.y + (oy / len) * 1.9 };
}

function takeOff(match, p, a) {
  const hoop = p.team.attacking;
  const d = distanceToRim(p, hoop);
  const toward = dirTo2(p, hoop.rim);
  const fraction = { jumper: 0.72, layup: 0.82, dunk: 1, freeThrow: 0.18 }[a.shotType];
  const takeoffSpeed = Math.hypot(p.vx, p.vy);
  p.jump(fraction);
  const apexT = p.vz / G;

  if (a.shotType === SHOT_TYPE.DUNK) {
    // Glide in so the apex arrives right at the rim.
    const glide = clamp((d - 1.1) / apexT, 0, 19);
    p.vx = toward.x * glide;
    p.vy = toward.y * glide;
  } else if (a.shotType === SHOT_TYPE.LAYUP) {
    // Glide to a finishing spot in front of the rim — from under the basket
    // that means drifting out for a reverse rather than shooting into the iron.
    const spot = layupFinishSpot(p, hoop);
    p.vx = clamp((spot.x - p.x) / apexT, -15, 15);
    p.vy = clamp((spot.y - p.y) / apexT, -15, 15);
  } else {
    p.vx *= 0.2;
    p.vy *= 0.2;
  }

  const human = p.humanControlled;
  const noise = match.difficulty.timingNoise;
  p.action = {
    type: 'shoot',
    shotType: a.shotType,
    t: 0,
    apexT,
    released: false,
    buttonHeld: human && a.buttonHeld,
    // CPU picks its release moment: aiming at the apex, with human-like error.
    releaseAt: human ? Infinity : apexT + match.rng.gaussian() * noise,
    takeoff: { x: p.x, y: p.y },
    // Right out of a stepback the feet are set: no moving penalty.
    movement: match.time - (p.stepbackAt ?? -99) < SLIDERS.moves.STEPBACK_SET_WINDOW ? 0.05 : clamp(takeoffSpeed / p.topSpeed, 0, 1),
    locksMovement: true,
  };
  if (human) refreshGreenWindow(match, p, p.action);
  match.events.emit('takeoff', { player: p, shotType: a.shotType });
}

function releaseShot(match, p, a) {
  const { ball } = match;
  const hoop = p.team.attacking;
  const type = a.shotType;
  const distance = Math.hypot(hoop.rim.x - ball.x, hoop.rim.y - ball.y);

  // Release timing only matters for jump shots; finishes are judged on skill and contest.
  const judged = judgeRelease(p, a);
  const timing = judged.timing;
  const movement = type === SHOT_TYPE.LAYUP ? a.movement * 0.25 : a.movement;
  const inputs = shotInputs(match, p, type, movement);
  const contest = inputs.contest;
  // A green release is a make (it can still be blocked); a white one is judged by the spread model.
  const spread = judged.green
    ? SLIDERS.shooting.GREEN_SPREAD
    : shotSpread({
        rating: inputs.rating,
        distance: inputs.distance,
        type,
        contest,
        timing,
        movement: inputs.movement,
        fatigue: p.fatigue,
        multiplier: match.spreadMultiplierFor(p) * inputs.spreadScale * (judged.human ? match.difficulty.whiteSpread : 1),
      });
  if (p.humanControlled && match.humanTeam >= 0) {
    match.shotFeedback = { timing: timingLabel(a, judged.green), coverage: coverageLabel(inputs.rawContest), green: judged.green, until: match.time + 1.8 };
  }

  const { velocity } = buildShotLaunch(ball, hoop, type, spread, match.rng);
  ball.vx = velocity.x;
  ball.vy = velocity.y;
  ball.vz = velocity.z;
  ball.state = 'flight';
  ball.holder = null;
  ball.lastTouch = p;
  ball.pass = null;

  const points = type === SHOT_TYPE.FREE_THROW ? 1 : isThreePointSpot(a.takeoff, hoop) ? 3 : 2;
  ball.shot = {
    shooter: p,
    team: p.team,
    hoop,
    type,
    points,
    contest,
    timing,
    releasedAt: match.time,
    beforeBuzzer: match.clock > 0,
    apexReached: false,
    touchedRim: false,
    blocked: false,
    scored: false,
    foul: null,
  };
  a.released = true;
  match.onShotReleased(ball.shot);
  if (a.foulBy) ball.shot.foul = { by: a.foulBy };
  else checkShootingFoul(match, p);

  let grade = 'good';
  if (judged.human ? judged.green : timing === 0) grade = 'perfect';
  else if (timing > 0.55) grade = a.t < a.apexT ? 'early' : 'late';
  ball.shot.green = judged.green;
  match.events.emit('release', { player: p, shot: ball.shot, grade, spread });
}

/** Dunks put the ball through the rim by hand — but only if nothing stops it first. */
function slam(match, p) {
  const { ball } = match;
  const hoop = p.team.attacking;
  ball.x = hoop.rim.x + (p.x - hoop.rim.x) * 0.15;
  ball.y = hoop.rim.y + (p.y - hoop.rim.y) * 0.15;
  ball.z = hoop.rim.z + 0.75;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = -14;
  ball.state = 'flight';
  ball.holder = null;
  ball.lastTouch = p;
  ball.shot = {
    shooter: p, team: p.team, hoop, type: SHOT_TYPE.DUNK, points: 2, contest: 0, timing: 0,
    releasedAt: match.time, beforeBuzzer: match.clock > 0, apexReached: true,
    touchedRim: false, blocked: false, scored: false, foul: null,
  };
  p.action.released = true;
  hoop.rimShake = 1;
  match.onShotReleased(ball.shot);
  checkShootingFoul(match, p);
  match.events.emit('dunk', { player: p });
}

/**
 * Shooting foul only when a defender moves INTO the shooter. A defender who
 * jumps straight up (verticality) is clean even with body contact.
 */
function checkShootingFoul(match, shooter) {
  for (const d of opponentsOf(match, shooter)) {
    const dx = shooter.x - d.x;
    const dy = shooter.y - d.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 2.1 || dist < 1e-3) continue;
    const closing = (d.vx * dx + d.vy * dy) / dist;
    const threshold = d.isAirborne ? SLIDERS.fouls.RELEASE_CONTACT_AIRBORNE : SLIDERS.fouls.RELEASE_CONTACT_GROUNDED;
    if (closing > threshold) {
      match.ball.shot.foul = { by: d };
      match.events.emit('foulContact', { player: d, shooter, kind: d.isAirborne ? 'release-air' : 'release-ground' });
      return;
    }
  }
}

// ─── Defense ───────────────────────────────────────────────────────────────

/** Jump to block or rebound, leaning slightly toward `toward`. */
export function startJump(match, p, toward = null, { vertical = false, effort = 1 } = {}) {
  if (p.isAirborne || (p.action && p.action.type !== 'pass')) return false;
  // Elite shot blockers put the hand exactly where the ball will be; others are a hand's width off.
  const spread = 0.12 + (1 - p.ratings.block / 100) * 0.75;
  const rng = match.rng;
  p.jump(effort, { x: rng.gaussian() * spread, y: rng.gaussian() * spread, z: rng.gaussian() * spread * 0.6 });
  if (vertical) {
    // Verticality: kill the run-up so the contest goes straight up.
    p.vx *= 0.15;
    p.vy *= 0.15;
  } else if (toward) {
    const dir = dirTo2(p, toward);
    const lean = Math.min(5, Math.max(0.8, (Math.hypot(toward.x - p.x, toward.y - p.y) - 1.8) * 2));
    p.vx = p.vx * 0.5 + dir.x * lean;
    p.vy = p.vy * 0.5 + dir.y * lean;
  }
  p.action = { type: 'block', t: 0, locksMovement: true };
  match.events.emit('jump', { player: p });
  return true;
}

export function startSteal(match, p) {
  if (p.isAirborne || p.action || p.stealCooldown > 0) return false;
  p.action = { type: 'steal', t: 0, duration: 0.3, resolved: false, locksMovement: false };
  p.stealCooldown = 0.9;
  return true;
}

function resolveSteal(match, p) {
  const { ball, rng } = match;
  const handler = ball.holder;
  if (!handler || handler.team === p.team || handler.isAirborne) return;
  const gap = handGap(p, ball);
  if (gap > 0.5) return; // swiped air
  // The dribble is on the handler's facing side; reaching from that side is cleaner.
  const S = SLIDERS.steals;
  const side = Math.sign(p.x - handler.x) === handler.facing ? S.BALL_SIDE_BONUS : S.WRONG_SIDE_PENALTY;
  const reach = clamp(S.BASE_CHANCE + side + (p.ratings.steal - handler.ratings.handle) / 160 + badge(p, 'glove'), S.MIN_CHANCE, S.MAX_CHANCE);
  // Unpluckable: part of the reaches that would have worked just don't.
  const chance = reach * (1 - badge(handler, 'unpluckable'));
  const roll = rng.next();
  if (roll < chance) {
    ball.state = 'loose';
    ball.holder = null;
    ball.lastTouch = p;
    const dir = dirTo2(handler, p);
    ball.vx = dir.x * 7 + rng.range(-2, 2) + p.vx * 0.3;
    ball.vy = dir.y * 7 + rng.range(-2, 2) + p.vy * 0.3;
    ball.vz = 3;
    match.onStealPoke(p, handler);
  } else if (roll > 0.96 - (100 - p.ratings.perimD) / 700 - (p.tendencies?.gamble ?? 50) / 2000) {
    match.onReachInFoul(p, handler);
  }
}

// ─── Passing ───────────────────────────────────────────────────────────────

export function startPass(match, p, target) {
  if (match.ball.holder !== p || !target || target === p) return false;
  const outOfMove = p.action?.type === 'move' && p.action.t >= p.action.duration * 0.55;
  if (p.action && p.action.type !== 'gather' && p.action.type !== 'inbound' && !outOfMove) return false;
  const inbound = p.action?.type === 'inbound';
  p.action = { type: 'pass', t: 0, duration: inbound ? 0.3 : 0.14, target, thrown: false, locksMovement: inbound };
  return true;
}

function throwPass(match, p, target) {
  const { ball } = match;
  const dist = Math.hypot(target.x - ball.x, target.y - ball.y);
  // Lob when far away or hitting a cutter at the rim; otherwise a firm chest pass.
  const lob = dist > 38 || (distanceToRim(target, target.team.attacking) < 8 && dist > 15);
  const speed = (lob ? 26 : 40) * (0.85 + p.ratings.pass / 650);
  let time = clamp(dist / speed, 0.18, 1.6);
  const lead = 0.85;
  const to = {
    x: target.x + target.vx * time * lead,
    y: target.y + target.vy * time * lead,
    z: lob ? target.standingReach - 0.6 : target.height * 0.7,
  };
  time = clamp(Math.hypot(to.x - ball.x, to.y - ball.y) / speed, 0.18, 1.6) + (lob ? 0.25 : 0);
  // Weak passers spray it a little.
  const err = (100 - p.ratings.pass) / 100;
  to.x += match.rng.gaussian() * err * 0.8;
  to.y += match.rng.gaussian() * err * 0.8;
  const v = velocityForFlightTime(ball, to, time);
  ball.vx = v.x;
  ball.vy = v.y;
  ball.vz = v.z;
  ball.state = 'flight';
  ball.holder = null;
  ball.lastTouch = p;
  // `aim` is where the pass will reach catch height — the receiver runs there.
  ball.pass = { from: p, to: target, team: p.team, thrownAt: match.time, aim: { x: to.x, y: to.y }, arrivesAt: match.time + time };
  match.events.emit('pass', { player: p, target });
}

// ─── Per-step update ───────────────────────────────────────────────────────

export function updateAction(match, p, dt) {
  const a = p.action;
  if (!a) return;
  a.t += dt;

  switch (a.type) {
    case 'gather':
      if (match.ball.holder !== p) { p.action = null; break; }
      if (a.shotType === SHOT_TYPE.JUMPER && p.humanControlled && !a.buttonHeld && !a.noPumpFake && a.t < a.duration * 0.9) {
        startPumpFake(match, p);
      } else if (a.t >= a.duration) {
        takeOff(match, p, a);
      }
      break;

    case 'shoot':
      if (a.released || match.ball.holder !== p) break;
      if (a.shotType === SHOT_TYPE.DUNK) {
        if (a.t >= a.apexT * 0.82) {
          const rim = p.team.attacking.rim;
          const close = Math.hypot(rim.x - p.x, rim.y - p.y) < 2.6;
          const reachTop = p.z + p.standingReach;
          if (close && reachTop >= rim.z + 0.25) slam(match, p);
          else { a.shotType = SHOT_TYPE.LAYUP; releaseShot(match, p, a); }
        }
      } else if (a.shotType === SHOT_TYPE.LAYUP) {
        if (a.t >= a.apexT * 0.95) releaseShot(match, p, a);
      } else {
        if (p.humanControlled) refreshGreenWindow(match, p, a);
        const humanLet = p.humanControlled && !a.buttonHeld;
        const cpuTime = !p.humanControlled && a.t >= a.releaseAt;
        const forced = p.vz < 0 && p.z < 0.45;
        if (humanLet || cpuTime || forced) releaseShot(match, p, a);
      }
      break;

    case 'pass':
      if (!a.thrown && a.t >= 0.08) {
        a.thrown = true;
        if (match.ball.holder === p) throwPass(match, p, a.target);
      }
      if (a.t >= a.duration) p.action = null;
      break;

    case 'steal':
      if (!a.resolved && a.t >= 0.1) {
        a.resolved = true;
        resolveSteal(match, p);
      }
      if (a.t >= a.duration) p.action = null;
      break;

    case 'move':
      updateMove(match, p, a, dt);
      break;

    case 'pumpfake':
    case 'land':
    case 'stumble':
      if (a.t >= a.duration) p.action = null;
      break;

    default:
      break;
  }
}

/** Called when a player touches down. */
export function onLanded(match, p) {
  const a = p.action;
  if (a?.type === 'shoot' && !a.released && match.ball.holder === p) {
    // Came down with the ball still in hand: travelling.
    match.onTravel(p);
  }
  p.action = { type: 'land', t: 0, duration: a?.type === 'block' ? 0.22 : 0.14, locksMovement: true };
}

/**
 * Defenders can strip a ball that's still in the shooter's hands (layups,
 * dunks, a jumper before release) if their hand genuinely meets it.
 */
export function checkHeldBallBlocks(match) {
  const { ball } = match;
  const holder = ball.holder;
  const a = holder?.action;
  if (!holder || a?.type !== 'shoot' || a.released) return;
  // A jump shot is only blockable at the top, as it's being let go; on the
  // way up the ball travels from the chest to the set point behind the
  // shooter's forehead, where the defender can't reach it.
  if (a.shotType === SHOT_TYPE.JUMPER && a.t < a.apexT * SLIDERS.shooting.JUMPER_BLOCKABLE_FROM) return;
  for (const d of opponentsOf(match, holder)) {
    // Only a defender who actually went up for it (not one falling past) can strip.
    if (!d.isAirborne || d.action?.type !== 'block' || d.vz < -6) continue;
    // A hand can't legally come down onto a ball held below its shoulder...
    if (ball.z < shoulderPoint(d).z - 0.4) continue;
    // ...and a ball carried on the far side is shielded by the shooter's body.
    const toBall = Math.hypot(ball.x - d.x, ball.y - d.y);
    const toBody = Math.hypot(holder.x - d.x, holder.y - d.y);
    if (toBall > toBody + 0.35 && ball.z < holder.z + holder.height) continue;
    // A jumper is released at the top over the defender's outstretched hand:
    // only a defender right on the shooter can get to the ball (a contest
    // from a step away bothers the shot but doesn't strip it).
    if (a.shotType === SHOT_TYPE.JUMPER && toBody > SLIDERS.shooting.JUMPER_STRIP_RANGE) continue;
    if (handGap(d, ball) > 0) continue;
    // The shooter's hands cradle the ball from below: you can only knock a
    // held ball away from the side or above, never up through his hands.
    if (reachingHand(d, ball).z < ball.z - 0.15) continue;
    // Getting a hand there isn't always getting the ball: like 2K, the
    // block rating against the finisher's decides it — one try per defender
    // per shot. A miss still bothered the shot (he was right there).
    a.stripTried ??= new Set();
    if (a.stripTried.has(d)) continue;
    a.stripTried.add(d);
    if (!match.rng.chance(stripChance(d, holder, a.shotType))) continue;
    const bodyDist = Math.hypot(d.x - holder.x, d.y - holder.y);
    const closing = bodyDist > 1e-3 ? (d.vx * (holder.x - d.x) + d.vy * (holder.y - d.y)) / bodyDist : 0;
    ball.state = 'loose';
    ball.holder = null;
    deflectOffHand(d, ball, match.rng, d.ratings.block / 100);
    ball.lastTouch = d;
    holder.action.released = true;
    if (bodyDist < 2.1 && closing > 4.5) match.onShootingFoulStrip(d, holder);
    else match.onStrip(d, holder);
    return;
  }
}

/** Chance a hand that reached a held shot knocks it away (block rating vs the finisher). */
export function stripChance(defender, shooter, shotType) {
  const S = SLIDERS.blocks;
  const finish = shotType === SHOT_TYPE.DUNK ? shooter.ratings.dunk : shotType === SHOT_TYPE.LAYUP ? shooter.ratings.layup : shooter.ratings.three;
  const base = shotType === SHOT_TYPE.DUNK ? S.DUNK_BASE : shotType === SHOT_TYPE.LAYUP ? S.LAYUP_BASE : S.JUMPER_BASE;
  return clamp(base + (defender.ratings.block - finish) / S.RATING_SCALE, S.MIN, S.MAX);
}

/** On the way up, a finisher tucks the ball on the side away from the nearest defender. */
function protectedCarry(match, p) {
  let near = null;
  let nearD = 8;
  for (const d of opponentsOf(match, p)) {
    const dist = Math.hypot(d.x - p.x, d.y - p.y);
    if (dist < nearD) {
      nearD = dist;
      near = d;
    }
  }
  const away = near ? dirTo2(near, p) : { x: p.facing, y: 0 };
  return { x: p.x + away.x * 0.75, y: p.y + away.y * 0.75, z: p.z + p.height * 0.78 };
}

/** Keep a held ball in the holder's hands: dribbling, gathering or loaded up. */
export function updateHeldBall(match, dt) {
  const { ball } = match;
  const p = ball.holder;
  if (!p) return;
  const a = p.action;
  let target;
  if (a && (a.type === 'gather' || a.type === 'pumpfake' || (a.type === 'shoot' && !a.released))) {
    const rim = p.team.attacking.rim;
    const finishing = a.type === 'shoot' && a.t > a.apexT * 0.7;
    if (a.shotType === SHOT_TYPE.DUNK && finishing) {
      target = reachingHand(p, rim);
    } else if ((a.shotType === SHOT_TYPE.DUNK || a.shotType === SHOT_TYPE.LAYUP) && !finishing) {
      target = protectedCarry(match, p);
    } else {
      const toward = dirTo2(p, rim);
      const out = a.type === 'gather' ? 0.15 : 0.12; // tucked in, then released over the head
      // Gather at the chest, then extend to a full overhead release.
      const lift = a.type === 'gather' ? 0.75 + 0.3 * clamp(a.t / a.duration, 0, 1) : 1.05 + 0.15 * clamp(a.t / a.apexT, 0, 1);
      target = { x: p.x + toward.x * out, y: p.y + toward.y * out, z: p.z + p.height * lift };
    }
    ball.dribblePhase = 0;
  } else if (a && (a.type === 'pass' || a.type === 'inbound')) {
    target = { x: p.x + p.facing * 0.7, y: p.y, z: p.z + p.height * 0.62 };
  } else {
    // Dribble: the ball bounces at the hand's side, faster at speed.
    const speed = Math.hypot(p.vx, p.vy);
    const prev = ball.dribblePhase ?? 0;
    ball.dribblePhase = prev + dt * (5.2 + speed * 0.32);
    const bounce = Math.abs(Math.cos(ball.dribblePhase));
    if (Math.floor(prev / Math.PI) !== Math.floor(ball.dribblePhase / Math.PI)) {
      match.events.emit('dribble', { player: p });
    }
    // The ball rides at the dribbling hand's side, a little ahead of him;
    // through a crossover it swings low across the body to the other hand.
    const toRim = dirTo2(p, p.team.attacking.rim);
    const speedDir = speed > 2 ? { x: p.vx / speed, y: p.vy / speed } : toRim;
    let side = p.dribbleSide ?? 1;
    let low = 1;
    if (a?.type === 'move' && a.kind !== 'hesi' && a.kind !== 'stepback') {
      const f = clamp(a.t / (a.duration * 0.45), 0, 1);
      side = a.fromSide + (a.toSide - a.fromSide) * f;
      low = 0.55;
      ball.dribblePhase = Math.PI / 2 + f * Math.PI * 0.5;
    }
    const lx = -speedDir.y * side;
    const ly = speedDir.x * side;
    target = {
      x: p.x + lx * 0.85 + speedDir.x * 0.45 + p.vx * 0.03,
      y: p.y + ly * 0.85 + speedDir.y * 0.45 + p.vy * 0.03,
      z: 0.45 + (p.height * 0.44 * low - 0.45) * bounce,
    };
  }
  ball.x = target.x;
  ball.y = target.y;
  ball.z = target.z;
  ball.vx = p.vx;
  ball.vy = p.vy;
  ball.vz = 0;
}
