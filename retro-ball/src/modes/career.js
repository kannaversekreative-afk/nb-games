import { clamp } from '../core/math.js';
import { createRng } from '../core/rng.js';
import { ARCHETYPES } from '../players/archetypes.js';
import { generatePlayer } from '../players/generate.js';
import { RATING_KEYS, clampRating, overall } from '../players/ratings.js';
import { gameScore } from '../players/stats.js';
import { rookieContract, marketValue } from '../league/finances.js';
import { interest } from '../league/free-agency.js';
import { news, teamById, teamName, teamRating } from '../league/league.js';
import { defaultRotation, TARGET_MINUTES } from '../players/rotation.js';

/**
 * Player Career: you are one player. You play only your own minutes, earn
 * XP from performance and practice, spend it on your ratings (up to your
 * potential), and your role, contract and legacy follow what you do.
 */

/** Create the user's player as a 19-year-old prospect and put him in the league via draft night. */
export function createCareer(league, { first, last, pos, height, archetype, look, number = 1 }) {
  const rng = createRng(league.seed + 1234);
  const p = generatePlayer(rng, { pos, target: 64, age: 19, archetype });
  Object.assign(p, { first, last, height, number, look: { ...p.look, ...look } });
  p.potential = 88 + Math.floor(rng.next() * 6);
  p.tendencies = { ...ARCHETYPES[archetype].tendencies, usage: 55 };
  league.players[p.id] = p;
  league.user.playerId = p.id;

  // Draft night: a lottery team takes him.
  const bottom = league.teams.map((t) => ({ t, r: teamRating(league, t) })).sort((a, b) => a.r - b.r).slice(0, 8);
  const pickIndex = Math.floor(rng.next() * bottom.length);
  const team = bottom[pickIndex].t;
  const pick = pickIndex + 1;
  p.teamId = team.id;
  p.contract = rookieContract(pick);
  p.draft = { year: league.year, pick, round: 1, team: team.id };
  p.ovrStart = overall(p);
  team.roster.push(p.id);
  league.user.teamId = team.id;
  team.rotation = defaultRotation(team.roster.map((id) => league.players[id])).map((x) => x.id);
  league.career = { xp: 150, trainedDay: -1, campBonus: 0, offers: null, fame: 0 };
  news(league, `With the #${pick} pick, the ${teamName(team.id)} select ${first} ${last}.`, 'draft');
  return p;
}

export const careerPlayer = (league) => league.players[league.user.playerId];

/** Cost in XP to raise a rating by one: cheap early, expensive near the top. */
export function upgradeCost(value) {
  return Math.round(20 + Math.max(0, value - 55) * 2.2 + Math.max(0, value - 80) * 4);
}

/** Spend XP on a rating. Your overall can't pass your potential. */
export function upgradeRating(league, key) {
  const p = careerPlayer(league);
  const c = league.career;
  const cost = upgradeCost(p.ratings[key]);
  if (!RATING_KEYS.includes(key) || c.xp < cost || p.ratings[key] >= 99) return { ok: false, reason: c.xp < cost ? `Need ${cost} XP.` : 'Maxed out.' };
  const before = p.ratings[key];
  p.ratings[key] = clampRating(before + 1);
  if (overall(p) > p.potential) {
    p.ratings[key] = before;
    return { ok: false, reason: `That would take you past your potential (${p.potential}).` };
  }
  c.xp -= cost;
  return { ok: true };
}

/** XP for a game: what you did (Game Score), whether you won, and big nights. */
export function xpForGame(line, won) {
  if (!line?.gp) return 5;
  const gs = gameScore(line);
  return Math.round(clamp(10 + gs * 3, 5, 120) + (won ? 15 : 0) + (line.pts >= 30 ? 20 : 0) + (line.pts >= 10 && line.oreb + line.dreb >= 10 ? 10 : 0));
}

export function awardGameXp(league, game) {
  const p = careerPlayer(league);
  if (!p || !game.result) return 0;
  const log = league.gameLogs[p.id]?.find((g) => g.gameId === game.id);
  const home = game.home === p.teamId;
  const won = home ? game.result.home > game.result.away : game.result.away > game.result.home;
  const xp = xpForGame(log?.line, won);
  league.career.xp += xp;
  league.career.fame += Math.max(0, Math.round((log?.line.pts ?? 0) / 5));
  return xp;
}

/** Practice once a day: a little XP. */
export function practice(league) {
  const c = league.career;
  if (c.trainedDay === league.day) return { ok: false, reason: 'You already practiced today.' };
  c.trainedDay = league.day;
  c.xp += 25;
  return { ok: true, xp: 25 };
}

/** Where the coach has you: rotation slot, label and expected minutes. */
export function role(league) {
  const p = careerPlayer(league);
  const team = teamById(league, p.teamId);
  const order = defaultRotation(team.roster.map((id) => league.players[id]));
  const slot = order.indexOf(p);
  const label = slot < 5 ? 'Starter' : slot === 5 ? 'Sixth Man' : slot < 9 ? 'Rotation' : 'Bench';
  return { slot, label, minutes: TARGET_MINUTES[slot] ?? 0 };
}

/** Offseason with an expiring deal: offers from your team and a few others. */
export function contractOffers(league) {
  const p = careerPlayer(league);
  const value = marketValue(p);
  const rng = createRng(league.seed + league.year * 5);
  const teams = league.teams.filter((t) => t.id !== p.teamId).sort(() => rng.next() - 0.5).slice(0, 3);
  const offers = [{ teamId: p.teamId, salary: Math.round(value * 10) / 10, years: 4 }];
  for (const t of teams) offers.push({ teamId: t.id, salary: Math.round(value * (0.85 + interest(league, p, t.id) * 0.35) * 10) / 10, years: 2 + Math.floor(rng.next() * 3) });
  return offers;
}

export function acceptOffer(league, offer) {
  const p = careerPlayer(league);
  const from = teamById(league, p.teamId);
  if (offer.teamId !== p.teamId) {
    from.roster = from.roster.filter((id) => id !== p.id);
    from.rotation = from.rotation.filter((id) => id !== p.id);
    teamById(league, offer.teamId).roster.push(p.id);
    news(league, `${p.first} ${p.last} signs with the ${teamName(offer.teamId)}.`, 'signing');
  }
  p.teamId = offer.teamId;
  p.contract = { salary: offer.salary, years: offer.years };
  league.user.teamId = offer.teamId;
  league.career.offers = null;
}
