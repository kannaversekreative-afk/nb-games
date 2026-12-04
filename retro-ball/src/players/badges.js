/**
 * Badges, modelled on NBA 2K's: special abilities a player earns from his
 * attributes, each with four tiers (Bronze → Silver → Gold → Hall of Fame).
 *
 * Like 2K, a badge is unlocked by attribute thresholds — sometimes two
 * attributes at once (Posterizer needs Dunk AND Vertical). Badges are
 * derived from ratings, never stored, so a player who improves his ratings
 * earns or upgrades badges automatically.
 *
 * Thresholds are set so a league has roughly 2K's spread: plenty of
 * Bronze, a few Gold, Hall of Fame for the very best at that skill.
 *
 * Each badge has ONE effect value per tier, and exactly one place in the
 * code reads it (named in `usedIn`). Effects are deliberately modest:
 * a badge makes a skill noticeably better, it doesn't replace the skill.
 *
 * Badges act in live games. Simulated games already derive everything
 * from the same ratings that unlock the badges, so the calibrated sim is
 * not double-counted.
 */

export const TIERS = Object.freeze(['', 'Bronze', 'Silver', 'Gold', 'Hall of Fame']);

/**
 * id: { label, category, needs: [[rating, [bronze, silver, gold, hof]], ...],
 *       effect: [per-tier value, bronze → hof], describe, usedIn }
 * With two requirements, the tier is the LOWER of the two.
 */
export const BADGES = Object.freeze({
  // ── Shooting ──
  deadeye: {
    label: 'Deadeye', category: 'Shooting',
    needs: [['three', [72, 79, 86, 93]]],
    effect: [0.05, 0.09, 0.13, 0.17],
    describe: 'Contests hurt his jumper less (green window and accuracy).',
    usedIn: 'game/shooting.js → shotInputs',
  },
  limitlessRange: {
    label: 'Limitless Range', category: 'Shooting',
    needs: [['three', [76, 82, 88, 94]]],
    effect: [1.5, 3, 4.5, 6],
    describe: 'Feet of extra range before deep shots get harder.',
    usedIn: 'game/shooting.js → shotInputs',
  },
  setAndFire: {
    label: 'Set and Fire', category: 'Shooting',
    needs: [['three', [70, 77, 84, 91]], ['mid', [65, 72, 79, 86]]],
    effect: [0.03, 0.05, 0.07, 0.09],
    describe: 'Bigger green window and tighter aim when shooting set, feet planted.',
    usedIn: 'game/shooting.js → shotInputs',
  },
  shiftyShooter: {
    label: 'Shifty Shooter', category: 'Shooting',
    needs: [['mid', [72, 79, 86, 93]], ['handle', [65, 72, 79, 86]]],
    effect: [0.15, 0.28, 0.4, 0.52],
    describe: 'Shooting off the dribble and on the move costs less.',
    usedIn: 'game/shooting.js → shotInputs',
  },
  // ── Finishing ──
  layupMixmaster: {
    label: 'Layup Mixmaster', category: 'Finishing',
    needs: [['layup', [72, 79, 86, 93]]],
    effect: [0.12, 0.2, 0.28, 0.36],
    describe: 'Rim protectors bother his layups less.',
    usedIn: 'game/shooting.js → shotInputs',
  },
  posterizer: {
    label: 'Posterizer', category: 'Finishing',
    needs: [['dunk', [72, 79, 86, 93]], ['vertical', [65, 72, 79, 86]]],
    effect: [0.15, 0.25, 0.35, 0.45],
    describe: 'Dunks through contact: contests hurt his dunks less.',
    usedIn: 'game/shooting.js → shotInputs',
  },
  // ── Playmaking ──
  unpluckable: {
    label: 'Unpluckable', category: 'Playmaking',
    needs: [['handle', [72, 79, 86, 93]]],
    effect: [0.15, 0.3, 0.45, 0.6],
    describe: 'Share of steal attempts on his dribble that come up empty.',
    usedIn: 'game/actions.js → resolveSteal',
  },
  pace: {
    label: 'Pace', category: 'Playmaking',
    needs: [['handle', [68, 75, 82, 89]], ['speed', [68, 75, 82, 89]]],
    effect: [0.02, 0.035, 0.05, 0.065],
    describe: 'Gives back part of the speed lost while dribbling.',
    usedIn: 'entities/player.js → speedWithBall',
  },
  // ── Defense ──
  challenger: {
    label: 'Challenger', category: 'Defense',
    needs: [['perimD', [72, 79, 86, 93]]],
    effect: [0.06, 0.12, 0.18, 0.24],
    describe: 'His contests count for more.',
    usedIn: 'physics/shot.js → computeContest',
  },
  glove: {
    label: 'Glove', category: 'Defense',
    needs: [['steal', [66, 72, 78, 84]]],
    effect: [0.04, 0.07, 0.1, 0.13],
    describe: 'Added chance that a well-placed reach comes away with the ball.',
    usedIn: 'game/actions.js → resolveSteal',
  },
  interceptor: {
    label: 'Interceptor', category: 'Defense',
    needs: [['steal', [64, 70, 76, 82]], ['iq', [60, 66, 72, 78]]],
    effect: [0.06, 0.11, 0.16, 0.22],
    describe: 'A hand on a pass is more likely to knock it loose.',
    usedIn: 'game/match.js → checkDeflection',
  },
  // ── Physicals ──
  workHorse: {
    label: 'Work Horse', category: 'Physicals',
    needs: [['stamina', [80, 86, 91, 96]]],
    effect: [0.1, 0.18, 0.26, 0.34],
    describe: 'Share of energy drain he never feels.',
    usedIn: 'game/coach.js → tickEnergy',
  },
});

export const BADGE_IDS = Object.freeze(Object.keys(BADGES));

/** Tier 0–4 a set of ratings earns for one badge. */
export function badgeTier(ratings, id) {
  const badge = BADGES[id];
  let tier = 4;
  for (const [key, levels] of badge.needs) {
    const v = ratings[key] ?? 0;
    let t = 0;
    while (t < 4 && v >= levels[t]) t++;
    tier = Math.min(tier, t);
  }
  return tier;
}

/** All badges a set of ratings earns: { id: tier } for tier ≥ 1. */
export function badgesFor(ratings) {
  const out = {};
  for (const id of BADGE_IDS) {
    const t = badgeTier(ratings, id);
    if (t > 0) out[id] = t;
  }
  return out;
}

/**
 * The effect value of a badge for a live-game player (0 without it).
 * Players carry their badges as `p.badges` (see entities/player.js).
 */
export function badge(p, id) {
  const t = p?.badges?.[id] ?? 0;
  return t ? BADGES[id].effect[t - 1] : 0;
}

/** Badges as a list for display, best first. */
export function badgeList(ratings) {
  return Object.entries(badgesFor(ratings))
    .map(([id, tier]) => ({ id, tier, ...BADGES[id], tierLabel: TIERS[tier] }))
    .sort((a, b) => b.tier - a.tier || a.label.localeCompare(b.label));
}
