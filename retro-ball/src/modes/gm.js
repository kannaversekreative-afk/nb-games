import { findTeam } from '../config/teams.js';
import { clamp } from '../core/math.js';
import { createRng } from '../core/rng.js';
import { generateCoach } from '../league/coaches.js';
import { CAP, luxuryTax, payroll, round1 } from '../league/finances.js';
import { news, teamById, teamRating, userTeam } from '../league/league.js';
import { overall } from '../players/ratings.js';

/**
 * MyGM: you run the front office. You don't play the games — you build the
 * team, and the owner judges you on his goals and the bottom line.
 *
 *   job security 0–100: goals met push it up, missed goals and losses push
 *   it down; below 15 at season's end you're fired.
 */
const ARENA_CAPACITY = 19000;

export function initGm(league) {
  league.gm = {
    security: 65,
    ticketPrice: 90,
    scoutingPoints: 60,
    seasons: [],
    ledger: newLedger(),
    goals: chooseGoals(league),
    coachPool: [],
    fired: false,
  };
}

const newLedger = () => ({ tickets: 0, media: 0, merch: 0, payroll: 0, staff: 0, tax: 0, homeGames: 0, attendance: 0 });

/** The owner's goals for the season, based on where the team stands. */
export function chooseGoals(league) {
  const team = userTeam(league);
  const ranks = league.teams.map((t) => ({ id: t.id, r: teamRating(league, t) })).sort((a, b) => b.r - a.r);
  const rank = ranks.findIndex((x) => x.id === team.id);
  const games = league.settings.seasonLength;
  const wins = (pct) => Math.round(games * pct);
  if (rank < 6) return [
    { id: 'confFinals', label: 'Reach the Conference Finals', weight: 2 },
    { id: 'wins', label: `Win ${wins(0.62)} games`, target: wins(0.62), weight: 1 },
  ];
  if (rank < 18) return [
    { id: 'playoffs', label: 'Make the playoffs', weight: 2 },
    { id: 'tax', label: 'Stay under the luxury tax', weight: 1 },
  ];
  return [
    { id: 'develop', label: 'Develop a player 24 or younger into a 75+ OVR', weight: 2 },
    { id: 'wins', label: `Win ${wins(0.35)} games`, target: wins(0.35), weight: 1 },
    { id: 'profit', label: 'Turn a profit', weight: 1 },
  ];
}

/** A home game's money: attendance from winning, hype and price; TV and merch by market. */
export function homeGameRevenue(league) {
  const gm = league.gm;
  const team = userTeam(league);
  const id = findTeam(team.id);
  const rec = league.teamStats[team.id] ?? { w: 0, l: 0 };
  const win = rec.w + rec.l ? rec.w / (rec.w + rec.l) : 0.5;
  const stars = team.roster.map((pid) => overall(league.players[pid])).filter((o) => o >= 85).length;
  const demand = (0.62 + id.market * 0.08 + win * 0.35 + stars * 0.04) * (90 / gm.ticketPrice) ** 0.9;
  const attendance = Math.round(clamp(demand, 0.3, 1) * ARENA_CAPACITY);
  return {
    attendance,
    tickets: (attendance * gm.ticketPrice) / 1e6,
    media: 1.6 + id.market * 0.35,
    merch: 0.25 + stars * 0.15 + id.market * 0.08,
  };
}

/** Book one game's income and costs (called for every user-team game). */
export function bookGame(league, game) {
  if (!league.gm) return;
  const gm = league.gm;
  const team = userTeam(league);
  const games = league.settings.seasonLength;
  gm.ledger.payroll += payroll(league, team) / games;
  gm.ledger.staff += (team.coach.salary + 4) / games;
  if (game.home === team.id) {
    const r = homeGameRevenue(league);
    gm.ledger.tickets += r.tickets;
    gm.ledger.media += r.media;
    gm.ledger.merch += r.merch;
    gm.ledger.attendance += r.attendance;
    gm.ledger.homeGames++;
  } else {
    gm.ledger.media += 0.8;
  }
}

export const revenue = (l) => l.tickets + l.media + l.merch;
export const expenses = (l) => l.payroll + l.staff + l.tax;

/**
 * End of season: pay the tax, grade the goals, move job security.
 * Returns the review shown to the user.
 */
export function seasonReview(league) {
  const gm = league.gm;
  const team = userTeam(league);
  gm.ledger.tax = luxuryTax(payroll(league, team));
  const profit = revenue(gm.ledger) - expenses(gm.ledger);
  const rec = league.teamStats[team.id] ?? { w: 0, l: 0 };
  const results = gm.goals.map((g) => ({ ...g, met: goalMet(league, g, profit, rec) }));
  let change = 0;
  for (const r of results) change += (r.met ? 9 : -11) * r.weight;
  change += clamp(profit / 4, -6, 6);
  gm.security = clamp(Math.round(gm.security + change), 0, 100);
  const review = { year: league.year, record: `${rec.w}-${rec.l}`, profit: round1(profit), ledger: { ...gm.ledger }, goals: results, security: gm.security, change: Math.round(change) };
  gm.seasons.unshift(review);
  if (gm.security < 15) {
    gm.fired = true;
    news(league, `The ${findTeam(team.id).name} have fired their general manager.`, 'league');
  }
  gm.ledger = newLedger();
  gm.scoutingPoints = 60;
  return review;
}

function goalMet(league, g, profit, rec) {
  const team = userTeam(league);
  const po = league.playoffs;
  const reached = (round) => po?.series.some((s) => s.round >= round && (s.high === team.id || s.low === team.id));
  switch (g.id) {
    case 'confFinals': return reached(2);
    case 'playoffs': return reached(0);
    case 'wins': return rec.w >= g.target;
    case 'tax': return payroll(league, team) <= CAP.LUXURY_TAX;
    case 'profit': return profit > 0;
    case 'develop': return team.roster.some((id) => league.players[id].age <= 24 && overall(league.players[id]) >= 75);
    default: return false;
  }
}

/** Coaches available to hire this offseason. */
export function coachCandidates(league) {
  const gm = league.gm;
  if (!gm.coachPool.length) {
    const rng = createRng(league.seed + league.year * 3);
    gm.coachPool = Array.from({ length: 5 }, () => generateCoach(rng));
  }
  return gm.coachPool;
}

export function hireCoach(league, index) {
  const coach = league.gm.coachPool.splice(index, 1)[0];
  const team = userTeam(league);
  news(league, `${findTeam(team.id).city} hire ${coach.name} as head coach.`, 'league');
  team.coach = coach;
}

/**
 * Scouting: a prospect's ratings are a guess until you scout him. Each
 * scouting trip (10 points) narrows the range.
 */
export const SCOUT_COST = 10;

export function scoutProspect(league, playerId) {
  const p = league.players[playerId];
  if (!p.prospect || p.prospect.scouted >= 3 || league.gm.scoutingPoints < SCOUT_COST) return false;
  league.gm.scoutingPoints -= SCOUT_COST;
  p.prospect.scouted++;
  return true;
}

/** What your scouts think a prospect is: a range that narrows with scouting. */
export function scoutedView(league, p) {
  if (!league.gm || !p.prospect) return { ovr: [overall(p), overall(p)], pot: [p.potential, p.potential] };
  const err = [9, 6, 3, 0][p.prospect.scouted ?? 0];
  // A stable per-player bias so the guess doesn't change on every render.
  const bias = ((parseInt(p.id.slice(1, 7), 36) % 11) - 5) / 5;
  const ovr = overall(p) + Math.round(bias * err * 0.5);
  const pot = p.potential + Math.round(-bias * err * 0.7);
  return { ovr: [ovr - err, ovr + err], pot: [pot - err, pot + err] };
}

/** Player happiness: playing time vs his own sense of his worth, and winning. */
export function morale(league, p) {
  const team = teamById(league, p.teamId);
  if (!team) return 50;
  const s = league.seasonStats[p.id];
  const mpg = s?.gp ? s.min / s.gp : 0;
  const rank = team.roster.map((id) => league.players[id]).sort((a, b) => overall(b) - overall(a)).indexOf(p);
  const expect = [34, 32, 30, 28, 26, 22, 18, 14, 10, 6, 4, 2, 0][rank] ?? 0;
  const rec = league.teamStats[team.id];
  const win = rec && rec.w + rec.l ? rec.w / (rec.w + rec.l) : 0.5;
  return Math.round(clamp(60 + (mpg - expect) * 2 + (win - 0.5) * 50, 0, 100));
}
