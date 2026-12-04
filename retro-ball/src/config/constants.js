/**
 * World constants. Units are FEET and SECONDS throughout the simulation.
 *
 * Coordinate system:
 *   x — along the court, baseline (0) to baseline (94)
 *   y — across the court, far sideline (0) to near sideline (50)
 *   z — height above the floor
 *
 * Dimensions follow regulation pro measurements so the physics behaves
 * like the real thing (a 9.4" ball through an 18" rim, 10 ft high).
 */

export const PHYSICS = Object.freeze({
  GRAVITY: 32.2,
  /** Fixed simulation step (120 Hz). */
  SIM_STEP: 1 / 120,
  /** Ball sub-steps per sim step, so rim contacts never tunnel. */
  BALL_SUBSTEPS: 4,
});

export const COURT = Object.freeze({
  LENGTH: 94,
  WIDTH: 50,
  MID_X: 47,
  MID_Y: 25,
  THREE_RADIUS: 23.75,
  /** Corner three is 22 ft from the rim, measured across the court. */
  CORNER_THREE_OFFSET: 22,
  /** Corner straightaway runs 14 ft out from the baseline. */
  CORNER_THREE_LENGTH: 14,
  LANE_HALF_WIDTH: 8,
  FT_LINE_FROM_BOARD: 15,
  CENTER_CIRCLE_RADIUS: 6,
  RESTRICTED_RADIUS: 4,
  /** Floor space outside the lines that players can step onto. */
  APRON: 3.5,
});

export const HOOP = Object.freeze({
  RIM_HEIGHT: 10,
  /** Inner radius of an 18" rim. */
  RIM_RADIUS: 0.75,
  /** Radius of the rim's steel tube (5/8"). */
  RIM_TUBE_RADIUS: 0.026,
  RIM_FROM_BASELINE: 5.25,
  BOARD_FROM_BASELINE: 4,
  BOARD_HALF_WIDTH: 3,
  BOARD_BOTTOM: 9.5,
  BOARD_TOP: 13,
});

export const BALL = Object.freeze({
  RADIUS: 0.39,
  FLOOR_RESTITUTION: 0.76,
  RIM_RESTITUTION: 0.56,
  BOARD_RESTITUTION: 0.62,
  /** Fraction of tangential speed lost per rim contact. */
  RIM_FRICTION: 0.1,
  /** Rolling deceleration on the floor (ft/s²). */
  ROLL_FRICTION: 4,
  /** Velocity kept per second while dropping through the net. */
  NET_DAMPING: 0.02,
  NET_TIME: 0.3,
});

export const PLAYER = Object.freeze({
  BODY_RADIUS: 1.0,
  ACCELERATION: 55,
  BASE_SPEED: 12.5,
  SPEED_RANGE: 6,
  /** Vertical leap range in feet (rating 0 → 100). */
  BASE_LEAP: 2.0,
  LEAP_RANGE: 1.7,
  SHOULDER_RATIO: 0.82,
  ARM_RATIO: 0.45,
  HAND_RADIUS: 0.3,
  /** How close the ball must get to a reaching arm to be caught. */
  CATCH_RADIUS: 0.55,
  /** Sprinting burns energy this many times faster. */
  SPRINT_DRAIN_MULTIPLIER: 1.8,
  /**
   * Energy per second of NBA game time: on the floor a 70-stamina player
   * drops from fresh to tired (0.6) in about ten minutes; the bench recovers
   * him in about four.
   */
  ENERGY_DRAIN: 0.00066,
  ENERGY_RECOVER: 0.0017,
});

export const RULES = Object.freeze({
  SHOT_CLOCK: 24,
  OFFENSIVE_REBOUND_SHOT_CLOCK: 14,
  ASSIST_WINDOW: 3,
  /** Seconds the whistle holds play before the inbound is set up. */
  DEAD_BALL_TIME: 1.2,
  /** After a make the ball just has to drop through the net. */
  MADE_BASKET_PAUSE: 0.5,
  QUARTERS: 4,
  OVERTIME_NBA_SECONDS: 300,
  QUARTER_BREAK_TIME: 2.5,
  TIMEOUT_TIME: 2.5,
  TIMEOUTS_PER_GAME: 7,
  INBOUND_SECONDS: 5,
  BACKCOURT_SECONDS: 8,
  FOUL_OUT: 6,
  /** Team fouls in a period before every foul is free throws (NBA: the 5th). */
  PENALTY_FOULS: 5,
  /** In a period's last two minutes, a team's 2nd foul there is a penalty foul. */
  LATE_PENALTY_FOULS: 2,
});

/**
 * Shot-error model, tuned by `npm run calibrate` (tools/calibrate-shooting.mjs).
 * Spread is the standard deviation, in feet, of where the shot is aimed on
 * the rim plane. The ball then flies on a real ballistic arc and the rim and
 * backboard decide what happens — there is no hidden make/miss dice roll.
 */
export const SHOOTING = Object.freeze({
  BASE_SPREAD: 0.262,
  SPREAD_PER_FOOT: 0.005,
  SKILL_WORST: 1.45,
  SKILL_BEST: 0.8,
  /** Depth (long/short) error relative to lateral error. */
  LONG_RATIO: 1.25,
  /** Shooters aim a hair past centre — the forgiving side of the rim. */
  AIM_DEPTH_BIAS: 0.06,
  /**
   * Calibrated to NBA closest-defender tracking: wide-open threes (6+ ft)
   * fall at ~38.6%, tightly contested (2–4 ft) at ~33% — a mild effect on
   * jumpers, a much bigger one at the rim (rim protection).
   */
  CONTEST_PENALTY: 0.24,
  /** Finishers absorb contact better than jump shooters absorb a hand in the face. */
  LAYUP_CONTEST_SCALE: 2.5,
  /**
   * Finishing at the rim is harder than its distance suggests — speed, body
   * control, contact, the glass. Fit so an open average finisher converts
   * ~75% and the league's at-rim FG% lands near the NBA's ~65%.
   */
  LAYUP_DIFFICULTY: 1.3,
  TIMING_PENALTY: 0.9,
  /** NBA pull-up threes fall at ~92% of the catch-and-shoot rate. */
  MOVING_PENALTY: 0.15,
  /** Tired legs cost a jump shooter only a point or two. */
  FATIGUE_PENALTY: 0.15,
  /** Extra arc above the minimum-energy launch angle (degrees). */
  JUMPER_ARC_BONUS: 5,
  LAYUP_ARC_BONUS: 6,
  /** How far above the rim a layup's finger roll peaks (ft). */
  LAYUP_PEAK_ABOVE_RIM: 1.4,
  /** Seconds either side of the jump apex that still count as good timing. */
  TIMING_WINDOW: 0.25,
  /** CPU only: a release this close to the apex carries no timing penalty. */
  PERFECT_WINDOW: 0.045,
  // The human green window and other feel values live in config/sliders.js.
  /** Effective half-opening (ft) used by the AI's quick make estimate. */
  ESTIMATE_WINDOW: 0.227,
  ESTIMATE_CLOSE_BONUS: 0.02,
  /**
   * Free throws have their own skill curve (aim spread in feet at rating 0
   * and 100): league average (~75) makes ~78%, elite shooters 90%+, poor ones ~60%.
   */
  FREE_THROW_SPREAD_WORST: 0.3805,
  FREE_THROW_SPREAD_BEST: 0.1168,
  /** Effective rim opening the make estimate uses for free throws (fit to the physics). */
  ESTIMATE_FREE_THROW_WINDOW: 0.229,
});
