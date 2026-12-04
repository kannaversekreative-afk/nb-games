import { COURT, PHYSICS, PLAYER } from '../config/constants.js';
import { SLIDERS } from '../config/sliders.js';
import { approach, clamp } from '../core/math.js';
import { badge, badgesFor } from '../players/badges.js';
import { emptyLine } from '../players/stats.js';

/**
 * A player on the floor: body physics, ratings and derived measurements.
 * Built from league player data (players/generate.js). Behaviour lives in
 * game/actions.js and decision making in ai/, so this stays a physical body.
 */
export class Player {
  constructor(data, team, slot) {
    this.data = data;
    this.id = data.id;
    this.name = `${data.first} ${data.last}`;
    this.lastName = data.last;
    this.number = data.number;
    this.position = data.pos;
    this.height = data.height / 12;
    this.bodyWeight = data.weight;
    this.ratings = data.ratings;
    this.tendencies = data.tendencies;
    this.look = data.look;
    this.team = team;
    this.slot = slot;

    this.armLength = this.height * PLAYER.ARM_RATIO;
    this.standingReach = this.height * PLAYER.SHOULDER_RATIO + this.armLength;
    // Collision mass: heavier, stronger players move less when bodies meet.
    this.weight = this.bodyWeight * (0.75 + this.ratings.strength / 200);
    this.leap = PLAYER.BASE_LEAP + PLAYER.LEAP_RANGE * (this.ratings.vertical / 100);
    this.topSpeed = PLAYER.BASE_SPEED + PLAYER.SPEED_RANGE * (this.ratings.speed / 100);
    /** 2K-style badges earned from these ratings: { id: tier }. */
    this.badges = badgesFor(this.ratings);
    /** Share of top speed kept while dribbling (2K's Speed With Ball). */
    const M = SLIDERS.movement;
    this.speedWithBall = Math.min(0.99, M.SPEED_WITH_BALL_BASE + M.SPEED_WITH_BALL_HANDLE * (this.ratings.handle / 100) + badge(this, 'pace'));
    /** Share of top speed while sliding in a defensive stance (lateral quickness). */
    this.slideSpeed = M.SLIDE_BASE + M.SLIDE_PERIMD * (this.ratings.perimD / 100);
    /** Read by the contest model (physics/shot.js): the Challenger badge. */
    this.contestBoost = badge(this, 'challenger');

    this.x = 0; this.y = 0; this.z = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.facing = 1;
    this.action = null;
    this.stamina = 1;
    this.stealCooldown = 0;
    this.plantCooldown = 0;
    /** Set by applyMomentum on a hard plant or cut at speed (the match turns it into a squeak). */
    this.planted = false;
    /** Shooting/finishing heat, 0 (ice cold) – 1 (takeover). See game/heat.js. */
    this.heat = 0.4;
    /** Dribble-move fatigue: chaining moves without a breather makes the next one slower. */
    this.moveFatigue = 0;
    this.runCycle = 0;
    this.humanControlled = false;
    /** Set every tick by the match: is this player holding the ball? */
    this.withBall = false;
    this.turbo = false;
    this.onCourt = false;
    this.stats = emptyLine();
    /** Scratch memory for the AI (target spot, timers...). */
    this.brain = { decisionTimer: 0, reactTimer: -1, cutTimer: 0 };
  }

  get isAirborne() {
    return this.z > 0 || this.vz > 0;
  }

  /** Can't steer while locked into an animation (shooting, landing...). */
  get isLocked() {
    return this.isAirborne || (this.action !== null && this.action.locksMovement);
  }

  get leapVelocity() {
    return Math.sqrt(2 * PHYSICS.GRAVITY * this.leap);
  }

  /** 0 while fresh; climbs to 1 as stamina runs out below 60%. */
  get fatigue() {
    return clamp((0.6 - this.stamina) / 0.6, 0, 1);
  }

  place(x, y) {
    this.x = x; this.y = y; this.z = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.action = null;
  }

  /**
   * Steer toward an input direction (unit-ish vector, magnitude ≤ 1).
   * Acceleration is finite, so cuts and stops have real momentum.
   */
  steer(mx, my, turbo, dt, speedScale = 1) {
    if (this.isLocked) return;
    const mag = Math.min(1, Math.hypot(mx, my));
    const sprinting = turbo && this.stamina > 0.05 && mag > 0.1;
    this.turbo = sprinting;
    const M = SLIDERS.movement;
    const max =
      this.topSpeed *
      (sprinting ? M.TURBO_MULTIPLIER : 1) *
      (this.withBall ? this.speedWithBall : 1) *
      (M.TIRED_SPEED_FLOOR + (1 - M.TIRED_SPEED_FLOOR) * this.stamina) *
      speedScale;
    this.applyMomentum(mx, my, mag, max, dt);
    if (Math.abs(this.vx) > 0.5) this.facing = Math.sign(this.vx);
  }

  /**
   * Weighted movement. Velocity is split into the part along where you
   * want to go and the part across it:
   *   - along: a burst of a first step from a standstill, then a steadier
   *     drive up to top speed (quicker players get there faster)
   *   - across: shed at the shoes' grip, so a hard cut curves instead of
   *     teleporting, and a full reversal at speed has to plant first
   *   - no input: brake to a stop with a little slide
   * A hard plant at speed squeaks (`this.planted` is read by the match).
   */
  applyMomentum(mx, my, mag, max, dt) {
    const M = SLIDERS.movement;
    const quick = 0.85 + this.ratings.speed / 330;
    if (mag <= 0.05) {
      const speed = Math.hypot(this.vx, this.vy);
      if (speed < 1e-3) return;
      const next = Math.max(0, speed - M.BRAKE * quick * dt);
      this.vx *= next / speed;
      this.vy *= next / speed;
      return;
    }
    const ux = mx / mag;
    const uy = my / mag;
    const want = max * mag;
    let along = this.vx * ux + this.vy * uy;
    let px = this.vx - along * ux;
    let py = this.vy - along * uy;
    // Reversing: brake hard first (that's the plant).
    if (along < -2 && Math.hypot(this.vx, this.vy) > this.topSpeed * 0.55 && this.plantCooldown <= 0) {
      this.planted = true;
      this.plantCooldown = 0.45;
    }
    const accel = along < 0 ? M.BRAKE * quick : along < M.FIRST_STEP_SPEED ? M.FIRST_STEP_ACCEL * quick : M.ACCEL * quick;
    along = approach(along, want, accel * dt);
    const perp = Math.hypot(px, py);
    if (perp > 1e-4) {
      const shed = Math.min(perp, M.GRIP * quick * dt);
      px -= (px / perp) * shed;
      py -= (py / perp) * shed;
      if (perp > this.topSpeed * 0.6 && this.plantCooldown <= 0) {
        this.planted = true;
        this.plantCooldown = 0.45;
      }
    }
    this.vx = along * ux + px;
    this.vy = along * uy + py;
  }

  /**
   * Leave the floor. `aimError` (feet) is how far off his reaching hand
   * will be on this jump — the caller derives it from his block rating.
   */
  jump(verticalFraction = 1, aimError = null) {
    this.vz = this.leapVelocity * verticalFraction;
    this.z = 0.03;
    this.handError = aimError;
  }

  /** Integrate body physics. Returns true on the frame the player lands. */
  integrate(dt) {
    let landed = false;
    if (this.isAirborne) {
      this.vz -= PHYSICS.GRAVITY * dt;
      this.z += this.vz * dt;
      if (this.z <= 0) {
        this.z = 0;
        this.vz = 0;
        landed = true;
        this.vx *= 0.3;
        this.vy *= 0.3;
      }
    } else if (this.action?.locksMovement) {
      this.vx = approach(this.vx, 0, PLAYER.ACCELERATION * 1.4 * dt);
      this.vy = approach(this.vy, 0, PLAYER.ACCELERATION * 1.4 * dt);
    }
    // Players may step out of bounds (an inbounder has to); the arena walls stop them.
    this.x = clamp(this.x + this.vx * dt, -COURT.APRON, COURT.LENGTH + COURT.APRON);
    this.y = clamp(this.y + this.vy * dt, -COURT.APRON, COURT.WIDTH + COURT.APRON);

    const speed = Math.hypot(this.vx, this.vy);
    this.runCycle += speed * dt * 0.55;
    this.sprinting = this.turbo && speed > 2;
    if (this.stealCooldown > 0) this.stealCooldown -= dt;
    if (this.plantCooldown > 0) this.plantCooldown -= dt;
    if (this.moveFatigue > 0) this.moveFatigue = Math.max(0, this.moveFatigue - dt * 0.55);
    return landed;
  }
}
