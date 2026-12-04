import { smallLineup } from '../players/rotation.js';
import { Player } from './player.js';

/**
 * A team in a live match: who is on the floor, who is on the bench, which
 * hoop it attacks, score, fouls and timeouts.
 *
 * @param {object} identity   entry from config/teams.js
 * @param {object[]} rotation league player data in rotation order (starters first)
 * @param {number} index      0 = home, 1 = away
 * @param {number} size       players per side (0–5)
 */
export function createTeam(identity, rotation, index, size, attacking, defending) {
  const team = {
    def: identity,
    index,
    abbr: identity.abbr,
    colors: identity.colors,
    attacking,
    defending,
    score: 0,
    teamFouls: 0,
    /** Fouls committed in the last two minutes of the current period (for the bonus rule). */
    lateFouls: 0,
    timeouts: 7,
    players: [],
    bench: [],
    /** Points per quarter, for the box score. */
    periodScores: [],
  };
  if (size === 0) return team;
  const starters = size === 5 ? rotation.slice(0, 5) : smallLineup(rotation, size);
  const benchData = size === 5 ? rotation.slice(5, 13) : [];
  team.players = starters.map((data, slot) => new Player(data, team, slot));
  team.bench = benchData.map((data, i) => new Player(data, team, 5 + i));
  for (const p of team.players) {
    p.onCourt = true;
    p.stats.gs = 1;
  }
  return team;
}

/** Everyone who dressed for the game, on the floor or not (for the box score). */
export const allPlayers = (team) => [...team.players, ...team.bench];
