/**
 * Difficulty presets. Every knob changes behaviour, never physics:
 * the rim is the same rim on every difficulty.
 *
 *   cpuSpread     multiplier on CPU shot spread (higher = CPU misses more)
 *   humanSpread   multiplier on your shot spread
 *   reaction      CPU defender reaction time to a shooter leaving the floor (s)
 *   stealRate     CPU steal attempts per second when guarding the ball
 *   biteChance    chance a CPU defender jumps at a pump fake
 *   timingNoise   CPU release-timing error (s, standard deviation)
 *   greenScale    size of your green window (2K: easier levels are more forgiving)
 *   whiteSpread   how often a mistimed ("white") release still drops — lower is kinder
 */
export const DIFFICULTY = Object.freeze({
  rookie:  { label: 'Rookie',   cpuSpread: 1.25, humanSpread: 0.85, reaction: 0.30, stealRate: 0.04, biteChance: 0.55, timingNoise: 0.06,  greenScale: 1.45, whiteSpread: 1.0 },
  pro:     { label: 'Pro',      cpuSpread: 1.08, humanSpread: 0.95, reaction: 0.22, stealRate: 0.06, biteChance: 0.4,  timingNoise: 0.045, greenScale: 1.2,  whiteSpread: 1.1 },
  allstar: { label: 'All-Star', cpuSpread: 1.0,  humanSpread: 1.0,  reaction: 0.16, stealRate: 0.08, biteChance: 0.28, timingNoise: 0.035, greenScale: 1.0,  whiteSpread: 1.3 },
  legend:  { label: 'Legend',   cpuSpread: 0.94, humanSpread: 1.05, reaction: 0.11, stealRate: 0.1, biteChance: 0.16, timingNoise: 0.028, greenScale: 0.8,  whiteSpread: 1.5 },
});

export const DEFAULT_DIFFICULTY = 'pro';
