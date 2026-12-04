/**
 * Possession-simulation constants. These are BEHAVIOUR rates (how often a
 * defense gambles, how often contact draws a whistle, how long an action
 * takes), never success chances for ratings — makes and misses come from
 * the same spread model the live physics uses.
 *
 * Tuned with `npm run calibrate:sim` (10,000 games) against the 2024-25
 * NBA season averages in TARGETS.
 */
export const SIM = Object.freeze({
  QUARTER_SECONDS: 720,
  OVERTIME_SECONDS: 300,

  // Time (seconds) — NBA possessions average ~14.5 s.
  BRING_UP_AFTER_MAKE: { mean: 6.5, sd: 1.3 },
  BRING_UP_AFTER_MISS: { mean: 5.0, sd: 1.2 },
  ACTION_TIME: { mean: 6.4, sd: 2.0 },
  TRANSITION_TIME: { mean: 4.5, sd: 1.5 },
  /** Pace multiplier range from team style (slow → fast). */
  PACE_RANGE: [0.92, 1.08],

  // How a possession starts in transition.
  TRANSITION_CHANCE: { steal: 0.58, defensiveRebound: 0.16, made: 0.03, dead: 0 },

  // Ball security: per action, before ratings adjust it.
  TURNOVER_PER_ACTION: 0.107,
  /** Share of turnovers that are live-ball steals (2024-25: 8.2 STL / 14.2 TOV). */
  STEAL_SHARE: 0.58,
  OFFENSIVE_FOUL_SHARE: 0.12,

  // Defensive fouls that aren't on a shot (reach-ins, holds, illegal screens drawn).
  NONSHOOTING_FOUL_PER_ACTION: 0.045,

  /** Chance contact on a shot gets whistled, by zone, before the matchup adjusts it. */
  SHOOTING_FOUL: { rim: 0.46, paint: 0.22, mid: 0.075, three: 0.027 },
  /** Chance a shot is blocked, by zone, scaled by the rim protector on the floor. */
  BLOCK: { rim: 0.135, paint: 0.092, mid: 0.021, three: 0.0085 },

  // Rebounding: league offensive-rebound rate on missed field goals.
  OREB_BASE: 0.285,
  /** Misses that go out of bounds or die: credited to the team, not a player (~10% in the NBA). */
  TEAM_REBOUND: 0.1,
  OREB_AFTER_BLOCK: 0.42,
  PUTBACK_CHANCE: 0.38,

  /** Contest (0 open … 1 smothered) by how good the look is. */
  CONTEST: {
    wideOpen: [0.0, 0.08],
    open: [0.12, 0.28],
    tight: [0.36, 0.56],
    smothered: [0.65, 0.9],
  },

  /** A pull-up off the dribble is a moving shot; catch-and-shoot is set. */
  MOVEMENT: { catchAndShoot: 0.1, pullUp: 0.5, stepBack: 0.7, putback: 0.3 },

  /** Home teams shoot a touch better and draw a few more whistles (NBA home edge ≈ 2–3 pts). */
  HOME_SPREAD: 0.985,
  /**
   * Game script: a leading team coasts and a trailing team plays with urgency.
   * Measured in NBA play-by-play (Gabel & Redner, "Random walk picture of
   * basketball scoring"): the leader's chance to score next falls ~0.22% per
   * point of lead. Applied as a shot-spread multiplier per point of margin.
   */
  LEAD_EFFECT_PER_POINT: 0.0045,
  LEAD_EFFECT_MAX: 0.1,
  HOME_FOUL_BIAS: 1.06,

  /** Mandatory timeouts: first dead ball under these marks of each quarter (seconds left). */
  TV_TIMEOUTS: [420, 180],

  /** Energy (0–1) per second on the floor at 70 stamina; bench recovery per second. */
  ENERGY_DRAIN: 0.00066,
  ENERGY_RECOVER: 0.0017,
});

/**
 * 2024-25 NBA per-team, per-game averages the simulator is calibrated to.
 * Sources: StatMuse team stats 2024-25 (PTS 114.3, FG% 47.0, 3P% 36.2,
 * FT% 78.1, REB 44.0, AST 26.6, STL 8.2, BLK 4.8, TOV 14.2, PF 18.3,
 * 3PA 37.7, FTA 21.7, pace 99.4).
 */
export const TARGETS = Object.freeze({
  pts: 114.3,
  pace: 99.4,
  fgPct: 0.47,
  tpPct: 0.362,
  ftPct: 0.781,
  tpa: 37.7,
  fta: 21.7,
  reb: 44.0,
  ast: 26.6,
  stl: 8.2,
  blk: 4.8,
  tov: 14.2,
  pf: 18.3,
});
