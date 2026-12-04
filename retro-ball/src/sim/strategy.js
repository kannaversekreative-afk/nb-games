/**
 * Team identity in the simulator: how fast it plays, what it hunts on
 * offense, and how it defends. Derived from the roster (and the coach, in
 * league modes) so a team of shooters plays differently from a team of bigs.
 *
 * Defensive schemes:
 *   man     straight up, help from the weak side
 *   switch  switch every screen — no open roll man, but mismatches
 *   drop    big drops back on pick-and-rolls — protects the rim, gives up pull-ups
 *   zone    packs the paint — fewer drives, more open threes
 */
export const SCHEMES = Object.freeze(['man', 'switch', 'drop', 'zone']);
export const OFFENSES = Object.freeze(['balanced', 'pace', 'threes', 'inside']);

const avg = (list, f) => list.reduce((s, p) => s + f(p), 0) / Math.max(1, list.length);

export function teamStrategy(players, coach = null) {
  const top = players.slice(0, 8);
  const speed = avg(top, (p) => p.base.speed + p.t.transition / 2);
  const shooting = avg(top, (p) => p.base.three);
  const bigs = top.filter((p) => p.pos === 'C' || p.pos === 'PF');
  const rimProtect = Math.max(0, ...bigs.map((p) => p.base.block + p.base.interiorD));
  const versatility = avg(top, (p) => Math.min(p.base.perimD, p.base.interiorD + 15));

  let offense = coach?.offense;
  if (!offense) offense = speed > 108 ? 'pace' : shooting > 68 ? 'threes' : bigs.some((p) => p.base.post > 75) ? 'inside' : 'balanced';
  let defense = coach?.defense;
  if (!defense) defense = rimProtect > 160 ? 'drop' : versatility > 62 ? 'switch' : 'man';

  const paceBias = offense === 'pace' ? 0.04 : offense === 'inside' ? -0.025 : 0;
  return {
    offense,
    defense,
    /** Possession-length multiplier: < 1 plays faster. */
    pace: 1 - (speed - 100) / 400 - paceBias,
    /** Extra pull toward threes in shot selection. */
    threeBias: offense === 'threes' ? 0.12 : offense === 'inside' ? -0.1 : 0,
    /** Coach quality (0–100): sharper sets, better rotations. */
    coaching: coach?.rating ?? 60,
  };
}
