import { PHYSICS } from '../config/constants.js';
import { defend, updatePendingJump } from './defense.js';
import { moveTo, stand } from './movement.js';
import { inboundThink, offenseOffBall, offenseWithBall } from './offense.js';
import { chaseLooseBall } from './rebound.js';
import { freeThrowSpots, isInsidePlayer, offensiveSpot } from './spots.js';
import { startJump } from '../game/actions.js';

/**
 * AI entry point — picks a role for the player this tick and delegates.
 * Called for every player the human isn't controlling.
 */
export function think(match, p, dt) {
  const { ball } = match;

  switch (match.state) {
    case 'freethrow': {
      const spot = match.ft && freeThrowSpots(match, match.ft.shooter).get(p);
      if (spot) moveTo(p, spot, dt);
      else stand(p, dt);
      return;
    }
    case 'final':
    case 'timeout':
    case 'periodBreak':
      return stand(p, dt);
    case 'jumpball':
      return jumpBallThink(match, p, dt);
    case 'inbound':
      return inboundThink(match, p, dt);
    default:
      break;
  }
  if (match.jumpBall && !match.jumpBall.tossed) return stand(p, dt);

  if (updatePendingJump(match, p, dt)) {
    // Close out to a contest distance (not into the body) while the jump loads.
    const shooter = ball.holder ?? ball.shot?.shooter;
    if (shooter && !p.isLocked) moveTo(p, closeoutPoint(shooter), dt, { slowRadius: 1.5 });
    else if (!p.isLocked) stand(p, dt);
    return;
  }

  const onOffense = p.team.index === match.offense;
  if (match.state === 'dead') {
    // Whistle: the team getting the ball heads to its spots, the other gets back.
    if (onOffense) moveTo(p, offensiveSpot(p), dt, { speedScale: 0.8 });
    else defend(match, p, dt);
    return;
  }

  if (ball.holder === p) return offenseWithBall(match, p, dt);

  const looseBall = ball.state === 'loose' || (ball.state === 'flight' && ball.shot);
  if (looseBall) {
    // While our own shot is in the air, shooters and guards drift back on D.
    const ownShot = ball.shot && !ball.shot.resolved && ball.shot.team === p.team;
    if (ownShot && !isInsidePlayer(p) && p !== ball.shot.shooter && ball.state === 'flight') {
      return moveTo(p, offensiveSpot(p), dt);
    }
    return chaseLooseBall(match, p, dt);
  }

  if (onOffense) return offenseOffBall(match, p, dt);
  return defend(match, p, dt);
}

function closeoutPoint(shooter) {
  const rim = shooter.team.attacking.rim;
  const dx = rim.x - shooter.x;
  const dy = rim.y - shooter.y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: shooter.x + (dx / d) * 3.2, y: shooter.y + (dy / d) * 3.2 };
}

/**
 * Jump ball: leave the floor so the hand peaks as the toss comes down to
 * it. Reaction time (difficulty + IQ) decides who gets there first.
 */
function jumpBallThink(match, p, dt) {
  stand(p, dt);
  const jb = match.jumpBall;
  if (!jb?.jumpers.includes(p) || p.isAirborne || p.action) return;
  const { ball } = match;
  const g = PHYSICS.GRAVITY;
  const reach = p.standingReach + p.leap * 0.9;
  // Time until the ball falls back to the jumper's best reach.
  const disc = ball.vz * ball.vz + 2 * g * (ball.z - reach);
  if (disc < 0) return;
  const tBall = (ball.vz + Math.sqrt(disc)) / g;
  const tRise = (p.leapVelocity / g) * 0.75;
  p.brain.tipNoise ??= match.rng.gaussian() * match.difficulty.reaction * 0.5 + (1 - p.ratings.iq / 100) * 0.08;
  if (tBall - tRise <= p.brain.tipNoise) {
    startJump(match, p, ball, { vertical: true });
    p.brain.tipNoise = undefined;
  }
}
