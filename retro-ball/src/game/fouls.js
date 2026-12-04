import { COURT, PLAYER, RULES } from '../config/constants.js';
import { SLIDERS } from '../config/sliders.js';
import { distanceToRim } from '../physics/hoop.js';
import { inLastTwoMinutes } from './clock.js';

/**
 * Foul bookkeeping and body-contact fouls.
 *
 * Penalty (NBA): from a team's 5th foul of a period every defensive foul is
 * two free throws; in a period's last two minutes, a team's 2nd foul there
 * also triggers the penalty. Six personal fouls and you're out.
 */


/** Charge a personal foul. Returns what it triggers. */
export function recordFoul(match, player, { offensive = false } = {}) {
  player.stats.pf++;
  const team = player.team;
  // Offensive fouls count as personal fouls but not toward the team penalty.
  if (!offensive) {
    team.teamFouls++;
    if (inLastTwoMinutes(match)) team.lateFouls++;
  }
  if (player.stats.pf >= RULES.FOUL_OUT) {
    match.flash(`${player.name.toUpperCase()} HAS FOULED OUT`, 2.2);
    match.events.emit('foulOut', { player });
  }
  return { penalty: !offensive && inPenalty(team) };
}

export const inPenalty = (team) => team.teamFouls >= RULES.PENALTY_FOULS || team.lateFouls >= RULES.LATE_PENALTY_FOULS;

export const fouledOut = (p) => p.stats.pf >= RULES.FOUL_OUT;

/**
 * Body contact on a shooter in the air. A defender who comes down on (or
 * flies into) the shooter while he's off the floor fouls him — before the
 * release it rides with the shot, after it the shot is still a shooting foul.
 * Straight-up contests (verticality) don't close on the shooter, so they're clean.
 */
export function checkAirborneContact(match) {
  const { ball } = match;
  const shooter = ball.holder?.action?.type === 'shoot' ? ball.holder : ball.shot && !ball.shot.resolved ? ball.shot.shooter : null;
  if (!shooter || !shooter.isAirborne || shooter.team.index !== match.offense) return;
  const pending = ball.holder === shooter ? shooter.action : null;
  if (pending?.foulBy || ball.shot?.foul) return;
  // The referee judges each defender's contact once per shot.
  const judged = (pending ?? ball.shot).judged ??= new Set();
  for (const d of match.teams[1 - shooter.team.index].players) {
    if (judged.has(d)) continue;
    const dx = shooter.x - d.x;
    const dy = shooter.y - d.y;
    const dist = Math.hypot(dx, dy);
    if (dist > PLAYER.BODY_RADIUS * 2 + 0.05 || dist < 1e-3 || Math.abs(d.z - shooter.z) > 2.5) continue;
    judged.add(d);
    // Only the defender's own motion counts: a shooter who jumps into a set
    // defender hasn't been fouled (that's legal guarding position). Harder
    // contact is likelier to draw the whistle; marginal contact plays on.
    const closing = (d.vx * dx + d.vy * dy) / dist;
    // Real contact, not a brush: refs let incidental contact on a contest go.
    // A defender on the floor sliding into position is guarding, not fouling —
    // it takes running into the shooter.
    const threshold = d.isAirborne ? SLIDERS.fouls.AIRBORNE_CONTACT_SPEED : SLIDERS.fouls.GROUNDED_CONTACT_SPEED;
    if (!match.rng.chance(Math.min(0.8, Math.max(0, (closing - threshold) / 9)))) continue;
    if (pending) pending.foulBy = d;
    else if (ball.shot) ball.shot.foul = { by: d };
    match.events.emit('foulContact', { player: d, shooter, kind: 'airborne' });
    return;
  }
}

/**
 * Charge or block? Checked whenever the ball handler runs into a defender.
 * A defender who has established position (feet set, outside the
 * restricted area) draws a charge; one still sliding into the driver's path
 * is called for a blocking foul. Glancing contact at low speed plays on.
 */
export function checkDriveContact(match) {
  const handler = match.ball.holder;
  if (!handler || match.state !== 'live' || handler.isAirborne) return null;
  const action = handler.action?.type;
  if (action && action !== 'gather') return null;
  if (match.time < (match.contactCooldown ?? 0)) return null;

  for (const d of match.teams[1 - handler.team.index].players) {
    const dx = d.x - handler.x;
    const dy = d.y - handler.y;
    const dist = Math.hypot(dx, dy);
    if (dist > PLAYER.BODY_RADIUS * 2 + 0.08 || dist < 1e-3 || d.isAirborne) continue;
    const nx = dx / dist;
    const ny = dy / dist;
    const driveSpeed = handler.vx * nx + handler.vy * ny; // handler moving into the defender
    const slide = -(d.vx * nx + d.vy * ny); // defender moving into the handler
    if (driveSpeed + Math.max(0, slide) < 10) continue;
    // Block/charge is only a question when the defender is in front of the
    // driver, between him and the basket. Bumps from behind or the side play on.
    const rim = handler.team.attacking.rim;
    const toRim = Math.hypot(rim.x - handler.x, rim.y - handler.y) || 1;
    const inFront = (dx * (rim.x - handler.x) + dy * (rim.y - handler.y)) / (dist * toRim);
    if (inFront < 0.5) continue;
    match.contactCooldown = match.time + 0.6;

    // A charge needs a defender who is set, square in the driver's path, outside the restricted area.
    // Most contact on a drive is a bump that plays on; the whistle needs a
    // driver at speed running square into a set defender.
    const set = Math.hypot(d.vx, d.vy) < 1;
    const speed = Math.hypot(handler.vx, handler.vy) || 1;
    const headOn = driveSpeed / speed > 0.9;
    const inRestricted = distanceToRim(d, d.team.defending) < COURT.RESTRICTED_RADIUS;
    const F = SLIDERS.fouls;
    if (set && headOn && !inRestricted && driveSpeed > F.CHARGE_MIN_SPEED && match.rng.chance(Math.min(F.CHARGE_MAX_CHANCE, (driveSpeed - F.CHARGE_MIN_SPEED + 1) / 8))) {
      return { kind: 'charge', defender: d, handler };
    }
    // Defender still moving into the driver at contact: blocking foul. Referees let
    // marginal contact go, so the call gets likelier the harder the collision.
    if (slide > 7 && driveSpeed > 3 && match.rng.chance(Math.min(0.75, (slide - 6) / 8))) {
      return { kind: 'block', defender: d, handler, shooting: action === 'gather' };
    }
  }
  return null;
}
