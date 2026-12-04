/**
 * Archetypes give players identity. Two 85s should not play alike: a
 * Sharpshooter and a Slasher with the same overall have different strengths
 * (rating offsets) AND different habits (tendencies).
 *
 * Rating offsets are added to the position baseline before talent scaling.
 * Tendencies are absolute 0–100 values; the generator adds noise.
 */
export const ARCHETYPES = Object.freeze({
  floorGeneral: {
    label: 'Floor General', positions: ['PG'],
    ratings: { pass: 12, handle: 6, iq: 10, three: 2, layup: -2, dunk: -6, speed: -2 },
    tendencies: { usage: 55, threes: 45, midrange: 45, drive: 50, postUp: 5, passFirst: 85, pickRoll: 85, rollMan: 50, cut: 20, transition: 60, crash: 10, gamble: 35 },
  },
  shotCreator: {
    label: 'Shot Creator', positions: ['PG', 'SG', 'SF'],
    ratings: { mid: 10, three: 6, handle: 8, close: 4, pass: -4, perimD: -6, steal: -4 },
    tendencies: { usage: 85, threes: 60, midrange: 75, drive: 65, postUp: 20, passFirst: 30, pickRoll: 75, rollMan: 50, cut: 15, transition: 55, crash: 10, gamble: 30 },
  },
  slasher: {
    label: 'Slasher', positions: ['PG', 'SG', 'SF'],
    ratings: { layup: 10, dunk: 10, speed: 6, vertical: 8, close: 4, three: -10, mid: -4, freeThrow: -4 },
    tendencies: { usage: 70, threes: 25, midrange: 35, drive: 90, postUp: 15, passFirst: 35, pickRoll: 60, rollMan: 50, cut: 60, transition: 85, crash: 30, gamble: 40 },
  },
  sharpshooter: {
    label: 'Sharpshooter', positions: ['PG', 'SG', 'SF'],
    ratings: { three: 14, freeThrow: 10, mid: 6, handle: -4, layup: -4, dunk: -8, strength: -4, perimD: -4 },
    tendencies: { usage: 55, threes: 95, midrange: 45, drive: 25, postUp: 5, passFirst: 40, pickRoll: 35, rollMan: 50, cut: 45, transition: 50, crash: 10, gamble: 25 },
  },
  threeAndD: {
    label: '3&D Wing', positions: ['SG', 'SF', 'PF'],
    ratings: { three: 8, perimD: 12, steal: 6, handle: -8, pass: -6, post: -6, mid: -2 },
    tendencies: { usage: 30, threes: 85, midrange: 20, drive: 30, postUp: 5, passFirst: 50, pickRoll: 15, rollMan: 50, cut: 55, transition: 60, crash: 25, gamble: 45 },
  },
  lockdown: {
    label: 'Lockdown Defender', positions: ['PG', 'SG', 'SF'],
    ratings: { perimD: 16, steal: 12, speed: 4, stamina: 6, three: -6, mid: -6, handle: -2 },
    tendencies: { usage: 25, threes: 50, midrange: 30, drive: 45, postUp: 10, passFirst: 60, pickRoll: 25, rollMan: 50, cut: 50, transition: 70, crash: 25, gamble: 70 },
  },
  twoWayWing: {
    label: 'Two-Way Wing', positions: ['SF', 'SG', 'PF'],
    ratings: { perimD: 8, three: 4, mid: 4, layup: 4, interiorD: 4, steal: 2, block: 2 },
    tendencies: { usage: 60, threes: 60, midrange: 55, drive: 60, postUp: 30, passFirst: 45, pickRoll: 50, rollMan: 50, cut: 40, transition: 65, crash: 30, gamble: 40 },
  },
  pointForward: {
    label: 'Point Forward', positions: ['SF', 'PF'],
    ratings: { pass: 16, handle: 12, iq: 8, three: -4, block: -4, oreb: -4 },
    tendencies: { usage: 70, threes: 40, midrange: 45, drive: 70, postUp: 35, passFirst: 80, pickRoll: 70, rollMan: 50, cut: 30, transition: 75, crash: 25, gamble: 35 },
  },
  stretchBig: {
    label: 'Stretch Big', positions: ['PF', 'C'],
    ratings: { three: 22, mid: 10, freeThrow: 8, post: -8, oreb: -10, strength: -6, block: -6, interiorD: -6, dunk: -6 },
    tendencies: { usage: 45, threes: 80, midrange: 50, drive: 20, postUp: 15, passFirst: 45, pickRoll: 10, rollMan: 15, cut: 25, transition: 35, crash: 20, gamble: 20 },
  },
  rimProtector: {
    label: 'Rim Protector', positions: ['C', 'PF'],
    ratings: { block: 16, interiorD: 12, dreb: 6, vertical: 4, three: -14, mid: -10, post: -6, handle: -6, pass: -4 },
    tendencies: { usage: 20, threes: 3, midrange: 10, drive: 10, postUp: 25, passFirst: 50, pickRoll: 5, rollMan: 95, cut: 55, transition: 25, crash: 70, gamble: 15 },
  },
  postScorer: {
    label: 'Post Scorer', positions: ['PF', 'C'],
    ratings: { post: 18, close: 12, strength: 8, layup: 4, speed: -8, three: -10, perimD: -6 },
    tendencies: { usage: 70, threes: 10, midrange: 40, drive: 25, postUp: 90, passFirst: 35, pickRoll: 5, rollMan: 70, cut: 35, transition: 20, crash: 55, gamble: 15 },
  },
  athleticFinisher: {
    label: 'Athletic Finisher', positions: ['PF', 'C', 'SF'],
    ratings: { dunk: 16, vertical: 14, speed: 6, layup: 6, block: 4, three: -12, mid: -8, post: -4, freeThrow: -6 },
    tendencies: { usage: 40, threes: 8, midrange: 15, drive: 60, postUp: 20, passFirst: 40, pickRoll: 10, rollMan: 95, cut: 85, transition: 80, crash: 70, gamble: 30 },
  },
  glassCleaner: {
    label: 'Glass Cleaner', positions: ['C', 'PF'],
    ratings: { oreb: 18, dreb: 16, strength: 8, stamina: 4, three: -14, mid: -8, handle: -6, pass: -4 },
    tendencies: { usage: 20, threes: 3, midrange: 10, drive: 15, postUp: 30, passFirst: 55, pickRoll: 5, rollMan: 90, cut: 60, transition: 25, crash: 95, gamble: 15 },
  },
  playmakingBig: {
    label: 'Playmaking Big', positions: ['C', 'PF'],
    ratings: { pass: 22, iq: 10, handle: 6, mid: 4, block: -6, speed: -4, vertical: -6 },
    tendencies: { usage: 60, threes: 30, midrange: 50, drive: 25, postUp: 60, passFirst: 80, pickRoll: 15, rollMan: 40, cut: 40, transition: 30, crash: 40, gamble: 20 },
  },
});

export const ARCHETYPE_IDS = Object.freeze(Object.keys(ARCHETYPES));

/** Archetypes a player at this position can have. */
export function archetypesFor(pos) {
  return ARCHETYPE_IDS.filter((id) => ARCHETYPES[id].positions.includes(pos));
}
