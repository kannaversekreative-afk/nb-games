import { clamp } from '../core/math.js';
import { overall } from '../players/ratings.js';

/**
 * Salary-cap numbers, in millions, modelled on the real 2024-25 NBA cap sheet
 * (cap $140.6M, tax $170.8M, first apron $178.1M, second apron $188.9M).
 */
export const CAP = Object.freeze({
  SALARY_CAP: 140.6,
  LUXURY_TAX: 170.8,
  FIRST_APRON: 178.1,
  SECOND_APRON: 188.9,
  MIN_SALARY: 1.2,
  /** A max contract is 35% of the cap for veterans. */
  MAX_SALARY: 49.2,
  ROSTER_MIN: 13,
  ROSTER_MAX: 15,
  /** Over the cap, incoming salary in a trade may be up to 125% of outgoing (+$0.1M). */
  TRADE_MATCH_RATIO: 1.25,
  TRADE_MATCH_CUSHION: 0.1,
  /** Tax owed per $1M over the line (flat simplification of the real bracket system). */
  TAX_RATE: 1.75,
});

/** What a player of this quality would ask for on the open market ($M per season). */
export function marketValue(player) {
  const ovr = overall(player);
  const quality = clamp((ovr - 58) / 34, 0, 1) ** 1.6;
  let salary = CAP.MIN_SALARY + (CAP.MAX_SALARY - CAP.MIN_SALARY) * quality;
  // Young players on the rise ask for their projected value; old players get less.
  if (player.age <= 24) salary *= 1 + (player.potential - ovr) * 0.02;
  if (player.age >= 32) salary *= Math.max(0.45, 1 - (player.age - 31) * 0.12);
  return round1(clamp(salary, CAP.MIN_SALARY, CAP.MAX_SALARY));
}

/** Rookie-scale contract by draft slot (first round is guaranteed, second round is minimum-ish). */
export function rookieContract(pick) {
  const salary = pick <= 30 ? 12.5 * Math.exp(-(pick - 1) / 9.5) + 2.2 : CAP.MIN_SALARY;
  return { salary: round1(salary), years: pick <= 30 ? 4 : 2, rookie: true };
}

export function payroll(league, team) {
  return round1(team.roster.reduce((sum, id) => sum + (league.players[id].contract?.salary ?? 0), 0));
}

/** Luxury tax bill for a payroll (0 under the line). */
export function luxuryTax(total) {
  return round1(Math.max(0, total - CAP.LUXURY_TAX) * CAP.TAX_RATE);
}

export const round1 = (v) => Math.round(v * 10) / 10;
export const formatMoney = (m) => (m >= 1 ? `$${m.toFixed(1)}M` : `$${Math.round(m * 1000)}K`);
