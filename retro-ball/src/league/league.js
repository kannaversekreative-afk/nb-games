import { TEAMS, findTeam } from '../config/teams.js';
import { createRng } from '../core/rng.js';
import { overall } from '../players/ratings.js';
import { generateCoach } from './coaches.js';
import { generateDraftClass } from './draft.js';
import { DEFAULT_LEAGUE_SEED, generatePeople } from './generate-league.js';
import { defaultRotation } from '../players/rotation.js';
import { makeSchedule } from './schedule.js';

/**
 * The league save: everything a season mode needs, as plain JSON.
 *
 *   phase: regular → playoffs → offseason steps (see offseason.js) → regular
 */
export const LEAGUE_VERSION = 1;

export function createLeague({
  mode = 'franchise',
  userTeamId = 'nightcats',
  seed = DEFAULT_LEAGUE_SEED,
  randomRosters = false,
  seasonLength = 82,
  quarterMinutes = 3,
  difficulty = 'pro',
  startYear = 2026,
} = {}) {
  const rosterSeed = randomRosters ? seed : DEFAULT_LEAGUE_SEED;
  const people = generatePeople(rosterSeed);
  const rng = createRng(seed ^ 0x5bd1e995);
  const league = {
    version: LEAGUE_VERSION,
    mode,
    seed,
    year: startYear,
    phase: 'regular',
    day: 0,
    settings: { seasonLength, quarterMinutes, difficulty },
    user: { teamId: userTeamId, playerId: null },
    teams: people.teams.map((t) => ({
      id: t.id,
      roster: t.roster,
      rotation: [],
      coach: generateCoach(rng),
      picks: [startYear + 1, startYear + 2].flatMap((year) => [1, 2].map((round) => ({ year, round, original: t.id }))),
    })),
    players: people.players,
    freeAgents: people.freeAgents,
    schedule: [],
    playoffs: null,
    seasonStats: {},
    teamStats: {},
    gameLogs: {},
    history: [],
    news: [],
    draftClass: [],
    offseason: null,
    tradeDeadlineDay: 0,
  };
  // The league starts mid-history: its 19- and 20-year-olds are this season's rookie class.
  for (const p of Object.values(league.players)) if (p.teamId && p.age <= 20 && !p.draft) p.draft = { year: startYear, pick: null, round: 1, team: p.teamId };
  for (const team of league.teams) team.rotation = defaultRotation(rosterOf(league, team)).map((p) => p.id);
  startSeasonSchedule(league);
  league.draftClass = generateDraftClass(createRng(seed + startYear), startYear + 1).map((p) => {
    league.players[p.id] = p;
    return p.id;
  });
  news(league, `The ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')} season tips off.`, 'league');
  return league;
}

export function startSeasonSchedule(league) {
  const rng = createRng(league.seed * 31 + league.year);
  const identities = league.teams.map((t) => findTeam(t.id));
  league.schedule = makeSchedule(rng, identities, league.settings.seasonLength);
  league.day = 0;
  league.phase = 'regular';
  league.playoffs = null;
  league.seasonStats = {};
  league.teamStats = {};
  league.gameLogs = {};
  const lastDay = league.schedule.reduce((m, g) => Math.max(m, g.day), 0);
  league.tradeDeadlineDay = Math.floor(lastDay * 0.6);
}

// ─── Accessors ─────────────────────────────────────────────────────────────

export const teamById = (league, id) => league.teams.find((t) => t.id === id);
export const identity = (id) => findTeam(id);
export const userTeam = (league) => teamById(league, league.user.teamId);
export const rosterOf = (league, team) => team.roster.map((id) => league.players[id]).filter(Boolean);
export const seasonLabel = (year) => `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
export const teamName = (id) => {
  const t = findTeam(id);
  return `${t.city} ${t.name}`;
};

/**
 * The team's rotation for tonight: the coach's order (or the user's), with
 * injured players pulled out and the order refreshed if it's gone stale.
 */
export function gameRotation(league, team) {
  const roster = rosterOf(league, team);
  const byId = new Map(roster.map((p) => [p.id, p]));
  let order = team.rotation.map((id) => byId.get(id)).filter(Boolean);
  for (const p of roster) if (!order.includes(p)) order.push(p);
  const isUser = team.id === league.user.teamId && league.mode !== 'career';
  if (!isUser) order = defaultRotation(roster);
  const healthy = order.filter((p) => !p.injury);
  const hurt = order.filter((p) => p.injury);
  return healthy.length >= 8 ? healthy : [...healthy, ...hurt];
}

/** Team overall: weighted toward the top of the rotation, like a real power ranking. */
export function teamRating(league, team) {
  const r = defaultRotation(rosterOf(league, team)).slice(0, 10).map(overall);
  const w = [1.4, 1.3, 1.2, 1.1, 1, 0.8, 0.7, 0.6, 0.4, 0.3];
  let s = 0;
  let ws = 0;
  r.forEach((v, i) => {
    s += v * w[i];
    ws += w[i];
  });
  return Math.round(s / ws);
}

export function news(league, text, type = 'league', extra = {}) {
  league.news.unshift({ year: league.year, day: league.day, text, type, ...extra });
  if (league.news.length > 120) league.news.length = 120;
}

export const allTeamIds = () => TEAMS.map((t) => t.id);
