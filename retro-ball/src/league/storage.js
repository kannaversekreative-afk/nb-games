import { LEAGUE_VERSION } from './league.js';

/**
 * Save slots in browser storage, plus export/import as a file. Storage can
 * be full or blocked (private mode), so every call reports failure instead
 * of throwing.
 */
export const SLOTS = Object.freeze([1, 2, 3]);
const key = (slot) => `retroball.save.${slot}`;

export function listSaves() {
  return SLOTS.map((slot) => {
    try {
      const raw = localStorage.getItem(`${key(slot)}.meta`);
      return raw ? { slot, ...JSON.parse(raw) } : { slot, empty: true };
    } catch {
      return { slot, empty: true };
    }
  });
}

export function saveLeague(slot, league, meta = {}) {
  try {
    localStorage.setItem(key(slot), JSON.stringify(league));
    localStorage.setItem(`${key(slot)}.meta`, JSON.stringify({ mode: league.mode, teamId: league.user.teamId, year: league.year, phase: league.phase, updated: Date.now(), ...meta }));
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e?.name === 'QuotaExceededError' ? 'Browser storage is full — export the save to a file or delete a slot.' : 'Saving is blocked in this browser (private mode?). Export the save to a file instead.' };
  }
}

export function loadLeague(slot) {
  try {
    const raw = localStorage.getItem(key(slot));
    return raw ? validate(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function deleteSave(slot) {
  try {
    localStorage.removeItem(key(slot));
    localStorage.removeItem(`${key(slot)}.meta`);
  } catch {
    /* nothing to delete */
  }
}

export const exportLeague = (league) => JSON.stringify(league);

export function importLeague(text) {
  try {
    return validate(JSON.parse(text));
  } catch {
    return null;
  }
}

function validate(league) {
  if (!league || league.version !== LEAGUE_VERSION || !Array.isArray(league.teams) || !league.players) return null;
  return league;
}
