import { generatePeople, DEFAULT_LEAGUE_SEED } from './generate-league.js';
import { defaultRotation } from '../players/rotation.js';

/**
 * The default league (fixed seed) used by exhibition games, and as the
 * starting point of a new Franchise / MyGM / Career save.
 */
let cache = null;

export function defaultPeople() {
  cache ??= generatePeople(DEFAULT_LEAGUE_SEED);
  return cache;
}

/** Rotation-ordered player data for a team in a people set (default league if omitted). */
export function rotationFor(teamId, people = defaultPeople()) {
  const team = people.teams.find((t) => t.id === teamId) ?? people.teams[0];
  if (team.rotation?.length) return team.rotation.map((id) => people.players[id]).filter(Boolean);
  return defaultRotation(team.roster.map((id) => people.players[id]));
}
