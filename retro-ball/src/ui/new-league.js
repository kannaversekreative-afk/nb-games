import { DIFFICULTY } from '../config/difficulty.js';
import { TEAMS } from '../config/teams.js';
import { ARCHETYPES, archetypesFor } from '../players/archetypes.js';
import { FACIAL_HAIR, HAIR_STYLES, SKIN_TONES } from '../players/appearance.js';
import { POSITIONS, POSITION_HEIGHT } from '../players/ratings.js';
import { SEASON_LENGTHS } from '../league/schedule.js';
import { esc } from './hub/format.js';

/**
 * Menu screens for the season modes: save slots and the new-league wizard
 * (pick a team — or, in Player Career, create yourself).
 */
export const MODE_LABELS = Object.freeze({ career: 'Player Career', franchise: 'Franchise', gm: 'MyGM' });
const MODE_BLURB = {
  career: 'Be one player. Get drafted, earn minutes, upgrade your game, chase rings.',
  franchise: 'Run a team and play its games. Trades, the draft, free agency, seasons on end.',
  gm: 'Run the front office. The owner sets goals, the money has to add up, and you can be fired.',
};

export function defaultSetup(mode, slot) {
  return {
    mode,
    slot,
    team: 'nightcats',
    seasonLength: 82,
    quarterMinutes: 3,
    difficulty: 'pro',
    randomRosters: false,
    career: { first: 'Rookie', last: 'Phenom', pos: 'SG', height: POSITION_HEIGHT.SG, archetype: 'shotCreator', skin: 3, hairStyle: 2, facialHair: 0, number: 1 },
  };
}

export function slotsScreen(mode, saves, confirmSlot = null) {
  const rows = saves.map((s) => {
    if (s.empty) return `<div class="slot-row"><span>Slot ${s.slot} — empty</span><button data-go="newSlot" data-slot="${s.slot}" class="primary">New ${MODE_LABELS[mode]}</button></div>`;
    const team = TEAMS.find((t) => t.id === s.teamId);
    return `<div class="slot-row"><span>Slot ${s.slot} — <b>${MODE_LABELS[s.mode] ?? s.mode}</b> · ${esc(team?.abbr ?? '')} · ${s.year}-${String((s.year + 1) % 100).padStart(2, '0')}</span>
      <span><button data-go="continue" data-slot="${s.slot}" class="primary">Continue</button><button data-go="newSlot" data-slot="${s.slot}">Overwrite</button>${s.slot === confirmSlot ? `<button data-go="confirmDelete" data-slot="${s.slot}" class="small danger">Really delete?</button>` : `<button data-go="deleteSlot" data-slot="${s.slot}" class="small">Delete</button>`}</span></div>`;
  });
  return `<h2>${MODE_LABELS[mode]}</h2><p class="tagline">${MODE_BLURB[mode]}</p>
    <div class="slots">${rows.join('')}</div>
    <nav class="menu row"><button data-go="title">Back</button><label class="file-btn">Import save<input type="file" accept=".json,application/json" data-go="import" hidden></label></nav>`;
}

export function newLeagueScreen(s) {
  const team = TEAMS.find((t) => t.id === s.team);
  const c = s.career;
  const rows = [];
  if (s.mode === 'career') {
    rows.push(
      `<div class="option"><span class="option-label">Name</span><input class="text" data-input="first" value="${esc(c.first)}" maxlength="14" aria-label="First name"><input class="text" data-input="last" value="${esc(c.last)}" maxlength="14" aria-label="Last name"></div>`,
      option('pos', 'Position', c.pos),
      option('height', 'Height', `${Math.floor(c.height / 12)}'${c.height % 12}"`),
      option('archetype', 'Archetype', ARCHETYPES[c.archetype].label),
      option('skin', 'Skin', `<i class="swatch" style="background:${SKIN_TONES[c.skin]}"></i>`),
      option('hairStyle', 'Hair', words(HAIR_STYLES[c.hairStyle])),
      option('facialHair', 'Facial hair', words(FACIAL_HAIR[c.facialHair])),
      option('number', 'Jersey #', c.number),
    );
  } else {
    rows.push(option('team', 'Your team', `${team.city} ${team.name}`, team.colors.primary));
  }
  rows.push(
    option('seasonLength', 'Season', `${s.seasonLength} games`),
    ...(s.mode !== 'gm' ? [option('quarterMinutes', 'Live quarter', `${s.quarterMinutes} min`)] : []),
    option('difficulty', 'Difficulty', DIFFICULTY[s.difficulty].label),
    option('randomRosters', 'Rosters', s.randomRosters ? 'Random league' : 'Default league'),
  );
  return `<h2>New ${MODE_LABELS[s.mode]}</h2><div class="options">${rows.join('')}</div>
    <nav class="menu row"><button data-go="mode" data-mode="${s.mode}">Back</button><button data-go="createLeague" class="primary">Start</button></nav>`;
}

/** 'flatTop' → 'Flat top'. */
const words = (id) => id.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());

function option(key, label, value, swatch) {
  return `<div class="option"><span class="option-label">${label}</span>
    <button class="arrow" data-cycle="league.${key}" data-dir="-1" aria-label="Previous ${label}">◀</button>
    <span class="option-value">${swatch ? `<i class="swatch" style="background:${swatch}"></i>` : ''}${value}</span>
    <button class="arrow" data-cycle="league.${key}" data-dir="1" aria-label="Next ${label}">▶</button></div>`;
}

export function cycleLeague(s, key, dir) {
  const wrap = (list, v) => list[(list.indexOf(v) + dir + list.length) % list.length];
  const c = s.career;
  switch (key) {
    case 'team': s.team = wrap(TEAMS.map((t) => t.id), s.team); break;
    case 'seasonLength': s.seasonLength = wrap(SEASON_LENGTHS, s.seasonLength); break;
    case 'quarterMinutes': s.quarterMinutes = wrap([2, 3, 4, 5, 6], s.quarterMinutes); break;
    case 'difficulty': s.difficulty = wrap(Object.keys(DIFFICULTY), s.difficulty); break;
    case 'randomRosters': s.randomRosters = !s.randomRosters; break;
    case 'pos':
      c.pos = wrap(POSITIONS, c.pos);
      c.height = POSITION_HEIGHT[c.pos];
      if (!archetypesFor(c.pos).includes(c.archetype)) c.archetype = archetypesFor(c.pos)[0];
      break;
    case 'height': {
      const base = POSITION_HEIGHT[c.pos];
      c.height = Math.max(base - 3, Math.min(base + 3, c.height + dir));
      break;
    }
    case 'archetype': c.archetype = wrap(archetypesFor(c.pos), c.archetype); break;
    case 'skin': c.skin = (c.skin + dir + SKIN_TONES.length) % SKIN_TONES.length; break;
    case 'hairStyle': c.hairStyle = (c.hairStyle + dir + HAIR_STYLES.length) % HAIR_STYLES.length; break;
    case 'facialHair': c.facialHair = (c.facialHair + dir + FACIAL_HAIR.length) % FACIAL_HAIR.length; break;
    case 'number': c.number = (c.number + dir + 100) % 100; break;
    default: break;
  }
}
