import { createRng } from '../core/rng.js';
import { overall } from '../players/ratings.js';
import { perGame } from '../players/stats.js';
import { computeAwards, finalsMvp } from './awards.js';
import { generateCoach } from './coaches.js';
import { cpuPick, draftOrder, generateDraftClass, signDraftee } from './draft.js';
import { cpuFreeAgencyRound, cpuResign, expireContracts, fillRosters, releasePlayer } from './free-agency.js';
import { news, startSeasonSchedule, teamById, teamName } from './league.js';
import { playoffTeams } from './playoffs.js';
import { developPlayer, wantsToRetire } from './progression.js';
import { defaultRotation } from '../players/rotation.js';
import { standings } from './season.js';
import { marketValue } from './finances.js';

/**
 * The offseason, in NBA order:
 *   awards → draft (lottery, two rounds) → re-signings → free agency
 *   → training camp (development, aging, retirements) → new season
 *
 * Steps the user takes part in (their draft pick, their expiring players,
 * offers to free agents) wait for them; everything else runs itself.
 */
export const STEPS = Object.freeze(['awards', 'draft', 'resign', 'freeAgency', 'camp']);
export const FREE_AGENCY_ROUNDS = 5;

const rngFor = (league, salt) => createRng((league.seed * 131 + league.year * 17 + salt) >>> 0);
const isGmMode = (league) => league.mode !== 'career';

export function beginOffseason(league) {
  league.phase = 'offseason';
  league.offseason = { step: 'awards' };
  const awards = computeAwards(league);
  const fmvp = finalsMvp(league);
  league.history.unshift({
    year: league.year,
    champion: league.playoffs?.champion ?? null,
    runnerUp: league.playoffs?.runnerUp ?? null,
    awards: { ...awards, finalsMvp: fmvp },
    standings: standings(league).map(({ id, w, l }) => ({ id, w, l })),
  });
  // Every player's season goes into his career record.
  for (const [id, s] of Object.entries(league.seasonStats)) {
    const p = league.players[id];
    if (!p) continue;
    (p.history ??= []).push({ year: league.year, teamId: p.teamId, ovr: overall(p), line: { ...s } });
  }
  for (const [label, a] of [['MVP', awards.mvp], ['Defensive Player of the Year', awards.dpoy], ['Rookie of the Year', awards.roy]]) {
    if (a) news(league, `${label}: ${nameOf(league, a.id)} (${teamName(a.teamId)}).`, 'award');
    if (a) (league.players[a.id].awards ??= []).push({ year: league.year, award: label });
  }
  if (league.playoffs?.champion) {
    for (const id of teamById(league, league.playoffs.champion).roster) (league.players[id].rings ??= []).push(league.year);
  }
}

// ─── Draft ─────────────────────────────────────────────────────────────────

export function startDraft(league) {
  const rng = rngFor(league, 1);
  const table = standings(league).sort((a, b) => a.pct - b.pct || a.diff - b.diff).map((r) => r.id);
  const { slots, lotteryWinners } = draftOrder(rng, league, table, playoffTeams(league), league.year + 1);
  league.offseason.step = 'draft';
  league.offseason.draft = { slots, index: 0, made: [] };
  news(league, `Draft lottery: the ${teamName(lotteryWinners[0])} win the #1 pick.`, 'draft');
  runDraft(league);
}

const userPicksHere = (league, slot) => isGmMode(league) && slot.owner === league.user.teamId;

/** CPU teams pick until it's the user's turn (or the draft is over). */
export function runDraft(league) {
  const d = league.offseason.draft;
  const rng = rngFor(league, 2 + d.index);
  while (d.index < d.slots.length) {
    const slot = d.slots[d.index];
    if (userPicksHere(league, slot) && !d.autoUser) return { waiting: slot };
    const id = cpuPick(rng, league, slot.owner, league.draftClass);
    makePick(league, slot, id);
  }
  finishDraft(league);
  return { done: true };
}

export function makePick(league, slot, playerId) {
  const d = league.offseason.draft;
  signDraftee(league, playerId, slot.owner, slot);
  league.draftClass = league.draftClass.filter((id) => id !== playerId);
  d.made.push({ ...slot, playerId });
  d.index++;
  if (slot.round === 1 && slot.pick <= 5) news(league, `With pick #${slot.pick}, the ${teamName(slot.owner)} select ${nameOf(league, playerId)}.`, 'draft');
}

export function userDraftPick(league, playerId) {
  const d = league.offseason.draft;
  makePick(league, d.slots[d.index], playerId);
  return runDraft(league);
}

function finishDraft(league) {
  // Undrafted prospects become free agents; picks that were used are spent.
  for (const id of league.draftClass) {
    const p = league.players[id];
    delete p.prospect;
    p.teamId = null;
    league.freeAgents.push(id);
  }
  league.draftClass = [];
  for (const t of league.teams) t.picks = t.picks.filter((pk) => pk.year > league.year + 1);
  league.offseason.step = 'resign';
  const expiring = expireContracts(league);
  cpuResign(league, rngFor(league, 3), expiring);
  league.offseason.expiring = expiring.filter((id) => league.players[id].teamId === league.user.teamId && isGmMode(league));
  // Second-round picks and 13+ deep rosters: trim the CPU teams back to 15.
  fillRosters(league, rngFor(league, 4));
}

// ─── Re-signings and free agency ───────────────────────────────────────────

export function resignPlayer(league, id, salary = null, years = null) {
  const p = league.players[id];
  p.contract = { salary: salary ?? marketValue(p), years: years ?? (p.age <= 29 ? 3 : 1) };
  league.offseason.expiring = league.offseason.expiring.filter((x) => x !== id);
  news(league, `${teamName(p.teamId)} re-sign ${p.first} ${p.last}.`, 'signing');
}

export function letWalk(league, id) {
  releasePlayer(league, id);
  league.offseason.expiring = league.offseason.expiring.filter((x) => x !== id);
}

export function startFreeAgency(league) {
  for (const id of league.offseason.expiring ?? []) releasePlayer(league, id);
  league.offseason.expiring = [];
  league.offseason.step = 'freeAgency';
  league.offseason.faRound = 0;
  for (const t of league.teams) t.usedMle = false;
  news(league, 'Free agency opens.', 'signing');
}

/** One day of free agency for the CPU teams. Returns true when it's over. */
export function freeAgencyDay(league) {
  cpuFreeAgencyRound(league, rngFor(league, 10 + league.offseason.faRound));
  league.offseason.faRound++;
  return league.offseason.faRound >= FREE_AGENCY_ROUNDS;
}

// ─── Training camp and the new season ──────────────────────────────────────

export function startNewSeason(league) {
  const rng = rngFor(league, 99);
  // Minutes last season drive development.
  for (const p of Object.values(league.players)) {
    if (p.retired || p.prospect) continue;
    const s = league.seasonStats[p.id];
    const minutes = s ? perGame(s, 'min') : 5;
    const coach = p.teamId ? teamById(league, p.teamId).coach : null;
    const bonus = p.id === league.user.playerId ? league.career?.campBonus ?? 0 : 0;
    p.lastChange = developPlayer(rng, p, { minutes, coachDev: coach?.development ?? 50, bonus });
    if (p.id === league.user.playerId && league.career) league.career.campBonus = 0;
  }
  // Retirements (never the user's own career player).
  for (const p of Object.values(league.players)) {
    if (p.retired || p.prospect || p.id === league.user.playerId) continue;
    if (wantsToRetire(rng, p)) {
      if (overall(p) >= 80) news(league, `${p.first} ${p.last} retires after ${p.history?.length ?? 0} seasons.`, 'retire');
      if (p.teamId) releasePlayer(league, p.id);
      league.freeAgents = league.freeAgents.filter((id) => id !== p.id);
      p.retired = true;
      p.teamId = null;
    }
  }
  // Prune long-retired players to keep the save small (keep anyone with awards).
  for (const [id, p] of Object.entries(league.players)) {
    if (p.retired && !p.awards?.length && !p.rings?.length && id !== league.user.playerId) delete league.players[id];
  }
  // CPU teams that bottomed out change coaches.
  for (const t of league.teams) {
    const rec = league.teamStats[t.id];
    if (t.id !== league.user.teamId && rec && rec.w / Math.max(1, rec.w + rec.l) < 0.3 && rng.chance(0.5)) {
      t.coach = generateCoach(rng);
      news(league, `${teamName(t.id)} hire ${t.coach.name} as head coach.`, 'league');
    }
  }
  league.year++;
  for (const p of Object.values(league.players)) {
    if (p.injury && p.injury.games < 30) p.injury = null;
    p.ovrStart = overall(p);
  }
  // Opening night: every roster (the user's too) must have the league minimum.
  fillRosters(league, rng, { includeUser: true });
  for (const t of league.teams) {
    t.picks.push({ year: league.year + 2, round: 1, original: t.id }, { year: league.year + 2, round: 2, original: t.id });
    t.rotation = defaultRotation(t.roster.map((id) => league.players[id])).map((p) => p.id);
    t.usedMle = false;
  }
  league.draftClass = generateDraftClass(createRng(league.seed + league.year), league.year + 1).map((p) => {
    league.players[p.id] = p;
    return p.id;
  });
  league.offseason = null;
  startSeasonSchedule(league);
  news(league, `The ${league.year}-${String((league.year + 1) % 100).padStart(2, '0')} season tips off.`, 'league');
}

const nameOf = (league, id) => {
  const p = league.players[id];
  return p ? `${p.first} ${p.last}` : '—';
};
