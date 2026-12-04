import { SHOOTING } from '../config/constants.js';
import { SLIDERS } from '../config/sliders.js';
import { clamp } from '../core/math.js';
import { SHOT_TYPE, computeContest, greenWindow, shotRating } from '../physics/shot.js';
import { badge } from '../players/badges.js';
import { heatTier } from './heat.js';

/**
 * How a shot is judged — the layer between a player and the shot model.
 *
 *   inputs     the circumstances of this shot (rating, range, contest,
 *              movement), with the shooter's badges applied
 *   timing     the release: the human's green window, or the CPU's timing error
 *   feedback   2K-style text for your shots: timing and coverage
 *
 * game/actions.js calls this; physics/shot.js turns the result into an
 * aim spread or a green window. Nothing here moves the ball.
 */

const opponentsOf = (match, p) => match.teams[1 - p.team.index].players;

/** Jumpers and free throws are timed; layups and dunks are judged on skill and contest. */
export const isTimed = (type) => type === SHOT_TYPE.JUMPER || type === SHOT_TYPE.FREE_THROW;

/**
 * The circumstances of a shot right now, with badges applied:
 * Deadeye / Layup Mixmaster / Posterizer soften the contest, Limitless Range
 * moves the deep-range penalty out, Shifty Shooter softens shooting on the
 * move, Set and Fire rewards shooting with feet set.
 */
export function shotInputs(match, p, type, movement = 0) {
  const { ball } = match;
  const hoop = p.team.attacking;
  const distance = Math.hypot(hoop.rim.x - ball.x, hoop.rim.y - ball.y);
  const rawContest = type === SHOT_TYPE.FREE_THROW ? 0 : computeContest(p, opponentsOf(match, p), hoop, ball.z);
  let contest = rawContest;
  let effectiveDistance = distance;
  let move = movement;
  let windowScale = 1;
  let spreadScale = 1;
  if (type === SHOT_TYPE.JUMPER) {
    contest *= 1 - badge(p, 'deadeye');
    if (distance > 24) effectiveDistance = Math.max(24, distance - badge(p, 'limitlessRange'));
    move *= 1 - badge(p, 'shiftyShooter');
    if (movement < 0.15) {
      const set = badge(p, 'setAndFire');
      windowScale += set;
      spreadScale -= set * 0.6;
    }
  } else if (type === SHOT_TYPE.LAYUP) {
    contest *= 1 - badge(p, 'layupMixmaster');
  } else if (type === SHOT_TYPE.DUNK) {
    contest *= 1 - badge(p, 'posterizer');
  }
  return {
    rating: shotRating(p.ratings, distance, type),
    distance: effectiveDistance,
    contest,
    rawContest,
    movement: move,
    windowScale,
    spreadScale,
  };
}

/**
 * The human's green window for this shot. Refreshed every tick while the
 * shot is in the air so the meter shows the window that will be judged
 * (it visibly closes as a defender closes out).
 */
export function refreshGreenWindow(match, p, a) {
  if (!isTimed(a.shotType)) return;
  const s = shotInputs(match, p, a.shotType, a.movement ?? 0);
  a.green = greenWindow({
    rating: s.rating,
    distance: s.distance,
    contest: s.contest,
    movement: s.movement,
    fatigue: p.fatigue,
    freeThrow: a.shotType === SHOT_TYPE.FREE_THROW,
    scale: (match.mode === 'practice' ? 1.2 : match.difficulty.greenScale) * s.windowScale * heatTier(p).window * (match.touch ? SLIDERS.touch.GREEN_SCALE : 1),
  });
}

/**
 * Judge a release. Human: inside the green window is a make; outside, the
 * miss grows with the error. CPU: a timing error from 0 (perfect) to 1.
 */
export function judgeRelease(p, a) {
  if (!isTimed(a.shotType)) return { green: false, timing: 0, human: false };
  const off = Math.abs(a.t - a.apexT);
  if (p.humanControlled && a.green !== undefined) {
    if (off <= a.green) return { green: true, timing: 0, human: true };
    return { green: false, timing: clamp(SLIDERS.shooting.WHITE_TIMING_FLOOR + (off - a.green) / SHOOTING.TIMING_WINDOW, 0, 1), human: true };
  }
  return { green: false, timing: off <= SHOOTING.PERFECT_WINDOW ? 0 : clamp(off / SHOOTING.TIMING_WINDOW, 0, 1), human: false };
}

/** 2K's release grades: how far from the green you let go. */
export function timingLabel(a, green) {
  if (!isTimed(a.shotType)) return '';
  if (green) return 'EXCELLENT';
  const off = a.t - a.apexT;
  const miss = Math.abs(off) - (a.green ?? SHOOTING.PERFECT_WINDOW);
  const side = off < 0 ? 'EARLY' : 'LATE';
  if (miss < 0.035) return `SLIGHTLY ${side}`;
  if (miss < 0.12) return side;
  return `VERY ${side}`;
}

/** 2K's shot coverage: how well the shot was defended. */
export function coverageLabel(contest) {
  if (contest < 0.15) return 'WIDE OPEN';
  if (contest < 0.35) return 'OPEN';
  if (contest < 0.55) return 'LIGHTLY CONTESTED';
  if (contest < 0.75) return 'HEAVILY CONTESTED';
  return 'SMOTHERED';
}
