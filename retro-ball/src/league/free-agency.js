import { clamp } from '../core/math.js';
import { overall } from '../players/ratings.js';
import { CAP, marketValue, payroll, round1 } from './finances.js';
import { news, teamById, teamName } from './league.js';
import { defaultRotation } from '../players/rotation.js';

/**
 * Contracts and free agency, NBA-style:
 *  - Under the cap a team can sign anyone up to its cap space.
 *  - Over the cap it can use the mid-level exception once a summer
 *    (2024-25 non-taxpayer MLE: $12.8M) and minimum contracts.
 *  - Above the second apron, minimums only.
 * Players weigh money first, then a chance to win, then a role.
 */
export const MID_LEVEL = 12.8;

export function capSpace(league, team) {
  return round1(CAP.SALARY_CAP - payroll(league, team));
}

/** Years a player asks for: young players want long deals, veterans take what they can get. */
export function askingYears(p) {
  return p.age <= 25 ? 4 : p.age <= 29 ? 3 : p.age <= 32 ? 2 : 1;
}

/** How much he wants this team (0–1): winning, a role, the market. */
export function interest(league, p, teamId) {
  const stats = league.teamStats[teamId];
  const win = stats && stats.w + stats.l ? stats.w / (stats.w + stats.l) : 0.5;
  const team = teamById(league, teamId);
  const rotation = defaultRotation(team.roster.map((id) => league.players[id]).filter(Boolean).concat(p));
  const slot = rotation.indexOf(p);
  const role = slot < 5 ? 1 : slot < 8 ? 0.6 : 0.25;
  return clamp(0.25 + win * 0.4 + role * 0.35, 0, 1);
}

/** Can this team legally pay this salary right now? Returns the mechanism or null. */
export function canSign(league, team, salary) {
  const total = payroll(league, team);
  if (team.roster.length >= CAP.ROSTER_MAX) return null;
  if (total + salary <= CAP.SALARY_CAP) return 'cap space';
  if (salary <= CAP.MIN_SALARY + 0.05) return 'minimum';
  if (salary <= MID_LEVEL && !team.usedMle && total + salary <= CAP.SECOND_APRON) return 'mid-level exception';
  return null;
}

export function signPlayer(league, playerId, teamId, salary, years, how = 'signing') {
  const p = league.players[playerId];
  const team = teamById(league, teamId);
  const mechanism = canSign(league, team, salary);
  if (how !== 'rookie' && mechanism === 'mid-level exception') team.usedMle = true;
  p.teamId = teamId;
  p.contract = { salary: round1(salary), years };
  team.roster.push(playerId);
  league.freeAgents = league.freeAgents.filter((id) => id !== playerId);
  return mechanism;
}

export function releasePlayer(league, playerId) {
  const p = league.players[playerId];
  const team = teamById(league, p.teamId);
  if (team) {
    team.roster = team.roster.filter((id) => id !== playerId);
    team.rotation = team.rotation.filter((id) => id !== playerId);
  }
  p.teamId = null;
  p.contract = null;
  if (!league.freeAgents.includes(playerId)) league.freeAgents.push(playerId);
}

/**
 * The user's offer. A player accepts money near his asking price, a bit
 * less from a team he wants to play for.
 */
export function offerContract(league, playerId, teamId, salary, years) {
  const p = league.players[playerId];
  const team = teamById(league, teamId);
  const ask = marketValue(p);
  const want = interest(league, p, teamId);
  const mechanism = canSign(league, team, salary);
  if (!mechanism) return { ok: false, reason: team.roster.length >= CAP.ROSTER_MAX ? 'Roster is full (15).' : 'Not enough cap room — over the cap you can offer the mid-level ($12.8M) once, or a minimum deal.' };
  const accepts = salary >= ask * (1.08 - want * 0.25) || (salary <= CAP.MIN_SALARY + 0.05 && ask <= CAP.MIN_SALARY + 0.4);
  const yearsOk = Math.abs(years - askingYears(p)) <= 1 || salary >= ask * 1.1;
  if (!accepts) return { ok: false, reason: `${p.first} ${p.last} wants about $${(ask * (1.08 - want * 0.25)).toFixed(1)}M a year.` };
  if (!yearsOk) return { ok: false, reason: `${p.first} ${p.last} wants a ${askingYears(p)}-year deal.` };
  signPlayer(league, playerId, teamId, salary, years);
  news(league, `${teamName(teamId)} sign ${p.first} ${p.last}: ${years} yr / $${salary.toFixed(1)}M per year.`, 'signing');
  return { ok: true, mechanism };
}

/** Offseason: every contract has one year fewer. Returns the players whose deals ran out. */
export function expireContracts(league) {
  const expiring = [];
  for (const team of league.teams) {
    for (const id of team.roster) {
      const p = league.players[id];
      if (!p.contract) continue;
      p.contract.years -= 1;
      if (p.contract.years <= 0) expiring.push(id);
    }
  }
  return expiring;
}

/** CPU front offices re-sign the players worth keeping and let the rest walk. */
export function cpuResign(league, rng, expiring) {
  const userTeamId = league.mode === 'career' ? null : league.user.teamId;
  for (const id of expiring) {
    const p = league.players[id];
    if (p.teamId === userTeamId) continue;
    if (id === league.user.playerId) continue; // the career player decides for himself
    const team = teamById(league, p.teamId);
    const ask = marketValue(p);
    const keep = (overall(p) >= 72 || (p.age <= 25 && p.potential >= 74)) && payroll(league, team) + ask - (p.contract?.salary ?? 0) < CAP.LUXURY_TAX + 8;
    if (keep && rng.chance(0.85)) {
      p.contract = { salary: ask, years: askingYears(p) };
    } else {
      releasePlayer(league, id);
    }
  }
}

/**
 * One round of CPU free agency: teams with room chase the best fits; then
 * everyone fills out a 13-man roster with minimum deals and trims to 15.
 */
export function cpuFreeAgencyRound(league, rng) {
  const userTeamId = league.mode === 'career' ? null : league.user.teamId;
  const teams = league.teams.filter((t) => t.id !== userTeamId).sort((a, b) => capSpace(league, b) - capSpace(league, a));
  const pool = () => league.freeAgents.map((id) => league.players[id]).filter((p) => !p.prospect && p.id !== league.user.playerId).sort((a, b) => overall(b) - overall(a));
  for (const team of teams) {
    if (team.roster.length >= 14) continue;
    for (const p of pool().slice(0, 25)) {
      const ask = marketValue(p);
      if (!canSign(league, team, ask)) continue;
      // Competition: the player picks this team only if he likes it enough.
      if (!rng.chance(0.35 + interest(league, p, team.id) * 0.5)) continue;
      signPlayer(league, p.id, team.id, ask, askingYears(p));
      if (overall(p) >= 74) news(league, `${teamName(team.id)} sign ${p.first} ${p.last} (${overall(p)} OVR): ${askingYears(p)} yr / $${ask.toFixed(1)}M.`, 'signing');
      break;
    }
  }
  fillRosters(league, rng);
}

export function fillRosters(league, rng, { includeUser = false } = {}) {
  const userTeamId = league.mode === 'career' ? null : league.user.teamId;
  for (const team of league.teams) {
    // In the offseason the user builds his own roster — until opening night.
    if (team.id === userTeamId && league.phase !== 'regular' && !includeUser) continue;
    const short = team.roster.length < CAP.ROSTER_MIN;
    while (team.roster.length < CAP.ROSTER_MIN) {
      const best = league.freeAgents.map((id) => league.players[id]).filter((p) => !p.prospect && p.id !== league.user.playerId).sort((a, b) => overall(b) - overall(a))[0];
      if (!best) break;
      signPlayer(league, best.id, team.id, CAP.MIN_SALARY, 1, 'minimum');
    }
    if (short && team.id === userTeamId && includeUser) news(league, `The league filled your roster to ${CAP.ROSTER_MIN} with minimum contracts.`, 'signing');
    while (team.roster.length > CAP.ROSTER_MAX && team.id !== userTeamId) {
      const worst = team.roster.map((id) => league.players[id]).filter((p) => p.id !== league.user.playerId).sort((a, b) => overall(a) - overall(b))[0];
      releasePlayer(league, worst.id);
    }
  }
}
