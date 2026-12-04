import { COURT } from '../config/constants.js';
import { clamp, dirTo2 } from '../core/math.js';
import { distanceToRim } from '../physics/hoop.js';
import { SHOT_TYPE } from '../physics/shot.js';
import { chooseShotType, startPass, startPumpFake, startShot } from '../game/actions.js';
import { isCrunchTime } from '../game/clock.js';
import { inFrontcourt, receiveSpot } from '../game/inbound.js';
import { startMove } from '../game/moves.js';
import { isThreePointSpot } from '../physics/hoop.js';
import { defend } from './defense.js';
import { driveLaneOpen, openness, passLaneOpen, shotValue } from './evaluate.js';
import { moveTo, stand, steerAround } from './movement.js';
import { offensiveSpot } from './spots.js';

/**
 * Ball-handler AI. Every decision tick it compares the expected value of
 * shooting now against every teammate's look (minus lane risk). That
 * comparison is what produces real ball movement — the CPU swings it to
 * the open man instead of dribbling into a crowd.
 */
export function offenseWithBall(match, p, dt) {
  const b = p.brain;
  if (p.action) {
    maybePumpFake(match, p);
    return;
  }
  const hoop = p.team.attacking;
  // Bring it up until the team has frontcourt status (and a step past half court).
  const inBackcourt = !match.frontcourt || (p.x - COURT.MID_X) * hoop.end < 3;
  const heldFor = match.time - (b.catchTime ?? 0);

  b.decisionTimer -= dt;
  if (b.decisionTimer <= 0 || !b.plan) {
    b.decisionTimer = 0.16 + (1 - p.ratings.iq / 100) * 0.22 + match.rng.range(0, 0.08);
    b.plan = inBackcourt && match.settings.teamSize > 1 ? { kind: 'advance' } : decide(match, p, heldFor);
    if (b.plan.kind === 'probe') b.plan.target = keepLegal(match, p, b.plan.target);
  }

  const plan = b.plan;
  switch (plan.kind) {
    case 'shoot': {
      const jumper = chooseShotType(p, hoop) === SHOT_TYPE.JUMPER;
      const urgent = Math.min(match.shotClock, match.clock) < 2.5;
      if (jumper && !urgent && tightestDefender(match, p) < 2.8) {
        b.plan = stepBack(match, p); // never rise into a defender's chest
        return;
      }
      // Set the feet before a jumper (a moving jumper is a worse jumper).
      const moving = Math.hypot(p.vx, p.vy) > 5;
      plan.wait = (plan.wait ?? 0) + dt;
      if (jumper && moving && plan.wait < 0.35) {
        stand(p, dt);
        return;
      }
      b.plan = null;
      startShot(match, p);
      return;
    }
    case 'pass':
      b.plan = null;
      startPass(match, p, plan.target);
      return;
    case 'drive': {
      const rim = hoop.rim;
      moveTo(p, steerAround(p, match.teams[1 - p.team.index].players, rim), dt, { turbo: true, slowRadius: 0.5 });
      const d = Math.hypot(rim.x - p.x, rim.y - p.y);
      const laneOpen = driveLaneOpen(match, p, plan.beat);
      if (d < 7.5) {
        // At the rim: finish over nothing, kick out, or fake the rim protector.
        b.plan = null;
        const protector = rimProtector(match, p);
        const kick = protector || !laneOpen ? bestOutlet(match, p) : null;
        const pullUpIntoDefender = chooseShotType(p, hoop) === SHOT_TYPE.JUMPER && tightestDefender(match, p) < 2.8;
        if (kick && shotValue(match, kick) > shotValue(match, p)) startPass(match, p, kick);
        else if (pullUpIntoDefender) b.plan = stepBack(match, p);
        else if (protector && !b.fakedAt && match.rng.chance(0.35 + p.ratings.iq / 300)) {
          b.fakedAt = match.time;
          startPumpFake(match, p);
        } else startShot(match, p);
      } else if (!laneOpen) {
        b.plan = null; // the lane closed — re-read the floor next tick
        b.decisionTimer = 0;
      }
      return;
    }
    case 'advance': {
      // Push it up the floor (around defenders, not through them).
      const spot = offensiveSpot(p);
      moveTo(p, steerAround(p, match.teams[1 - p.team.index].players, keepLegal(match, p, { x: spot.x, y: (spot.y + p.y) / 2 })), dt, { turbo: true });
      return;
    }
    case 'probe':
      if (moveTo(p, plan.target, dt, { slowRadius: 1.5, turbo: plan.turbo }) < 0.8) b.decisionTimer = 0;
      return;
    case 'move':
      // A real dribble move (crossover, hesi, stepback…) — the same one you'd do.
      b.plan = null;
      if (startMove(match, p, plan.stick)) b.decisionTimer = (p.action?.duration ?? 0.3) * 0.85;
      return;
    default:
      stand(p, dt);
  }
}

/**
 * Late-game and end-of-quarter context: hold for the last shot, milk the
 * clock with a lead, hunt a three when down three.
 */
export function situation(match, team) {
  const margin = team.score - match.teams[1 - team.index].score;
  const crunch = isCrunchTime(match, 36);
  return {
    margin,
    needThree: crunch && margin <= -3 && margin >= -5,
    milk: isCrunchTime(match, 60) && margin > 0 && match.clock > match.shotClock,
    holdForLast: match.clock < match.shotClock && match.clock > 5,
  };
}

/** Expected points of a look, adjusted for what the game situation demands. */
function lookValue(match, t, sit) {
  const v = shotValue(match, t);
  if (sit.needThree && !isThreePointSpot(t, t.team.attacking)) return v * 0.35;
  return v;
}

function decide(match, p, heldFor) {
  const hoop = p.team.attacking;
  const rng = match.rng;
  const tend = p.tendencies;
  const sit = situation(match, p.team);
  const dist = distanceToRim(p, hoop);
  const myValue = lookValue(match, p, sit);
  const clockLeft = Math.min(match.shotClock, match.clock);
  const urgency = clamp((10 - clockLeft) / 10, 0, 1);

  if (clockLeft < 2.6) return { kind: 'shoot' };
  if (dist < 7 && myValue > 0.9 && !sit.needThree) return { kind: 'shoot' };

  // Best passing option (only to teammates he can legally reach).
  let best = null;
  let bestValue = 0;
  if (heldFor > 0.35) {
    for (const t of p.team.players) {
      if (t === p || t.isAirborne || !legalReceiver(match, t)) continue;
      if (!passLaneOpen(match, p, t)) continue;
      const v = lookValue(match, t, sit) - (Math.hypot(t.x - p.x, t.y - p.y) > 35 ? 0.15 : 0);
      if (v > bestValue) {
        bestValue = v;
        best = t;
      }
    }
  }

  // A shot worth taking is one the shooter would accept; pass only to a better one.
  // Tendencies shift the bar: ball-dominant scorers shoot more, pass-first players less.
  let shootBar = 1.06 - urgency * 0.45 - (p.ratings.iq < 60 ? 0.08 : 0) - (tend.usage - 50) / 450 + (tend.passFirst - 50) / 400;
  if (sit.milk || sit.holdForLast) shootBar += (1 - urgency) * 0.6;
  const smothered = dist > 9 && tightestDefender(match, p) < 3.2;
  if (smothered && urgency < 0.9 && (myValue >= shootBar * 0.75 || rng.chance(0.3))) return stepBack(match, p);
  // A three has to be a good look, not just an available one — real offenses
  // (and the 2024-25 NBA's 42% three-point rate) keep attacking otherwise.
  const threeBar = isThreePointSpot(p, hoop) ? THREE_POINT_SELECTIVITY : 0;
  if (myValue >= shootBar + threeBar && !smothered && !(best && bestValue > myValue + 0.3)) return { kind: 'shoot' };
  if (best && bestValue >= shootBar && bestValue > myValue + 0.1) return { kind: 'pass', target: best };
  const driveChance = 0.25 + tend.drive / 180 + p.ratings.handle / 350;
  // Attacking your own man is how drives start: if the first step can beat
  // him, he doesn't count as "in the lane" (help defenders still do).
  const beat = beatableDefender(match, p);
  if (dist > 7 && dist < 30 && !sit.needThree && driveLaneOpen(match, p, beat) && rng.chance(driveChance)) return { kind: 'drive', beat };
  if (urgency > 0.75 && myValue > 0.5) return { kind: 'shoot' };
  // Swing it if we've been holding with nothing doing.
  if (best && heldFor > 3 && bestValue > myValue && rng.chance(0.5)) return { kind: 'pass', target: best };

  // Probe: a hard lateral jab (crossover) to shake the defender, or reset to our spot.
  const toward = dirTo2(p, hoop.rim);
  const side = rng.chance(0.5) ? 1 : -1;
  // Good ball handlers attack a close defender with a move instead of a plain jab.
  const guard = tightestDefender(match, p);
  if (guard < 6 && dist > 8 && dist < 30 && p.moveFatigue < 0.7 && rng.chance(0.18 + p.ratings.handle / 260)) {
    const roll = rng.next();
    const stick = roll < 0.55
      ? { x: -toward.y * side, y: toward.x * side } // crossover / behind the back
      : roll < 0.8 && dist > 16
        ? { x: -toward.x, y: -toward.y } // stepback
        : { x: toward.x, y: toward.y }; // hesitation
    return { kind: 'move', stick };
  }
  const jab = 4 + (p.ratings.handle / 100) * 4;
  const home = offensiveSpot(p);
  const homeDist = Math.hypot(home.x - p.x, home.y - p.y);
  if (homeDist > 12) return { kind: 'probe', target: home, turbo: false };
  return {
    kind: 'probe',
    turbo: true,
    target: {
      x: clamp(p.x - toward.y * side * jab + toward.x * 2, 1, COURT.LENGTH - 1),
      y: clamp(p.y + toward.x * side * jab + toward.y * 2, 2, COURT.WIDTH - 2),
    },
  };
}

/** Can this teammate receive a pass without an over-and-back? */
function legalReceiver(match, t) {
  return !match.frontcourt || inFrontcourt(t, t.team.attacking);
}

/**
 * Keep the ball handler's targets legal: in bounds, and once the team has
 * frontcourt status, clear of the half-court line.
 */
function keepLegal(match, p, target) {
  const end = p.team.attacking.end;
  let x = clamp(target.x, 2, COURT.LENGTH - 2);
  const y = clamp(target.y, 2, COURT.WIDTH - 2);
  if (match.frontcourt && (x - COURT.MID_X) * end < 3) x = COURT.MID_X + end * 3;
  return { x, y };
}

/** Step back off the defender's chest to create space for a clean look. */
function stepBack(match, p) {
  const away = dirTo2(p.team.attacking.rim, p);
  return {
    kind: 'probe',
    turbo: true,
    target: {
      x: clamp(p.x + away.x * 4, 1, COURT.LENGTH - 1),
      y: clamp(p.y + away.y * 4 + match.rng.range(-2, 2), 2, COURT.WIDTH - 2),
    },
  };
}

/** Distance to the closest defender standing between the player and the rim. */
function tightestDefender(match, p) {
  const rim = p.team.attacking.rim;
  let best = Infinity;
  for (const o of match.teams[1 - p.team.index].players) {
    const front = (o.x - p.x) * (rim.x - p.x) + (o.y - p.y) * (rim.y - p.y) > 0;
    if (front) best = Math.min(best, Math.hypot(o.x - p.x, o.y - p.y));
  }
  return best;
}

/** Extra expected points a three must clear before the CPU takes it. */
const THREE_POINT_SELECTIVITY = 0.12;

/**
 * The man guarding the ball, if the handler's first step (speed and handle
 * against his perimeter D and lateral quickness, plus a coin flip for the
 * read) can get by him.
 */
function beatableDefender(match, p) {
  const rim = p.team.attacking.rim;
  let guard = null;
  let best = 5;
  for (const o of match.teams[1 - p.team.index].players) {
    const d = Math.hypot(o.x - p.x, o.y - p.y);
    const front = (o.x - p.x) * (rim.x - p.x) + (o.y - p.y) * (rim.y - p.y) > 0;
    if (front && d < best) {
      best = d;
      guard = o;
    }
  }
  if (!guard) return null;
  const edge = (p.ratings.speed + p.ratings.handle) / 2 - guard.ratings.perimD;
  return match.rng.chance(clamp(0.45 + edge / 40, 0.15, 0.85)) ? guard : null;
}

/** A grounded big standing between the driver and the rim. */
function rimProtector(match, p) {
  const rim = p.team.attacking.rim;
  for (const o of match.teams[1 - p.team.index].players) {
    if (o.isAirborne) continue;
    const front = (o.x - p.x) * (rim.x - p.x) + (o.y - p.y) * (rim.y - p.y) > 0;
    if (front && Math.hypot(o.x - p.x, o.y - p.y) < 4.5 && o.standingReach > p.standingReach - 0.6) return o;
  }
  return null;
}

function bestOutlet(match, p) {
  let best = null;
  let bestValue = 0.6;
  for (const t of p.team.players) {
    if (t === p || !legalReceiver(match, t) || !passLaneOpen(match, p, t)) continue;
    const v = shotValue(match, t);
    if (v > bestValue) {
      bestValue = v;
      best = t;
    }
  }
  return best;
}

/** A smart CPU shooter sells a fake when a defender is closing out hard. */
function maybePumpFake(match, p) {
  const a = p.action;
  if (a.type !== 'gather' || a.shotType !== SHOT_TYPE.JUMPER || a.t > 0 || a.decided) return;
  a.decided = true;
  if (openness(match, p) < 4.5 && match.rng.chance((p.ratings.iq / 100) * 0.3)) startPumpFake(match, p);
}

/**
 * Receiving a pass: get to where it's going, then step to meet it. Used for
 * the human's player too — like every basketball game, the receiver comes
 * to the ball by himself instead of letting it sail past.
 */
export function meetThePass(match, p, dt) {
  const { ball } = match;
  const aim = ball.pass.aim;
  const late = match.time > ball.pass.arrivesAt - 0.12;
  moveTo(p, late ? ball : aim, dt, { slowRadius: 0.8, turbo: Math.hypot(aim.x - p.x, aim.y - p.y) > 4 });
}

/** Off-ball offense: space the floor, cut when the defender falls asleep. */
export function offenseOffBall(match, p, dt) {
  const b = p.brain;
  const hoop = p.team.attacking;
  const ball = match.ball;

  if (ball.pass && ball.pass.to === p) return meetThePass(match, p, dt);

  // Play art: tell the ball handler when this is a clean, good look.
  b.callTimer = (b.callTimer ?? 0) - dt;
  if (b.callTimer <= 0) {
    b.callTimer = 0.3;
    b.callForBall = Boolean(ball.holder && ball.holder !== p && ball.holder.team === p.team && openness(match, p) > 7 && shotValue(match, p) > 1 && passLaneOpen(match, ball.holder, p));
  }

  b.cutTimer = (b.cutTimer ?? 0) - dt;
  if (b.cutTimer <= 0) {
    b.cutting = !b.cutting && match.rng.chance(0.18 + p.ratings.iq / 600) && ball.holder && ball.holder !== p;
    b.cutTimer = b.cutting ? 1.4 : match.rng.range(1.5, 3.5);
  }

  let target = offensiveSpot(p);
  if (b.cutting) {
    const side = Math.sign(p.y - hoop.rim.y) || 1;
    target = { x: hoop.rim.x + hoop.courtDir * 4, y: hoop.rim.y + side * 3 };
  }

  // Don't crowd the ball handler.
  const handler = ball.holder;
  if (handler && handler !== p) {
    const dx = target.x - handler.x;
    const dy = target.y - handler.y;
    const d = Math.hypot(dx, dy);
    if (d < 9 && d > 0.01) {
      target = { x: target.x + (dx / d) * (9 - d), y: target.y + (dy / d) * (9 - d) };
    }
  }
  const far = Math.hypot(target.x - p.x, target.y - p.y) > 15;
  moveTo(p, target, dt, { turbo: far || b.cutting });
}

/**
 * Throw-ins. The inbounder walks to the spot and looks for the receiver
 * (the human's player first, then the point guard, then anyone open); the
 * handler comes back to meet it and everyone else runs the floor.
 */
export function inboundThink(match, p, dt) {
  const play = match.inboundPlay;
  if (!play) return stand(p, dt);
  if (p.team !== play.team) return defend(match, p, dt);

  if (p === play.inbounder) {
    if (play.phase === 'walk') {
      moveTo(p, play.spot, dt, { turbo: Math.hypot(p.x - play.spot.x, p.y - play.spot.y) > 8, slowRadius: 0.8 });
      return;
    }
    stand(p, dt);
    p.brain.inboundWait ??= 0.45 + match.rng.next() * 0.6;
    if (play.timer < p.brain.inboundWait || p.action?.type !== 'inbound') return;
    const target = inboundTarget(match, p, play);
    if (target) {
      startPass(match, p, target);
      p.brain.inboundWait = undefined;
    }
    return;
  }
  if (p === play.handler) {
    // V-cut: jab one way, come back the other, until he's open.
    const base = receiveSpot(play.spot);
    const phase = Math.sin(match.time * 2.6 + p.slot) > 0 ? 1 : -1;
    const along = play.spot.intoCourt.x !== 0 ? { x: 0, y: 1 } : { x: 1, y: 0 };
    moveTo(p, keepInside({ x: base.x + along.x * phase * 5, y: base.y + along.y * phase * 5 }), dt, { slowRadius: 1, turbo: true });
    return;
  }
  moveTo(p, offensiveSpot(p), dt, { turbo: Math.hypot(offensiveSpot(p).x - p.x, offensiveSpot(p).y - p.y) > 20 });
}

const keepInside = (pt) => ({ x: clamp(pt.x, 3, COURT.LENGTH - 3), y: clamp(pt.y, 3, COURT.WIDTH - 3) });

function inboundTarget(match, p, play) {
  const mates = play.team.players.filter((t) => t !== p);
  const open = (t) => passLaneOpen(match, p, t, { ignoreNear: 3 });
  const human = mates.find((t) => t.humanControlled);
  if (human && open(human)) return human;
  if (open(play.handler) && play.handler !== p) return play.handler;
  const anyOpen = mates.filter(open).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
  if (anyOpen) return anyOpen;
  // Running out of time: throw it to the handler and hope.
  return play.timer > 2.6 ? (play.handler !== p ? play.handler : mates[0]) : null;
}
