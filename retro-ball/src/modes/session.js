import { advanceDay, isUsers } from '../league/calendar.js';
import { applyResult, gamesOnDay } from '../league/season.js';
import { projectLiveBox } from '../league/live-projection.js';
import { careerPlayer, awardGameXp, contractOffers } from './career.js';
import { bookGame, chooseGoals, initGm, seasonReview } from './gm.js';
import { freeAgencyDay, runDraft, startDraft, startFreeAgency, startNewSeason } from '../league/offseason.js';

/**
 * The bridge between the hub UI and the league: every way of moving time
 * forward goes through here, so each mode's hooks run on every result —
 * MyGM books the gate, Player Career earns XP, and so on.
 */

export function prepareMode(league) {
  if (league.mode === 'gm' && !league.gm) initGm(league);
}

/** Can the user play this mode's games live? (MyGM is a front-office job.) */
export const canPlayLive = (league) => league.mode !== 'gm';

function pendingUserGames(league) {
  return league.schedule.filter((g) => !g.result && isUsers(league, g));
}

function afterResults(league, games) {
  const events = [];
  for (const g of games) {
    if (!g.result) continue;
    if (league.mode === 'gm') bookGame(league, g);
    if (league.mode === 'career') events.push({ type: 'xp', xp: awardGameXp(league, g), game: g });
  }
  return events;
}

/** Advance one day, running hooks for the user's games that finish. */
export function simDay(league, opts = {}) {
  const pending = pendingUserGames(league);
  const before = league.phase;
  advanceDay(league, opts);
  const events = afterResults(league, pending.filter((g) => g.result));
  if (before !== league.phase && league.phase === 'offseason') events.push(...onSeasonOver(league));
  return events;
}

export function simUntilUserGame(league) {
  const events = [];
  for (let i = 0; i < 400; i++) {
    if (gamesOnDay(league).some((g) => !g.result && isUsers(league, g))) break;
    if (league.phase === 'offseason') break;
    const phase = league.phase;
    events.push(...simDay(league));
    if (league.phase !== phase) break;
  }
  return events;
}

/** Simulate N days (stops at a phase change). */
export function simDays(league, days) {
  const events = [];
  const phase = league.phase;
  for (let i = 0; i < days && league.phase === phase; i++) events.push(...simDay(league));
  return events;
}

/**
 * A live game just ended: project its box to 48 minutes, record it, run
 * the hooks and play out the rest of the day.
 */
export function finishLiveGame(league, game, match) {
  const [home, away] = projectLiveBox(match.boxScore(), match.possessions / 2);
  applyResult(league, game, { home, away, overtime: Math.max(0, match.period - 4) }, { live: true });
  const events = afterResults(league, [game]);
  events.push(...simDay(league));
  return events;
}

function onSeasonOver(league) {
  const events = [];
  if (league.mode === 'gm') events.push({ type: 'review', review: seasonReview(league) });
  return events;
}

// ─── Offseason ─────────────────────────────────────────────────────────────

/**
 * Move to the next offseason step. Steps that need the user stop and wait
 * (their draft pick, expiring players, free-agency days).
 */
export function nextOffseasonStep(league) {
  const o = league.offseason;
  if (!o) return;
  switch (o.step) {
    case 'awards':
      startDraft(league);
      break;
    case 'draft':
      league.offseason.draft.autoUser = true;
      runDraft(league);
      break;
    case 'resign':
      startFreeAgency(league);
      break;
    case 'freeAgency':
      if (freeAgencyDay(league)) league.offseason.step = 'camp';
      break;
    case 'camp':
      startNewSeason(league);
      if (league.mode === 'gm') {
        league.gm.goals = chooseGoals(league);
        league.gm.coachPool = [];
      }
      break;
    default:
      break;
  }
  // Career: an expiring contract means offers on the table.
  if (league.mode === 'career' && league.offseason?.step === 'resign' && !league.career.offers) {
    const p = careerPlayer(league);
    if (p.contract && p.contract.years <= 0) league.career.offers = contractOffers(league);
  }
}
