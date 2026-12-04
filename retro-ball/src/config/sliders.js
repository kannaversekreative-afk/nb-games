/**
 * Gameplay sliders — every "feel" number in one place, like NBA 2K's
 * gameplay sliders, but in real units so you can reason about them.
 *
 *   constants.js   the world: court size, gravity, rim, ball, calibrated shot model
 *   sliders.js     how the game plays: windows, whistles, pressure, speed  ← this file
 *   difficulty.js  what changes between Rookie, Pro, All-Star and Legend
 *   sim.js         the possession simulator's calibration
 *
 * Change a value here and the tests tell you what it broke:
 * `npm test`, `npm run human-bot` (a synthetic human vs the CPU) and
 * `npm run simulate` (CPU vs CPU live games).
 */
export const SLIDERS = Object.freeze({
  shooting: Object.freeze({
    /**
     * Your jumpers use 2K26's pure green window: let go inside it and the
     * shot is good. Seconds either side of the jump apex, for an average
     * (75) shooter who is wide open, set and fresh, on All-Star. 2K's full
     * window is 40–60 ms; ours is 50 ms (difficulty.greenScale widens it).
     */
    GREEN_WINDOW: 0.025,
    /** The window never closes completely: a heavily contested green is still possible. */
    GREEN_MIN: 0.004,
    /** How much each factor shrinks the window at its worst (0 = no effect, 1 = closes it). */
    GREEN_CONTEST_SHRINK: 0.8,
    GREEN_MOVING_SHRINK: 0.4,
    GREEN_FATIGUE_SHRINK: 0.5,
    /** Range (ft) where the green window starts shrinking, and how fast (ft to lose it all). */
    GREEN_RANGE_START: 25,
    GREEN_RANGE_FALLOFF: 12,
    /** Aim spread (ft) of a green release: dead centre, so the rim physics makes it. */
    GREEN_SPREAD: 0.03,
    /** A release just outside the window ("white") starts this far up the timing penalty (0–1). */
    WHITE_TIMING_FLOOR: 0.35,
    /** A jumper can only be blocked in the last part of its rise (fraction of time to apex). */
    JUMPER_BLOCKABLE_FROM: 0.85,
    /** …and only by a defender this close to the shooter (ft, body to body). */
    JUMPER_STRIP_RANGE: 2.5,
  }),

  fouls: Object.freeze({
    /** Closing speed (ft/s) into an airborne shooter before contact can be called. */
    AIRBORNE_CONTACT_SPEED: 3.5,
    /** Same, for a defender still on the floor — sliding into position is legal guarding. */
    GROUNDED_CONTACT_SPEED: 7,
    /** At the release: a defender this close and closing this fast (ft/s) is fouling. */
    RELEASE_CONTACT_AIRBORNE: 4.5,
    RELEASE_CONTACT_GROUNDED: 7.5,
    /** Charges: the driver's speed into a set, square defender (ft/s) and the most often it's called. */
    CHARGE_MIN_SPEED: 14,
    CHARGE_MAX_CHANCE: 0.45,
  }),

  defense: Object.freeze({
    /** After a make, the ball handler is picked up this far from the defended rim (ft)… */
    PICKUP_DEPTH: 45,
    /** …and everyone else waits inside this depth. Half court is 41.75 ft from the rim. */
    HELP_DEPTH: 33,
    /** Full-court pressure: only when trailing by this many, inside the last two minutes. */
    PRESS_TRAILING_MIN: 3,
    PRESS_TRAILING_MAX: 15,
    /** Let go of the stick on defense and your player keeps guarding his man (2K's defensive assist). */
    ASSIST_WHEN_STICK_BELOW: 0.15,
    /** Your defender stops crowding the ball handler at this distance (ft) — 2K's body-up. */
    BODY_UP_DISTANCE: 2.2,
  }),

  blocks: Object.freeze({
    /**
     * A hand that reaches a held shot gets the block with this chance,
     * moved by Block rating minus the shooter's finishing rating (÷ RATING_SCALE).
     * NBA: about 9% of shots at the rim and 1–2% of jumpers are blocked.
     */
    LAYUP_BASE: 0.4,
    DUNK_BASE: 0.25,
    JUMPER_BASE: 0.5,
    RATING_SCALE: 90,
    MIN: 0.1,
    MAX: 0.8,
    /** Chance a CPU defender keeps his hand off a ball that would be goaltending. */
    CPU_AVOIDS_GOALTEND: 0.92,
  }),

  steals: Object.freeze({
    /** Base chance a well-placed reach takes the ball, before ratings, side and badges. */
    BASE_CHANCE: 0.14,
    MIN_CHANCE: 0.03,
    MAX_CHANCE: 0.45,
    /** Reaching from the ball side helps; reaching across the body hurts. */
    BALL_SIDE_BONUS: 0.15,
    WRONG_SIDE_PENALTY: -0.1,
  }),

  /**
   * Phones and tablets. A finger is a slower, noisier trigger than a button
   * (touch latency plus a 60 Hz screen), so mobile basketball games widen
   * the timing and add assists; so do we, only on touch screens.
   */
  touch: Object.freeze({
    /** Green window multiplier on touch screens. */
    GREEN_SCALE: 1.6,
    /** Stick dead zone (share of the stick radius) and the push that means "sprint". */
    STICK_DEADZONE: 0.14,
    SPRINT_PUSH: 0.94,
  }),

  movement: Object.freeze({
    /** Sprinting is a burst, not a second gear: a share above running speed. */
    TURBO_MULTIPLIER: 1.2,
    /**
     * 2K's Speed With Ball: dribbling costs speed. A 0-handle player keeps
     * SPEED_WITH_BALL_BASE of his speed; a 99-handle player keeps
     * BASE + HANDLE (before the Pace badge).
     */
    SPEED_WITH_BALL_BASE: 0.86,
    SPEED_WITH_BALL_HANDLE: 0.1,
    /** An exhausted player keeps this share of his speed (fresh = 1). */
    TIRED_SPEED_FLOOR: 0.82,
    /**
     * Lateral quickness: an on-ball defender sliding in his stance moves at
     * this share of his top speed (plus up to SLIDE_PERIMD for a 99 Perimeter
     * D) and can't sprint until he's beaten. That is what lets a quick first
     * step get by him — in 2K and on a real court.
     */
    SLIDE_BASE: 0.8,
    SLIDE_PERIMD: 0.16,
    /**
     * Weighted movement (entities/player.js applyMomentum), ft/s² for an
     * average athlete; a quicker one (Speed rating) gets up to ~15% more.
     *   FIRST_STEP_ACCEL  the burst from a standstill, up to FIRST_STEP_SPEED
     *   ACCEL             the drive from there to top speed
     *   BRAKE             stopping, and the plant before a reversal
     *   GRIP              how fast sideways speed is shed in a cut (lower = more slide)
     */
    FIRST_STEP_ACCEL: 78,
    FIRST_STEP_SPEED: 6,
    ACCEL: 44,
    BRAKE: 66,
    GRIP: 58,
  }),

  /**
   * Dribble moves (game/moves.js): a short committed burst that changes
   * direction faster than running ever can. That is what beats a defender —
   * he reacts to what he saw a beat ago — and when he's leaning the wrong
   * way with no balance to recover, his ankles go.
   */
  moves: Object.freeze({
    /** Seconds each move takes, and the burst speed it adds (ft/s). */
    CROSSOVER: Object.freeze({ duration: 0.3, burst: 13 }),
    BEHIND_BACK: Object.freeze({ duration: 0.34, burst: 12 }),
    SPIN: Object.freeze({ duration: 0.42, burst: 11 }),
    HESI: Object.freeze({ duration: 0.36, burst: 15 }),
    STEPBACK: Object.freeze({ duration: 0.34, burst: 12 }),
    /** Energy each move costs, and how much each adds to move fatigue (which slows the next). */
    STAMINA_COST: 0.012,
    FATIGUE_PER_MOVE: 0.34,
    /** Ankle breaker: the defender must be this close (ft) and moving this fast (ft/s) the wrong way. */
    ANKLE_RANGE: 5,
    ANKLE_MIN_WRONG_WAY: 4,
    /** Chance at a perfect read; scaled by handle vs the defender's perimeter D and his balance. */
    ANKLE_BASE: 0.32,
    ANKLE_MAX: 0.55,
    STUMBLE_TIME: 0.95,
    /** A jumper right out of a stepback counts as set (no moving penalty) within this window (s). */
    STEPBACK_SET_WINDOW: 0.35,
  }),

  /**
   * Heat (game/heat.js): makes warm you up, misses cool you down, and
   * time drifts you back to neutral. Tiers change the green window and
   * shot spread a little — enough to feel, never enough to decide a game.
   */
  heat: Object.freeze({
    NEUTRAL: 0.4,
    DRIFT: 0.012,
    MAKE: 0.13,
    MAKE_THREE: 0.17,
    MAKE_DUNK: 0.14,
    MISS: -0.1,
    BLOCK_FOR: 0.12,
    STEAL_FOR: 0.08,
    TIERS: Object.freeze([
      Object.freeze({ id: 'frozen', from: 0, window: 0.75, spread: 1.12 }),
      Object.freeze({ id: 'cold', from: 0.15, window: 0.88, spread: 1.06 }),
      Object.freeze({ id: 'neutral', from: 0.3, window: 1, spread: 1 }),
      Object.freeze({ id: 'warm', from: 0.55, window: 1.08, spread: 0.97 }),
      Object.freeze({ id: 'hot', from: 0.72, window: 1.16, spread: 0.94 }),
      Object.freeze({ id: 'takeover', from: 0.9, window: 1.3, spread: 0.88 }),
    ]),
    /** Takeover lasts this long (s of game time) before it starts to cool. */
    TAKEOVER_TIME: 45,
  }),
});
