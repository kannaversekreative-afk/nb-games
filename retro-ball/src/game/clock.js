import { RULES } from '../config/constants.js';

/**
 * Game-clock rules. A live game can be played with short quarters, so
 * everything defined in NBA minutes ("the last two minutes", a five-minute
 * overtime, how tired a player gets) is scaled to the chosen quarter length.
 */
const NBA_QUARTER = 12 * 60;

/** NBA seconds represented by one second of this game's clock. */
export const timeScale = (match) => NBA_QUARTER / match.settings.quarterSeconds;

/** Convert NBA seconds to this game's clock seconds. */
export const scaled = (match, nbaSeconds) => nbaSeconds / timeScale(match);

export const overtimeLength = (match) => scaled(match, RULES.OVERTIME_NBA_SECONDS);

export const periodLength = (match, period) => (period > RULES.QUARTERS ? overtimeLength(match) : match.settings.quarterSeconds);

/** Inside the last two (NBA) minutes of the current period. */
export const inLastTwoMinutes = (match) => match.clock <= scaled(match, 120);

/** NBA: the clock stops after made baskets only in the last two minutes of the 4th quarter and overtime. */
export const clockStopsAfterMakes = (match) => match.period >= RULES.QUARTERS && inLastTwoMinutes(match);

/** Seconds of NBA game time left in regulation/overtime for late-game decisions. */
export function nbaSecondsLeft(match) {
  return match.clock * timeScale(match);
}

/** Crunch time: 4th quarter or overtime, inside the final NBA minutes given. */
export const isCrunchTime = (match, nbaSeconds) => match.period >= RULES.QUARTERS && nbaSecondsLeft(match) <= nbaSeconds;
