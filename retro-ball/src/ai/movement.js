/** Steering helpers shared by all AI roles. */

/** Run toward `target`, easing in over `slowRadius` feet. */
export function moveTo(p, target, dt, { turbo = false, slowRadius = 2.5, speedScale = 1 } = {}) {
  const dx = target.x - p.x;
  const dy = target.y - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.35) {
    p.steer(0, 0, false, dt);
    return d;
  }
  const mag = Math.min(1, d / slowRadius);
  p.steer((dx / d) * mag, (dy / d) * mag, turbo && d > 6, dt, speedScale);
  return d;
}

export function stand(p, dt) {
  p.steer(0, 0, false, dt);
}

/** Face a point without moving (defenders square up to their man). */
export function face(p, target) {
  if (Math.abs(p.vx) < 2 && Math.abs(target.x - p.x) > 0.3) p.facing = Math.sign(target.x - p.x);
}

/**
 * Bend a path around bodies in the way (within 5 ft ahead, 2.6 ft either
 * side): ball handlers dribble around defenders instead of running into
 * them, and defenders getting back don't run through the ball.
 */
export function steerAround(p, obstacles, target) {
  const dx = target.x - p.x;
  const dy = target.y - p.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  for (const o of obstacles) {
    if (o === p) continue;
    const ox = o.x - p.x;
    const oy = o.y - p.y;
    const ahead = ox * ux + oy * uy;
    if (ahead < 0 || ahead > Math.min(5, len)) continue;
    const lateral = -ox * uy + oy * ux; // + = obstacle to the left of the path
    if (Math.abs(lateral) > 2.6) continue;
    const side = lateral > 0 ? -1 : 1;
    return { x: p.x + ux * 4 - uy * side * 3.5, y: p.y + uy * 4 + ux * side * 3.5 };
  }
  return target;
}
