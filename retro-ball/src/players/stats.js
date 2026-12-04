/**
 * Box-score lines. The same shape is produced by live games, simulated
 * games and season aggregation, so every screen reads one format.
 */
export const STAT_KEYS = Object.freeze(['gp', 'gs', 'min', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'to', 'pf', 'pm']);

export function emptyLine() {
  return Object.fromEntries(STAT_KEYS.map((k) => [k, 0]));
}

/** Add `line` into `total` in place. */
export function addLine(total, line) {
  for (const k of STAT_KEYS) total[k] += line[k] ?? 0;
  return total;
}

export const rebounds = (s) => s.oreb + s.dreb;
export const pct = (made, att) => (att > 0 ? made / att : 0);
export const perGame = (s, key) => (s.gp > 0 ? s[key] / s.gp : 0);

/** True shooting %: points per shooting possession. */
export const trueShooting = (s) => (s.fga + 0.44 * s.fta > 0 ? s.pts / (2 * (s.fga + 0.44 * s.fta)) : 0);

/** Game Score (Hollinger) — a single-number box-score rating for one game. */
export function gameScore(s) {
  return s.pts + 0.4 * s.fgm - 0.7 * s.fga - 0.4 * (s.fta - s.ftm) + 0.7 * s.oreb + 0.3 * s.dreb + s.stl + 0.7 * s.ast + 0.7 * s.blk - 0.4 * s.pf - s.to;
}
