/**
 * Cosmetic look for a player sprite. Pure data so it can be saved,
 * edited in the career creator and drawn by render/players.js.
 */
export const SKIN_TONES = Object.freeze(['#ffdbac', '#f1c27d', '#e0ac69', '#c68642', '#a86b3c', '#8d5524', '#6b3e1e', '#4a2a14']);
export const HAIR_COLORS = Object.freeze(['#141414', '#2b1a10', '#4a2c17', '#6b4423', '#a0714b', '#c8a165', '#d9c38f', '#8b2c1a', '#9a9a9a']);
export const HAIR_STYLES = Object.freeze(['bald', 'buzz', 'short', 'flatTop', 'afro', 'dreads', 'braids', 'curly', 'long', 'mohawk', 'bun', 'part']);
export const FACIAL_HAIR = Object.freeze(['none', 'stubble', 'mustache', 'goatee', 'beard', 'fullBeard']);
export const ACCESSORY_COLORS = Object.freeze(['#f8f9fa', '#212529', '#e03131', '#1971c2', '#f08c00', '#2f9e44', '#7048e8']);

export function randomLook(rng, { skin } = {}) {
  const tone = skin ?? Math.floor(rng.next() * SKIN_TONES.length);
  const darkHairOnly = tone >= 4;
  return {
    skin: tone,
    hair: darkHairOnly ? (rng.chance(0.85) ? 0 : 1) : Math.floor(rng.next() * (HAIR_COLORS.length - 1)),
    hairStyle: Math.floor(rng.next() * HAIR_STYLES.length),
    facialHair: rng.chance(0.45) ? 0 : 1 + Math.floor(rng.next() * (FACIAL_HAIR.length - 1)),
    headband: rng.chance(0.15) ? Math.floor(rng.next() * ACCESSORY_COLORS.length) : -1,
    sleeve: rng.chance(0.2) ? (rng.chance(0.5) ? 'near' : 'far') : 'none',
    sleeveColor: Math.floor(rng.next() * ACCESSORY_COLORS.length),
    shoes: Math.floor(rng.next() * ACCESSORY_COLORS.length),
    socks: rng.chance(0.25) ? 'high' : 'low',
  };
}
