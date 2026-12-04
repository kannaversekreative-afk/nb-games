import { BALL, HOOP, PLAYER } from '../config/constants.js';
import { clamp } from '../core/math.js';

/**
 * Contact geometry between players and the ball.
 *
 * Every player has a shoulder point and an arm of real length. A reaching
 * hand sits at the end of the arm pointed at the ball. Blocks, tips,
 * catches and deflections are all decided by whether that hand sphere
 * actually overlaps the ball — no blocking percentages.
 */

export function shoulderPoint(p) {
  return { x: p.x, y: p.y, z: p.z + p.height * PLAYER.SHOULDER_RATIO };
}

/** Where the hand ends up when reaching for `target`. */
export function reachingHand(p, target) {
  const s = shoulderPoint(p);
  const dx = target.x - s.x;
  const dy = target.y - s.y;
  const dz = target.z - s.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return s;
  const k = Math.min(p.armLength, len) / len;
  // A reaching hand is never perfectly placed: `handError` (set when he
  // leaves the floor, smaller for better shot blockers) is how far it's off.
  const e = p.isAirborne ? p.handError : null;
  return e ? { x: s.x + dx * k + e.x, y: s.y + dy * k + e.y, z: s.z + dz * k + e.z } : { x: s.x + dx * k, y: s.y + dy * k, z: s.z + dz * k };
}

/** Distance between the ball surface and the reaching hand surface. */
export function handGap(p, ball) {
  const hand = reachingHand(p, ball);
  return Math.hypot(ball.x - hand.x, ball.y - hand.y, ball.z - hand.z) - BALL.RADIUS - PLAYER.HAND_RADIUS;
}

/**
 * Can this player catch / secure the ball right now? Their reach envelope
 * is a capsule from the knees to full extension, inflated by CATCH_RADIUS.
 */
export function canSecureBall(p, ball, bonus = 0, { expecting = true } = {}) {
  const bottom = p.z + 1.2;
  const top = p.z + p.standingReach;
  const cz = clamp(ball.z, bottom, top);
  const horiz = Math.hypot(ball.x - p.x, ball.y - p.y);
  // At full height the hand only reaches straight up; lower, the arm extends sideways.
  // A player not expecting the ball only gets a hand on it near the body.
  const sideReach = !expecting ? 1.1 : cz > p.z + p.height ? 0.8 : p.armLength * 0.75;
  const gap = Math.hypot(Math.max(0, horiz - sideReach), ball.z - cz);
  return gap < PLAYER.CATCH_RADIUS + bonus;
}

/**
 * Classify a defender touching a shot in flight.
 *  'block'      — ball still rising (or before its apex): legal block
 *  'goaltend'   — ball on its way down above rim height with a chance to score
 *  null         — no contact
 */
export function classifyShotContact(defender, ball) {
  if (!defender.isAirborne && defender.z + defender.standingReach < ball.z - 0.3) return null;
  if (handGap(defender, ball) > 0) return null;
  const shot = ball.shot;
  if (ball.vz > 0 && !shot.apexReached) return 'block';
  const nearRim = Math.hypot(ball.x - shot.hoop.rim.x, ball.y - shot.hoop.rim.y) < 4;
  if (ball.z > HOOP.RIM_HEIGHT && nearRim && !shot.touchedRim) return 'goaltend';
  return 'block';
}

/**
 * Deflection after a block: the ball leaves the hand along the contact
 * normal, carrying some of the defender's own momentum. A swat from a
 * player still rising is stronger than a late fingertip.
 */
export function deflectOffHand(defender, ball, rng, strength = 1) {
  const hand = reachingHand(defender, ball);
  let nx = ball.x - hand.x;
  let ny = ball.y - hand.y;
  let nz = ball.z - hand.z;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  const power = (9 + 7 * strength + Math.max(0, defender.vz) * 0.6) * rng.range(0.85, 1.15);
  ball.vx = nx * power * 0.8 + defender.vx * 0.4 + rng.range(-2, 2);
  ball.vy = ny * power * 0.8 + defender.vy * 0.4 + rng.range(-2, 2);
  ball.vz = Math.min(nz * power, 8) - 2;
}

/** Push overlapping players apart (taller/heavier players move less). */
export function separatePlayers(players) {
  const minDist = PLAYER.BODY_RADIUS * 2;
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= minDist || d < 1e-6) continue;
      // Airborne players only collide if they're at a similar height.
      if (Math.abs(a.z - b.z) > 2.5) continue;
      const overlap = minDist - d;
      const wa = b.weight / (a.weight + b.weight);
      const nx = dx / d;
      const ny = dy / d;
      a.x -= nx * overlap * wa;
      a.y -= ny * overlap * wa;
      b.x += nx * overlap * (1 - wa);
      b.y += ny * overlap * (1 - wa);
    }
  }
}
