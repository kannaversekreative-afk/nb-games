import { clamp } from '../core/math.js';
import { emptyLine } from '../players/stats.js';
import { overall } from '../players/ratings.js';

/**
 * A player inside a simulated game: his league data, energy, fouls and box
 * line, plus EFFECTIVE ratings (`r`) that sag as he tires.
 */
export function createSimPlayer(data, slot, team) {
  const p = {
    data,
    id: data.id,
    pos: data.pos,
    team,
    slot,
    ovr: overall(data),
    t: data.tendencies,
    base: data.ratings,
    r: { ...data.ratings },
    energy: 1,
    fatigue: 0,
    onCourt: false,
    line: emptyLine(),
  };
  return p;
}

/**
 * Tired legs: below ~75% energy shooting gets shakier (handled by the shot
 * model's fatigue input) and defense, speed and finishing slip.
 */
export function refreshEffective(p) {
  p.fatigue = clamp((0.75 - p.energy) / 0.5, 0, 1);
  const drop = p.fatigue * 9;
  const r = p.r;
  const b = p.base;
  for (const k of ['perimD', 'interiorD', 'speed', 'vertical', 'layup', 'dunk', 'handle', 'oreb', 'dreb', 'steal', 'block']) {
    r[k] = b[k] - drop;
  }
}

/** Weighted pick from a list using `weight(item)`. */
export function weightedPick(rng, items, weight) {
  let total = 0;
  const ws = items.map((it) => {
    const w = Math.max(0, weight(it));
    total += w;
    return w;
  });
  if (total <= 0) return items[Math.floor(rng.next() * items.length)];
  let roll = rng.next() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= ws[i];
    if (roll <= 0) return items[i];
  }
  return items[items.length - 1];
}
