import { DEFAULT_DIFFICULTY } from '../config/difficulty.js';

/** Last-used game setup, remembered per browser. Storage may be unavailable. */
const KEY = 'retroball.settings';

export const DEFAULT_SETTINGS = Object.freeze({
  home: 'nightcats',
  away: 'breakers',
  teamSize: 5,
  quarterMinutes: 2,
  difficulty: DEFAULT_DIFFICULTY,
});

export function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return { ...DEFAULT_SETTINGS, ...(saved ?? {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* private mode / blocked storage: settings just won't persist */
  }
}
