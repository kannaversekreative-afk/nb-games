import { startJump } from '../game/actions.js';
import { predictLanding } from '../physics/trajectory.js';
import { moveTo } from './movement.js';
import { isInsidePlayer, offensiveSpot } from './spots.js';

/**
 * Loose-ball and rebound behaviour. The landing spot comes from simulating
 * the real ball forward (rim and board bounces included), so players go
 * where the ball will actually be — not where a dice roll says.
 */

function landingFor(match) {
  const { ball } = match;
  const cache = match.landingCache;
  if (cache && match.time - cache.time < 0.12) return cache.point;
  const point = ball.z < 3 && Math.abs(ball.vz) < 3
    ? { x: ball.x + ball.vx * 0.35, y: ball.y + ball.vy * 0.35, z: ball.z }
    : predictLanding(ball, match.hoops);
  match.landingCache = { time: match.time, point };
  return point;
}

/**
 * Should this player chase? Defenders send three to the glass; the offense
 * sends its two closest only if they like to crash (tendency) — the rest get
 * back in transition, as real teams do.
 */
function isChaser(match, p, landing) {
  const dist = (q) => Math.hypot(q.x - landing.x, q.y - landing.y);
  const mine = dist(p);
  const closer = p.team.players.filter((q) => q !== p && dist(q) < mine).length;
  const shot = match.ball.shot;
  const offense = shot ? p.team === shot.team : p.team.index === match.offense;
  if (!offense) return closer < 3 || (isInsidePlayer(p) && mine < 18);
  // The closest man always goes; the second only if crashing is his habit.
  return closer === 0 || (closer === 1 && (p.tendencies?.crash ?? 50) > 30) || (closer === 2 && (p.tendencies?.crash ?? 50) > 80);
}

export function chaseLooseBall(match, p, dt) {
  const { ball } = match;
  const landing = landingFor(match);

  if (!isChaser(match, p, landing)) {
    if (p.team.index === match.offense) moveTo(p, offensiveSpot(p), dt);
    else moveTo(p, { x: (landing.x + p.team.defending.rim.x) / 2, y: landing.y }, dt);
    return;
  }
  moveTo(p, landing, dt, { turbo: true, slowRadius: 1 });
  maybeJumpForBall(match, p, ball);
}

/** Go up for it when the ball is dropping into reach. */
function maybeJumpForBall(match, p, ball) {
  if (p.isAirborne || p.action || ball.vz >= 0) return;
  // Never touch a shot that hasn't hit iron yet — that's goaltending.
  const shot = ball.shot;
  if (shot && !shot.resolved && !shot.touchedRim && !shot.touchedBoard && !shot.blocked) return;
  const horiz = Math.hypot(ball.x - p.x, ball.y - p.y);
  if (horiz > 2.6) return;
  const top = p.standingReach + p.leap * 0.85;
  const above = ball.z - top;
  // Time for the ball to fall to the jump's peak vs the time to get there.
  if (above > 0 && above < 3.2 && ball.z > p.standingReach + 0.3) startJump(match, p, ball);
}
