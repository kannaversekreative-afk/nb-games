import { draft } from './draft.js';
import { freeAgents } from './free-agents.js';
import { frontOffice } from './front-office.js';
import { home } from './home.js';
import { leagueScreen } from './league.js';
import { myPlayer } from './my-player.js';
import { playoffs } from './playoffs.js';
import { roster } from './roster.js';
import { schedule } from './schedule.js';
import { standingsScreen } from './standings.js';
import { stats } from './stats.js';
import { trade } from './trade.js';

export const SCREENS = { home, myPlayer, roster, frontOffice, schedule, standings: standingsScreen, stats, trade, freeAgents, draft, playoffs, league: leagueScreen };

/** Which tabs each mode gets. */
export function tabsFor(league) {
  const post = league.playoffs || league.history.length ? ['playoffs'] : [];
  if (league.mode === 'career') return ['home', 'myPlayer', 'roster', 'schedule', 'standings', 'stats', ...post, 'league'];
  const gm = league.mode === 'gm' ? ['frontOffice'] : [];
  return ['home', 'roster', ...gm, 'schedule', 'standings', 'stats', 'trade', 'freeAgents', 'draft', ...post, 'league'];
}
