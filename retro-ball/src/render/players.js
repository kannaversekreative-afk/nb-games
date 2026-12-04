import { reachingHand } from '../physics/contact.js';
import { ACCESSORY_COLORS, FACIAL_HAIR, HAIR_COLORS, HAIR_STYLES, SKIN_TONES } from '../players/appearance.js';
import { FONT, luminance, shade } from './palette.js';
import { project } from './view.js';

/**
 * Athletes.
 *
 * Each player is a 3D skeleton — feet, knees, hips, chest, shoulders,
 * elbows, hands, head — posed every frame from what his body is doing, then
 * projected through the broadcast camera and drawn as shaded, outlined
 * limbs, a jersey with his number, shorts, shoes and his own hair and look.
 *
 * Animation is procedural and blended: every pose value (crouch, lean,
 * stride, knee lift, arm spread, heading) eases toward its target instead
 * of snapping, so cuts, plants, gathers and landings flow into each other.
 * Hands go to the SAME points the contact system uses (arms are solved
 * with two-bone IK), so a block that looks like a block is one.
 *
 * Frame order (renderer.js): updatePlayerPose for everyone → reflections
 * → shadows → depth-sorted drawPlayer.
 */

// ─── Look: saved indices → paint ───────────────────────────────────────────

const lookCache = new WeakMap();

export function resolveLook(look = {}) {
  let r = lookCache.get(look);
  if (r) return r;
  const skin = SKIN_TONES[look.skin] ?? SKIN_TONES[3];
  r = {
    skin,
    skinShade: shade(skin, -0.14),
    skinLight: shade(skin, 0.08),
    hair: HAIR_COLORS[look.hair] ?? HAIR_COLORS[0],
    hairStyle: HAIR_STYLES[look.hairStyle] ?? 'short',
    facial: FACIAL_HAIR[look.facialHair] ?? 'none',
    headband: look.headband >= 0 ? ACCESSORY_COLORS[look.headband] : null,
    sleeve: look.sleeve ?? 'none',
    sleeveColor: ACCESSORY_COLORS[look.sleeveColor] ?? ACCESSORY_COLORS[0],
    shoes: ACCESSORY_COLORS[look.shoes] ?? ACCESSORY_COLORS[1],
    highSocks: look.socks === 'high',
  };
  lookCache.set(look, r);
  return r;
}

/** 0 = lean, 3 = heavy — from pounds per inch of height. */
export function buildOf(p) {
  const perInch = p.bodyWeight / (p.height * 12);
  if (perInch < 2.55) return 0;
  if (perInch < 2.85) return 1;
  if (perInch < 3.1) return 2;
  return 3;
}

/**
 * Uniforms: home wears its primary; the road team wears its primary too
 * unless the colours clash, in which case it switches to its light alternate.
 */
export function kitsFor(home, away) {
  const dist = (a, b) => {
    const pa = parseInt(a.slice(1), 16);
    const pb = parseInt(b.slice(1), 16);
    return Math.abs((pa >> 16) - (pb >> 16)) + Math.abs(((pa >> 8) & 255) - ((pb >> 8) & 255)) + Math.abs((pa & 255) - (pb & 255));
  };
  const homeKit = { jersey: home.colors.primary, trim: home.colors.trim, number: home.colors.secondary };
  const clash = dist(home.colors.primary, away.colors.primary) < 160;
  const awayKit = clash
    ? { jersey: away.colors.secondary, trim: away.colors.primary, number: away.colors.primary }
    : { jersey: away.colors.primary, trim: away.colors.trim, number: away.colors.secondary };
  return [homeKit, awayKit];
}

// ─── Pose ──────────────────────────────────────────────────────────────────

/**
 * The pose the body is going for right now (targets; the renderer blends
 * toward them). Pure, so it can be tested.
 */
export function poseOf(p, match) {
  const a = p.action;
  const speed = Math.hypot(p.vx, p.vy);
  const pose = { name: 'stand', crouch: 0.02, stride: Math.min(1, speed / 14), spread: 0, kneeL: 0, kneeR: 0, armsOut: 0, lean: 0 };
  if (a?.type === 'stumble') return Object.assign(pose, { name: 'stumble', crouch: 0.2, lean: -0.5, spread: 0.6, stride: 0 });
  if (p.isAirborne) {
    const shot = a?.type === 'shoot' ? a.shotType : null;
    pose.stride = 0;
    if (shot === 'layup') Object.assign(pose, { name: 'layup', kneeR: 0.95, kneeL: 0.1, lean: 0.12 });
    else if (shot === 'dunk') Object.assign(pose, { name: 'dunk', kneeL: 0.75, kneeR: 0.75, lean: 0.15 });
    else if (shot === 'jumper' || shot === 'freeThrow') Object.assign(pose, { name: 'jumper', kneeL: 0.12, kneeR: 0.12 });
    else if (a?.type === 'block') Object.assign(pose, { name: 'block', kneeL: 0.3, kneeR: 0.1 });
    else Object.assign(pose, { name: 'jump', kneeL: 0.3, kneeR: 0.3 });
    return pose;
  }
  if (a?.type === 'gather') return Object.assign(pose, { name: 'gather', crouch: a.shotType === 'jumper' ? 0.1 : 0.13, stride: 0.2, lean: 0.12 });
  if (a?.type === 'pumpfake') return Object.assign(pose, { name: 'pumpfake', crouch: 0.03, stride: 0 });
  if (a?.type === 'land') return Object.assign(pose, { name: 'land', crouch: 0.13, spread: 0.35, stride: 0 });
  if (a?.type === 'move') {
    const lean = a.kind === 'stepback' ? -0.3 : a.kind === 'hesi' ? -0.05 : 0.25;
    return Object.assign(pose, { name: 'move', crouch: 0.11, spread: 0.45, lean, stride: Math.min(1, speed / 12) });
  }
  if (a?.type === 'steal') return Object.assign(pose, { name: 'steal', crouch: 0.1, lean: 0.35, spread: 0.3 });
  if (a?.type === 'pass') return Object.assign(pose, { name: 'pass', crouch: 0.05, lean: 0.15 });
  if (speed > 1.5) {
    pose.name = p.sprinting ? 'sprint' : 'run';
    pose.lean = p.sprinting ? 0.22 : 0.1;
    pose.crouch = 0.04;
  }
  // Ball handler sizing up: low and wide with the ball.
  if (match.ball.holder === p && speed < 6 && match.state === 'live') Object.assign(pose, { crouch: 0.08, spread: 0.25, lean: 0.12 });
  // Defensive stance: guarding with the ball live, knees bent, hands active.
  const handler = match.ball.holder;
  const defending = match.state === 'live' && handler && handler.team !== p.team;
  if (defending && speed < p.topSpeed * 0.8) {
    const d = Math.hypot(handler.x - p.x, handler.y - p.y);
    if (d < 12) Object.assign(pose, { name: 'stance', crouch: 0.13, spread: 0.65, armsOut: d < 6 ? 1 : 0.6, lean: 0.12, stride: pose.stride * 0.6 });
  }
  return pose;
}

/**
 * Where each hand wants to be in world space (null = the arm does its own thing).
 * Mirrors the contact system: a reaching hand is reachingHand().
 */
function handTargets(p, match) {
  const { ball } = match;
  const a = p.action;
  let one = null;
  let two = null;
  if (ball.holder === p) {
    const hold = !a || a.type === 'land' || a.type === 'steal' || a.type === 'move';
    if (hold) {
      one = { x: ball.x, y: ball.y, z: Math.max(ball.z + 0.4, p.z + p.height * 0.3) };
    } else {
      one = { x: ball.x - 0.25, y: ball.y + 0.15, z: ball.z - 0.05 };
      two = { x: ball.x + 0.25, y: ball.y - 0.15, z: ball.z - 0.05 };
    }
  } else if (a?.type === 'block' || (p.isAirborne && ball.state !== 'held')) {
    one = reachingHand(p, ball);
    two = a?.type === 'block' ? { x: p.x + (one.x - p.x) * 0.3, y: p.y + (one.y - p.y) * 0.3, z: p.z + p.standingReach - 0.2 } : null;
  } else if (a?.type === 'steal') {
    one = reachingHand(p, ball);
  } else if (ball.pass?.to === p && ball.state === 'flight') {
    one = reachingHand(p, ball);
    two = { x: one.x, y: one.y - 0.5, z: one.z };
  }
  return { one, two };
}

// ─── Per-player animation state ────────────────────────────────────────────

const states = new WeakMap();

function stateFor(p) {
  let s = states.get(p);
  if (!s) {
    s = { heading: p.facing >= 0 ? 0 : Math.PI, crouch: 0, spread: 0, stride: 0, kneeL: 0, kneeR: 0, armsOut: 0, lean: 0, side: 0, phase: 0, pvx: 0, pvy: 0, celebrate: 0, spin: 0 };
    states.set(p, s);
  }
  return s;
}

const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Where the body should face. */
function headingTarget(p, match, s) {
  const { ball } = match;
  const a = p.action;
  const speed = Math.hypot(p.vx, p.vy);
  const rim = p.team.attacking.rim;
  if (a?.type === 'shoot' || a?.type === 'gather' || a?.type === 'pumpfake' || (match.state === 'freethrow' && ball.holder === p)) return Math.atan2(rim.y - p.y, rim.x - p.x);
  if (a?.type === 'pass' && a.target) return Math.atan2(a.target.y - p.y, a.target.x - p.x);
  const handler = ball.holder;
  if (handler && handler.team !== p.team && match.state === 'live') {
    const d = Math.hypot(handler.x - p.x, handler.y - p.y);
    if (d < 10 && speed < p.topSpeed * 0.85) return Math.atan2(handler.y - p.y, handler.x - p.x);
  }
  if (ball.holder === p && speed < 4) return Math.atan2(rim.y - p.y, rim.x - p.x);
  if (speed > 2.2) return Math.atan2(p.vy, p.vx);
  const target = ball.holder ?? ball;
  if (Math.hypot(target.x - p.x, target.y - p.y) > 0.5) return Math.atan2(target.y - p.y, target.x - p.x);
  return s.heading;
}

/** Ease every pose value toward this frame's targets. Call once per frame per player. */
export function updatePlayerPose(p, match, dt) {
  const s = stateFor(p);
  const pose = poseOf(p, match);
  s.pose = pose;
  if (dt <= 0) return s;
  const speed = Math.hypot(p.vx, p.vy);
  // Turn rate: quick at a standstill, momentum-bound at speed.
  const target = headingTarget(p, match, s);
  const turn = (p.isAirborne ? 5 : speed > 10 ? 9 : 16) * dt;
  const d = angleDiff(s.heading, target);
  s.heading += Math.sign(d) * Math.min(Math.abs(d), Math.abs(d) * turn + 0.02);
  // Spin move: an extra full turn through the move.
  // (action.dir is the burst vector; the spin turns toward the hand the ball goes to.)
  if (p.action?.type === 'move' && p.action.kind === 'spin') s.spin = Math.min(1, p.action.t / p.action.duration) * Math.PI * 2 * (p.action.toSide >= 0 ? 1 : -1);
  else s.spin *= Math.max(0, 1 - dt * 12);
  // Acceleration → lean (plant and drive).
  const ax = (p.vx - s.pvx) / dt;
  const ay = (p.vy - s.pvy) / dt;
  s.pvx = p.vx;
  s.pvy = p.vy;
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  const along = (ax * fx + ay * fy) / 140;
  const across = (-ax * fy + ay * fx) / 160;
  const blend = (cur, tgt, rate) => cur + (tgt - cur) * Math.min(1, dt * rate);
  s.crouch = blend(s.crouch, pose.crouch, pose.name === 'land' || pose.name === 'gather' ? 22 : 10);
  s.spread = blend(s.spread, pose.spread, 9);
  s.stride = blend(s.stride, pose.stride, 8);
  s.kneeL = blend(s.kneeL, pose.kneeL, 14);
  s.kneeR = blend(s.kneeR, pose.kneeR, 14);
  s.armsOut = blend(s.armsOut, pose.armsOut, 8);
  s.lean = blend(s.lean, Math.max(-0.5, Math.min(0.55, pose.lean + along)), 9);
  s.side = blend(s.side, Math.max(-0.35, Math.min(0.35, across)), 8);
  s.phase += dt * (speed > 0.6 ? 1.9 + speed * 0.42 : 0);
  // Never let one bad frame (a NaN from a degenerate vector) poison the pose for good.
  for (const key of ['heading', 'spin', 'lean', 'side', 'crouch', 'spread', 'stride', 'kneeL', 'kneeR', 'armsOut', 'phase']) {
    if (!Number.isFinite(s[key])) s[key] = key === 'heading' ? (p.facing >= 0 ? 0 : Math.PI) : 0;
  }
  s.celebrate = Math.max(0, s.celebrate - dt);
  return s;
}

/** A scorer pumps his fist for a moment (renderer calls this on a make). */
export function celebrate(p) {
  stateFor(p).celebrate = 1.2;
}

// ─── Skeleton ──────────────────────────────────────────────────────────────

/** Two-bone IK: elbow/knee position for root→target with segment lengths and a bend hint. */
function ik(root, target, l1, l2, hint) {
  let dx = target.x - root.x;
  let dy = target.y - root.y;
  let dz = target.z - root.z;
  let d = Math.hypot(dx, dy, dz) || 1e-6;
  const ux = dx / d;
  const uy = dy / d;
  const uz = dz / d;
  const maxD = (l1 + l2) * 0.999;
  const minD = Math.abs(l1 - l2) + 0.01;
  const end = { x: target.x, y: target.y, z: target.z };
  if (d > maxD) {
    d = maxD;
    end.x = root.x + ux * d;
    end.y = root.y + uy * d;
    end.z = root.z + uz * d;
  } else if (d < minD) d = minD;
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // Bend direction: hint with the root→target component removed.
  const dot = hint.x * ux + hint.y * uy + hint.z * uz;
  let wx = hint.x - dot * ux;
  let wy = hint.y - dot * uy;
  let wz = hint.z - dot * uz;
  const wl = Math.hypot(wx, wy, wz) || 1;
  wx /= wl;
  wy /= wl;
  wz /= wl;
  return { mid: { x: root.x + ux * a + wx * h, y: root.y + uy * a + wy * h, z: root.z + uz * a + wz * h }, end };
}

/** Build the world-space skeleton for this frame. */
function skeleton(p, match, s) {
  const h = p.height;
  const build = buildOf(p);
  const heading = s.heading + s.spin;
  const f = { x: Math.cos(heading), y: Math.sin(heading) };
  const side = { x: -f.y, y: f.x }; // the player's left
  const pose = s.pose;
  const at = (base, fw, sd, z) => ({ x: base.x + f.x * fw + side.x * sd, y: base.y + f.y * fw + side.y * sd, z });
  const ground = { x: p.x, y: p.y };
  const speed = Math.hypot(p.vx, p.vy);
  const air = p.isAirborne;
  const bob = !air && speed > 1 ? Math.abs(Math.sin(s.phase)) * 0.025 * h * s.stride : Math.sin(match.time * 2.2 + p.slot) * 0.004 * h;

  // Pelvis and spine.
  const hipZ = p.z + h * (0.53 - s.crouch) + bob;
  const lean = s.lean;
  const pelvis = at(ground, -lean * 0.05 * h, 0, hipZ);
  const torsoLen = h * 0.3;
  const chest = { x: pelvis.x + f.x * Math.sin(lean) * torsoLen + side.x * s.side * torsoLen * 0.4, y: pelvis.y + f.y * Math.sin(lean) * torsoLen + side.y * s.side * torsoLen * 0.4, z: pelvis.z + Math.cos(lean) * torsoLen };
  const shW = h * (0.118 + build * 0.01);
  const hipW = h * (0.075 + build * 0.007);
  const shoulderL = at(chest, 0, shW, chest.z);
  const shoulderR = at(chest, 0, -shW, chest.z);
  const hipL = at(pelvis, 0, hipW, pelvis.z);
  const hipR = at(pelvis, 0, -hipW, pelvis.z);
  const neck = { x: chest.x + f.x * 0.01 * h, y: chest.y + f.y * 0.01 * h, z: chest.z + 0.035 * h };
  const headR = h * 0.071;
  const head = { x: neck.x + f.x * (Math.sin(lean) * 0.04 * h), y: neck.y + f.y * (Math.sin(lean) * 0.04 * h), z: neck.z + headR * 1.1 };

  // Legs.
  const thigh = h * 0.255;
  const shin = h * 0.255;
  const legs = {};
  for (const [name, sign, knee] of [['L', 1, s.kneeL], ['R', -1, s.kneeR]]) {
    const hip = sign > 0 ? hipL : hipR;
    let foot;
    if (air) {
      // Hanging below the hips; a raised knee pulls the foot up and forward.
      const lift = knee * thigh * 0.95;
      foot = at(hip, knee * thigh * 0.55 + 0.04 * h, sign * hipW * 0.4, hip.z - (thigh + shin) * 0.94 + lift);
    } else {
      const phase = s.phase + (sign > 0 ? 0 : Math.PI);
      const stride = s.stride * h * (p.sprinting ? 0.21 : 0.17);
      const fw = Math.sin(phase) * stride;
      const lift = Math.max(0, Math.cos(phase)) * s.stride * h * 0.09;
      const wide = hipW * 0.9 + s.spread * h * 0.11;
      const stagger = pose.name === 'stance' ? sign * 0.04 * h : 0;
      foot = at(ground, fw + stagger, sign * wide, p.z + 0.06 * h + lift);
    }
    const kneeHint = { x: f.x, y: f.y, z: 0.25 };
    const solved = ik(hip, foot, thigh, shin, kneeHint);
    legs[name] = { hip, knee: solved.mid, foot: solved.end };
  }

  // Arms.
  const upper = h * 0.185;
  const fore = h * 0.225;
  const targets = handTargets(p, match);
  const arms = {};
  const shoulders = { L: shoulderL, R: shoulderR };
  // Give a single target to the closer shoulder; two targets go one each.
  const dist = (sh, t) => Math.hypot(t.x - sh.x, t.y - sh.y);
  let tL = null;
  let tR = null;
  if (targets.one && targets.two) {
    if (dist(shoulderL, targets.one) + dist(shoulderR, targets.two) < dist(shoulderL, targets.two) + dist(shoulderR, targets.one)) {
      tL = targets.one;
      tR = targets.two;
    } else {
      tL = targets.two;
      tR = targets.one;
    }
  } else if (targets.one) {
    if (dist(shoulderL, targets.one) < dist(shoulderR, targets.one)) tL = targets.one;
    else tR = targets.one;
  }
  const swing = Math.sin(s.phase) * s.stride * (p.sprinting ? 0.9 : 0.6);
  for (const [name, sign] of [['L', 1], ['R', -1]]) {
    const sh = shoulders[name];
    let target = name === 'L' ? tL : tR;
    let hint = { x: -f.x * 0.6 + side.x * sign * 0.6, y: -f.y * 0.6 + side.y * sign * 0.6, z: -0.6 };
    if (!target) {
      const sw = sign > 0 ? -swing : swing;
      if (pose.name === 'stance' || s.armsOut > 0.05) {
        // Active hands: one up to contest the pass/shot, one low in the lane.
        const out = s.armsOut;
        target = at(sh, 0.25 * h * out, sign * 0.24 * h * out, sh.z - (sign > 0 ? -0.05 : 0.12) * h * out - (1 - out) * 0.33 * h);
        hint = { x: side.x * sign, y: side.y * sign, z: -0.4 };
      } else if (s.celebrate > 0 && sign < 0) {
        target = at(sh, 0.05 * h, -0.05 * h, sh.z + 0.34 * h);
        hint = { x: side.x * sign, y: side.y * sign, z: 0 };
      } else if (pose.name === 'stumble') {
        target = at(sh, -0.15 * h, sign * 0.2 * h, sh.z - 0.3 * h);
      } else if (pose.name === 'jump' || pose.name === 'block') {
        target = at(sh, 0.08 * h, sign * 0.08 * h, sh.z + 0.38 * h);
        hint = { x: side.x * sign, y: side.y * sign, z: 0 };
      } else {
        target = at(sh, sw * 0.17 * h, sign * 0.045 * h, sh.z - 0.37 * h + Math.abs(sw) * 0.06 * h);
      }
    } else if (target.z > sh.z + 0.1 * h) {
      hint = { x: side.x * sign * 0.8 - f.x * 0.2, y: side.y * sign * 0.8 - f.y * 0.2, z: -0.2 };
    }
    const solved = ik(sh, target, upper, fore, hint);
    arms[name] = { shoulder: sh, elbow: solved.mid, hand: solved.end };
  }

  return { f, side, pelvis, chest, neck, head, headR, shoulderL, shoulderR, hipL, hipR, legs, arms, build, h };
}

// ─── Drawing ───────────────────────────────────────────────────────────────

const P = (pt, camX, mirror) => {
  const r = project(pt.x, pt.y, mirror ? -pt.z : pt.z, camX);
  return { x: r.sx, y: r.sy, k: r.k };
};

function limb(ctx, a, b, width, color, outline, cap = 'round') {
  ctx.lineCap = cap;
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = width + 2.2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function highlight(ctx, a, b, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.6, width * 0.32);
  ctx.beginPath();
  ctx.moveTo(a.x - width * 0.18, a.y - width * 0.2);
  ctx.lineTo(b.x - width * 0.18, b.y - width * 0.2);
  ctx.stroke();
}

function hull(points) {
  const pts = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

function polygon(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

/**
 * Draw one player. `reflection` draws his mirror image in the hardwood
 * (cheaper: no outlines, no detail).
 */
export function drawPlayer(ctx, p, match, camX, opts = {}) {
  // A bad frame must never leave the canvas state dirty (a stuck low alpha
  // turns every later frame into a ghosted smear), so state is always restored.
  ctx.save();
  try {
    paintPlayer(ctx, p, match, camX, opts);
  } catch {
    stateFor(p).heading = p.facing >= 0 ? 0 : Math.PI;
    stateFor(p).spin = 0;
  } finally {
    ctx.restore();
  }
}

function paintPlayer(ctx, p, match, camX, { reflection = false } = {}) {
  const s = stateFor(p);
  if (!s.pose) updatePlayerPose(p, match, 0);
  if (!Number.isFinite(s.heading + s.spin)) {
    s.heading = p.facing >= 0 ? 0 : Math.PI;
    s.spin = 0;
  }
  const sk = skeleton(p, match, s);
  const look = resolveLook(p.look);
  const kit = p.team.kit ?? { jersey: p.team.colors.primary, trim: p.team.colors.trim, number: p.team.colors.secondary };
  const k = project(p.x, p.y, p.z + p.height * 0.5, camX).k;
  const out = reflection ? null : 'rgba(10,8,16,0.82)';
  const ft = (v) => v * k; // feet → px at this player's depth
  const M = reflection;
  ctx.save();
  if (reflection) ctx.globalAlpha = 0.17;

  const parts = [];
  const depth = (...pts) => pts.reduce((a, q) => a + q.y, 0) / pts.length;

  // Legs: shin + thigh + shoe, per side.
  for (const [name, sock] of [['L', 0], ['R', 1]]) {
    const L = sk.legs[name];
    parts.push({
      d: depth(L.knee, L.foot) - 0.01,
      draw: () => {
        const hip = P(L.hip, camX, M);
        const knee = P(L.knee, camX, M);
        const foot = P(L.foot, camX, M);
        limb(ctx, knee, foot, ft(0.3), look.skin, out);
        if (look.highSocks) limb(ctx, lerpPt(knee, foot, 0.5), foot, ft(0.31), '#f4f4f4', null);
        else limb(ctx, lerpPt(knee, foot, 0.84), foot, ft(0.31), '#f4f4f4', null);
        limb(ctx, hip, knee, ft(0.4), look.skin, out);
        if (!M) highlight(ctx, hip, knee, ft(0.4), look.skinLight);
        // Shorts cover most of the thigh.
        // Shorts leg: flat hem a little above the knee, a trim stripe at the hem.
        const top = { x: hip.x + (hip.x - knee.x) * 0.12, y: hip.y + (hip.y - knee.y) * 0.12 };
        const hem = lerpPt(hip, knee, 0.74);
        limb(ctx, top, hem, ft(0.55), kit.jersey, out, 'butt');
        if (!M) limb(ctx, lerpPt(hip, knee, 0.66), hem, ft(0.55), kit.trim, null, 'butt');
        drawShoe(ctx, L.foot, sk.f, look, camX, M, k, out);
        void sock;
      },
    });
  }
  // Torso: jersey hull over shoulders, chest and hips with some depth.
  parts.push({
    d: depth(sk.chest, sk.pelvis),
    draw: () => drawTorso(ctx, sk, kit, p, camX, M, k, out),
  });
  // Head.
  parts.push({
    d: sk.head.y + 0.02,
    draw: () => drawHead(ctx, sk, look, camX, M, k, out),
  });
  // Arms.
  for (const name of ['L', 'R']) {
    const A = sk.arms[name];
    const sleeve = (look.sleeve === 'near' && name === 'R') || (look.sleeve === 'far' && name === 'L');
    parts.push({
      d: depth(A.elbow, A.hand) + 0.015,
      draw: () => {
        const sh = P(A.shoulder, camX, M);
        const el = P(A.elbow, camX, M);
        const hd = P(A.hand, camX, M);
        limb(ctx, sh, el, ft(0.29), look.skin, out);
        if (!M) highlight(ctx, sh, el, ft(0.29), look.skinLight);
        // Jersey armhole cap over the shoulder.
        limb(ctx, sh, lerpPt(sh, el, 0.16), ft(0.32), kit.jersey, null);
        limb(ctx, el, hd, ft(0.23), sleeve ? look.sleeveColor : look.skin, out);
        if (!M) highlight(ctx, el, hd, ft(0.23), sleeve ? shade(look.sleeveColor, 0.12) : look.skinLight);
        ctx.fillStyle = look.skinShade;
        ctx.beginPath();
        ctx.arc(hd.x, hd.y, ft(0.15), 0, Math.PI * 2);
        ctx.fill();
      },
    });
  }
  parts.sort((a, b) => a.d - b.d);
  for (const part of parts) part.draw();
  ctx.restore();
}

const lerpPt = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function drawShoe(ctx, foot, f, look, camX, mirror, k, out) {
  const heel = P({ x: foot.x - f.x * 0.25, y: foot.y - f.y * 0.25, z: Math.max(0, foot.z - 0.05) }, camX, mirror);
  const toe = P({ x: foot.x + f.x * 0.55, y: foot.y + f.y * 0.55, z: Math.max(0, foot.z - 0.12) }, camX, mirror);
  limb(ctx, heel, toe, 0.36 * k, look.shoes, out);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = Math.max(0.6, 0.07 * k);
  ctx.beginPath();
  ctx.moveTo(heel.x, heel.y + 0.09 * k);
  ctx.lineTo(toe.x, toe.y + 0.09 * k);
  ctx.stroke();
}

function drawTorso(ctx, sk, kit, p, camX, mirror, k, out) {
  const { f, side, h } = sk;
  const thick = h * 0.085;
  const pts = [];
  const add = (pt, fw, sd = 0, dz = 0) => pts.push(P({ x: pt.x + f.x * fw + side.x * sd, y: pt.y + f.y * fw + side.y * sd, z: pt.z + dz }, camX, mirror));
  for (const fw of [-thick, thick]) {
    add(sk.shoulderL, fw * 0.8, 0, 0.02 * h);
    add(sk.shoulderR, fw * 0.8, 0, 0.02 * h);
    add(sk.hipL, fw, 0.015 * h, -0.02 * h);
    add(sk.hipR, fw, -0.015 * h, -0.02 * h);
    add(sk.chest, fw * 1.1, 0, -0.08 * h);
  }
  const shape = hull(pts);
  if (shape.length < 3) return;
  const top = Math.min(...shape.map((q) => q.y));
  const bottom = Math.max(...shape.map((q) => q.y));
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) return;
  polygon(ctx, shape);
  if (out) {
    ctx.strokeStyle = out;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  const g = ctx.createLinearGradient(0, top, 0, bottom);
  g.addColorStop(0, shade(kit.jersey, 0.1));
  g.addColorStop(0.6, kit.jersey);
  g.addColorStop(1, shade(kit.jersey, -0.14));
  ctx.fillStyle = g;
  ctx.fill();
  if (mirror) return;
  // Trim: neckline and side panels.
  const nL = P({ x: sk.neck.x + side.x * 0.05 * h, y: sk.neck.y + side.y * 0.05 * h, z: sk.neck.z - 0.025 * h }, camX, false);
  const nR = P({ x: sk.neck.x - side.x * 0.05 * h, y: sk.neck.y - side.y * 0.05 * h, z: sk.neck.z - 0.025 * h }, camX, false);
  const nM = P({ x: sk.neck.x + f.x * 0.045 * h, y: sk.neck.y + f.y * 0.045 * h, z: sk.neck.z - 0.06 * h }, camX, false);
  ctx.strokeStyle = kit.trim;
  ctx.lineWidth = Math.max(1, 0.06 * k);
  ctx.beginPath();
  ctx.moveTo(nL.x, nL.y);
  ctx.quadraticCurveTo(nM.x, nM.y + 0.03 * k, nR.x, nR.y);
  ctx.stroke();
  // Number on the chest (front) or back, printed on the jersey plane.
  const facing = f.y; // + toward the camera
  if (Math.abs(facing) > 0.28) {
    const c = P({ x: sk.chest.x + f.x * thick * Math.sign(facing), y: sk.chest.y + f.y * thick * Math.sign(facing), z: sk.chest.z - 0.11 * h }, camX, false);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(Math.abs(facing), 1);
    const size = (facing > 0 ? 0.62 : 0.85) * k;
    ctx.font = `800 ${size}px ${FONT.display}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ink = kit.number && Math.abs(luminance(kit.number) - luminance(kit.jersey)) > 0.25 ? kit.number : luminance(kit.jersey) > 0.55 ? '#111111' : '#ffffff';
    ctx.lineWidth = Math.max(1, size * 0.12);
    ctx.strokeStyle = kit.trim;
    ctx.strokeText(String(p.number), 0, 0);
    ctx.fillStyle = ink;
    ctx.fillText(String(p.number), 0, 0);
    ctx.restore();
  }
}

function drawHead(ctx, sk, look, camX, mirror, k, out) {
  const { f, side, headR } = sk;
  const c = P(sk.head, camX, mirror);
  const r = headR * k;
  const neckTop = P(sk.neck, camX, mirror);
  // Neck.
  ctx.strokeStyle = look.skinShade;
  ctx.lineCap = 'round';
  ctx.lineWidth = r * 1.05;
  ctx.beginPath();
  ctx.moveTo(neckTop.x, neckTop.y + r * 0.2);
  ctx.lineTo(c.x, c.y + r * 0.4);
  ctx.stroke();
  // Skull with a key light from above.
  if (out) {
    ctx.fillStyle = out;
    ctx.beginPath();
    ctx.arc(c.x, c.y, r + 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
  const g = ctx.createRadialGradient(c.x - r * 0.3, c.y - r * 0.4, r * 0.1, c.x, c.y, r * 1.1);
  g.addColorStop(0, look.skinLight);
  g.addColorStop(1, look.skinShade);
  ctx.fillStyle = mirror ? look.skin : g;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y, r * 0.92, r, 0, 0, Math.PI * 2);
  ctx.fill();
  if (mirror) return;
  // Which way the face points, on screen (+x right, toward camera = f.y > 0).
  const fx = f.x;
  const toward = f.y;
  // Nose / ear cue so you can read where he's looking.
  ctx.fillStyle = look.skinShade;
  ctx.beginPath();
  ctx.arc(c.x + fx * r * 0.82, c.y + r * 0.1, r * 0.2, 0, Math.PI * 2);
  ctx.fill();
  if (toward > 0.25) {
    ctx.fillStyle = 'rgba(20,14,10,0.85)';
    for (const sgn of [-1, 1]) {
      const ex = c.x + fx * r * 0.45 + side.x * sgn * r * 0.38 * toward;
      ctx.beginPath();
      ctx.arc(ex, c.y - r * 0.05, Math.max(0.6, r * 0.1), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  drawFacialHair(ctx, look, c, r, fx, toward);
  drawHair(ctx, look, c, r, fx, toward, f);
  if (look.headband) {
    ctx.strokeStyle = look.headband;
    ctx.lineWidth = r * 0.28;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y - r * 0.35, r * 0.95, r * 0.28, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawFacialHair(ctx, look, c, r, fx, toward) {
  if (look.facial === 'none') return;
  const alpha = look.facial === 'stubble' ? 0.35 : 0.9;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = look.hair;
  ctx.beginPath();
  if (look.facial === 'mustache') {
    ctx.ellipse(c.x + fx * r * 0.55, c.y + r * 0.35, r * 0.35 * Math.max(0.4, toward + 0.4), r * 0.1, 0, 0, Math.PI * 2);
  } else if (look.facial === 'goatee') {
    ctx.ellipse(c.x + fx * r * 0.55, c.y + r * 0.62, r * 0.25, r * 0.22, 0, 0, Math.PI * 2);
  } else {
    // Beard: lower half of the face.
    const full = look.facial === 'fullBeard' ? 1.08 : 0.98;
    ctx.ellipse(c.x + fx * r * 0.2, c.y + r * 0.2, r * full * 0.92, r * full * 0.85, 0, 0.1, Math.PI - 0.1);
  }
  ctx.fill();
  ctx.restore();
}

function drawHair(ctx, look, c, r, fx, toward, f) {
  const style = look.hairStyle;
  if (style === 'bald') {
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.ellipse(c.x - r * 0.25, c.y - r * 0.55, r * 0.35, r * 0.18, -0.4, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const hair = look.hair;
  ctx.fillStyle = hair;
  ctx.strokeStyle = hair;
  // Hairline drops toward the back of the head (away from the face).
  const back = -fx;
  switch (style) {
    case 'buzz':
      ctx.globalAlpha = 0.75;
      ctx.beginPath();
      ctx.ellipse(c.x + back * r * 0.1, c.y - r * 0.3, r * 0.93, r * 0.72, 0, Math.PI, 0);
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    case 'afro':
      ctx.beginPath();
      ctx.arc(c.x + back * r * 0.15, c.y - r * 0.45, r * 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.arc(c.x - r * 0.4, c.y - r * 1.0, r * 0.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'flatTop':
      ctx.fillRect(c.x - r * 0.95, c.y - r * 1.5, r * 1.9, r * 1.05);
      break;
    case 'dreads':
    case 'braids':
    case 'long': {
      ctx.beginPath();
      ctx.ellipse(c.x + back * r * 0.12, c.y - r * 0.3, r * 1.02, r * 0.85, 0, Math.PI * 0.95, Math.PI * 2.05);
      ctx.fill();
      ctx.lineCap = 'round';
      ctx.lineWidth = style === 'long' ? r * 0.55 : r * 0.24;
      const n = style === 'long' ? 2 : 4;
      for (let i = 0; i < n; i++) {
        const ox = c.x + back * r * (0.3 + i * 0.18) + (i - n / 2) * r * 0.2 * Math.abs(toward);
        ctx.beginPath();
        ctx.moveTo(ox, c.y - r * 0.2);
        ctx.lineTo(ox + back * r * 0.2, c.y + r * (style === 'braids' ? 0.9 : 1.4));
        ctx.stroke();
      }
      break;
    }
    case 'mohawk':
      ctx.beginPath();
      ctx.ellipse(c.x + back * r * 0.05, c.y - r * 0.85, r * (0.25 + 0.6 * Math.abs(fx)), r * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'bun':
      ctx.beginPath();
      ctx.ellipse(c.x + back * r * 0.1, c.y - r * 0.3, r * 0.98, r * 0.75, 0, Math.PI, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(c.x + back * r * 0.7 - f.x * 0, c.y - r * 0.85, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'curly':
      for (let i = 0; i < 7; i++) {
        const a = Math.PI + (i / 6) * Math.PI;
        ctx.beginPath();
        ctx.arc(c.x + Math.cos(a) * r * 0.8 + back * r * 0.1, c.y - r * 0.25 + Math.sin(a) * r * 0.8, r * 0.36, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    default:
      // short / part
      ctx.beginPath();
      ctx.ellipse(c.x + back * r * 0.12, c.y - r * 0.32, r * 0.98, r * 0.78, 0, Math.PI * 0.98, Math.PI * 2.02);
      ctx.fill();
      if (style === 'part') {
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = Math.max(0.6, r * 0.08);
        ctx.beginPath();
        ctx.moveTo(c.x - r * 0.3, c.y - r * 1.05);
        ctx.lineTo(c.x - r * 0.1, c.y - r * 0.55);
        ctx.stroke();
      }
  }
}

/** Soft contact shadow under a player (shrinks and fades as he rises). */
export function drawShadow(ctx, p, camX) {
  const s = project(p.x, p.y, 0, camX);
  const lift = Math.min(1, p.z / 4);
  const rx = (1.25 + p.height * 0.05) * s.k * (1 - lift * 0.3);
  ctx.save();
  ctx.globalAlpha = 0.55 * (1 - lift * 0.6);
  const g = ctx.createRadialGradient(s.sx, s.sy, 0, s.sx, s.sy, rx);
  g.addColorStop(0, 'rgba(8,4,2,0.85)');
  g.addColorStop(0.6, 'rgba(8,4,2,0.35)');
  g.addColorStop(1, 'rgba(8,4,2,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(s.sx, s.sy, rx, rx * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Heading the renderer is using for a player (overlays use it for the contest arc). */
export function headingOf(p) {
  return stateFor(p).heading;
}
