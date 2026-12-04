/**
 * Seedable random number generator (mulberry32).
 * Seeding makes whole games reproducible, which the tests rely on.
 */
export function createRng(seed = Date.now()) {
  let state = seed >>> 0;
  let spareGaussian = null;

  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  return {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    chance: (p) => next() < p,
    pick: (list) => list[Math.floor(next() * list.length)],
    /** Standard normal sample (Box–Muller, caches the spare value). */
    gaussian() {
      if (spareGaussian !== null) {
        const v = spareGaussian;
        spareGaussian = null;
        return v;
      }
      let u = 0;
      while (u === 0) u = next();
      const v = next();
      const mag = Math.sqrt(-2 * Math.log(u));
      spareGaussian = mag * Math.sin(2 * Math.PI * v);
      return mag * Math.cos(2 * Math.PI * v);
    },
  };
}
