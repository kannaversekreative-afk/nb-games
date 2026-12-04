/**
 * Regular-season schedule. Every team plays every other team home and
 * away (58 games), the rest of an 82-game season comes from extra
 * conference matchups, as in the NBA. Shorter seasons are supported.
 *
 * Games are packed into days so no team plays twice in a day.
 */
export const SEASON_LENGTHS = Object.freeze([82, 58, 29, 14]);

export function makeSchedule(rng, teams, gamesPerTeam = 82) {
  const ids = teams.map((t) => t.id);
  const conf = Object.fromEntries(teams.map((t) => [t.id, t.conference]));
  const matchups = [];
  const add = (home, away) => matchups.push({ home, away });

  if (gamesPerTeam >= 58) {
    for (let i = 0; i < ids.length; i++) for (let j = 0; j < ids.length; j++) if (i !== j) add(ids[i], ids[j]);
    // Extra games against conference rivals until everyone reaches the target.
    const need = Object.fromEntries(ids.map((id) => [id, gamesPerTeam - 58]));
    for (let pass = 0; pass < 40 && Object.values(need).some((n) => n > 0); pass++) {
      const order = shuffle(rng, ids.slice());
      for (const a of order) {
        if (need[a] <= 0) continue;
        const b = shuffle(rng, ids.filter((x) => x !== a && conf[x] === conf[a] && need[x] > 0))[0];
        if (!b) continue;
        if (rng.chance(0.5)) add(a, b);
        else add(b, a);
        need[a]--;
        need[b]--;
      }
    }
  } else {
    // Short seasons: the first N rounds of a round robin, so every team plays exactly N.
    // Home court goes to whichever side has had fewer home games so far.
    const homes = Object.fromEntries(ids.map((id) => [id, 0]));
    for (const round of roundRobin(rng, ids).slice(0, gamesPerTeam)) {
      for (const [a, b] of round) {
        const aHome = homes[a] < homes[b] || (homes[a] === homes[b] && rng.chance(0.5));
        const g = aHome ? { home: a, away: b } : { home: b, away: a };
        homes[g.home]++;
        matchups.push(g);
      }
    }
  }
  return packIntoDays(rng, matchups);
}

/** Circle-method round robin: n−1 rounds of pairings in which every team plays once. */
function roundRobin(rng, ids) {
  const list = shuffle(rng, ids.slice());
  const n = list.length;
  const rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const round = [];
    for (let i = 0; i < n / 2; i++) {
      round.push([list[i], list[n - 1 - i]]);
    }
    rounds.push(round);
    list.splice(1, 0, list.pop()); // rotate everyone but the first team
  }
  return rounds;
}

/** Greedy day packing: shuffle, then fill each day with games between teams that are free. */
function packIntoDays(rng, matchups) {
  const remaining = shuffle(rng, matchups.slice());
  const schedule = [];
  let day = 0;
  while (remaining.length) {
    const busy = new Set();
    const cap = 6 + Math.floor(rng.next() * 9); // a real slate: 6–14 games a night
    for (let i = 0; i < remaining.length && busy.size < cap * 2; ) {
      const g = remaining[i];
      if (busy.has(g.home) || busy.has(g.away)) {
        i++;
        continue;
      }
      busy.add(g.home);
      busy.add(g.away);
      schedule.push({ id: `g${schedule.length}`, day, home: g.home, away: g.away, result: null });
      remaining.splice(i, 1);
    }
    day++;
  }
  return schedule;
}

function shuffle(rng, list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
