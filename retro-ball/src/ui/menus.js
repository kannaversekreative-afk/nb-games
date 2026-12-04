import { DIFFICULTY } from '../config/difficulty.js';
import { TEAMS } from '../config/teams.js';
import { createLeague } from '../league/league.js';
import { deleteSave, importLeague, listSaves, loadLeague, saveLeague } from '../league/storage.js';
import { createCareer } from '../modes/career.js';
import { prepareMode } from '../modes/session.js';
import { overall } from '../players/ratings.js';
import { esc } from './hub/format.js';
import { cycleLeague, defaultSetup, newLeagueScreen, slotsScreen } from './new-league.js';
import { loadSettings, saveSettings } from './settings.js';

/**
 * Menu screens: title, quick-game setup, the season-mode slots and wizard,
 * controls, pause (with timeouts and substitutions) and the final box score.
 * Pure DOM; the game loop talks to it only through the callbacks.
 */
export function createMenus(root, { onStart, onResume, onRestart, onQuit, onOpenLeague, onLeagueGameDone, onToggleSound, isMuted, onClick }) {
  let settings = loadSettings();
  /** New-league wizard state. */
  let wizard = null;
  let mode = 'franchise';
  let notice = '';
  let confirmDelete = null;
  /** Pause-menu substitution pick: the player on the floor waiting for a replacement. */
  let subOut = null;

  const screens = {
    title: () => `
      <div class="logo" aria-label="Retro Ball">
        <span class="logo-retro">RETRO</span><span class="logo-ball">BALL</span>
      </div>
      <p class="tagline">Real ball physics. Real blocks.</p>
      <nav class="menu">
        <button data-go="setup" class="primary">Play Game</button>
        <button data-go="mode" data-mode="career">Player Career</button>
        <button data-go="mode" data-mode="franchise">Franchise</button>
        <button data-go="mode" data-mode="gm">MyGM</button>
        <button data-go="practice">Shootaround</button>
        <button data-go="spectate">Watch CPU vs CPU</button>
        <button data-go="controls">How to Play</button>
        <button data-go="sound" class="small">${isMuted() ? 'Sound: Off' : 'Sound: On'}</button>
      </nav>`,

    setup: () => {
      const home = TEAMS.find((t) => t.id === settings.home);
      const away = TEAMS.find((t) => t.id === settings.away);
      return `
      <h2>Game Setup</h2>
      <div class="options">
        ${optionRow('home', 'Your Team', teamLabel(home), home.colors.primary)}
        ${optionRow('away', 'Opponent', teamLabel(away), away.colors.primary)}
        ${optionRow('teamSize', 'Players', `${settings.teamSize} on ${settings.teamSize}`)}
        ${optionRow('quarterMinutes', 'Quarter', `${settings.quarterMinutes} min`)}
        ${optionRow('difficulty', 'Difficulty', DIFFICULTY[settings.difficulty].label)}
      </div>
      <nav class="menu row">
        <button data-go="title">Back</button>
        <button data-go="start" class="primary">Tip Off</button>
      </nav>`;
    },

    slots: () => slotsScreen(mode, listSaves(), confirmDelete) + noticeHtml(),

    newLeague: () => newLeagueScreen(wizard) + noticeHtml(),

    building: () => `<h2>Building the league…</h2><p class="tagline">30 teams, ${wizard.seasonLength}-game schedule, a draft class.</p>`,

    controls: () => `
      <h2>How to Play</h2>
      <div class="controls-grid">
        <div>
          <h3>Offense</h3>
          <p><b>Move</b> stick · WASD · arrows</p>
          <p><b>Shoot</b> hold <kbd>J</kbd> / SHOOT, release at the top of your jump. Tap for a pump fake.</p>
          <p><b>Drive</b> shoot near the rim on the move for a layup or dunk.</p>
          <p><b>Pass</b> <kbd>K</kbd> / PASS — aim with the stick, or let it find the open man. Inbounding, PASS throws it in (5 seconds!).</p>
          <p><b>Turbo</b> hold <kbd>Shift</kbd> / TURBO. It burns energy.</p>
          <p><b>Dribble moves</b> <kbd>U</kbd> / MOVE (or flick the right stick). Stick sideways = crossover (behind the back or spin at full speed), toward the rim = hesitation, away = stepback. Catch a defender leaning the wrong way and his ankles go. Spam moves and you get slow.</p>
          <p><b>Heat</b> makes heat you up, misses cool you down. Get to TAKEOVER and your green window opens up.</p>
        </div>
        <div>
          <h3>Defense</h3>
          <p><b>Jump / Block</b> <kbd>J</kbd> / JUMP. Your hand has to meet the ball before it peaks.</p>
          <p><b>Steal</b> <kbd>K</kbd> / STEAL — reach from the ball side.</p>
          <p><b>Switch</b> <kbd>I</kbd> / SWITCH to the defender nearest the ball.</p>
          <p>Jump <i>into</i> a shooter and it's a foul. Straight up is clean. Get in front of a driver to draw the charge.</p>
        </div>
      </div>
      <div class="controls-grid">
        <div>
          <h3>On a phone or tablet</h3>
          <p><b>Shoot</b> hold SHOOT and let go at the top of the jump. A quick tap still shoots — it just lets go early.</p>
          <p><b>Sprint</b> push the stick all the way out.</p>
          <p><b>Moves</b> tap MOVE with the stick pointing where you want to go.</p>
        </div>
        <div>
          <h3>Assists</h3>
          <p><b>Defense</b> take your thumb off the stick and your player keeps guarding his man.</p>
          <p><b>Your man</b> you stay on the player you're guarding; SWITCH jumps to whoever is nearest the ball.</p>
        </div>
      </div>
      <p class="note">After every make the other team takes it out under the basket — get back and pick up. Timeouts and subs are in the pause menu (<kbd>Esc</kbd> or ⏸).</p>
      <nav class="menu row"><button data-go="title">Back</button></nav>`,

    pause: (match) => {
      const human = match.humanTeam >= 0 && match.mode !== 'practice' ? match.teams[match.humanTeam] : null;
      return `
      <h2>Paused</h2>
      <nav class="menu">
        <button data-go="resume" class="primary">Resume</button>
        ${human ? `<button data-go="timeout" ${human.timeouts > 0 ? '' : 'disabled'}>Timeout (${human.timeouts} left)</button>` : ''}
        ${human && human.bench.length && !match.lockedPlayerId ? '<button data-go="subs">Substitutions</button>' : ''}
        ${match.mode === 'league' ? '' : '<button data-go="restart">Restart</button>'}
        <button data-go="sound" class="small">${isMuted() ? 'Sound: Off' : 'Sound: On'}</button>
        <button data-go="quit">${match.mode === 'league' ? 'Leave Game (not recorded)' : 'Quit to Menu'}</button>
      </nav>${noticeHtml()}`;
    },

    subs: (match) => {
      const team = match.teams[match.humanTeam];
      const queued = new Set(match.subQueue.filter((s) => s.team === team).flatMap((s) => [s.out, s.in]));
      const row = (p, act) => `<button class="sub-row ${p === subOut ? 'on' : ''} ${queued.has(p) ? 'queued' : ''}" data-go="${act}" data-id="${esc(p.id)}">
        <span class="pos">${p.position}</span><span class="nm">${esc(p.name)}</span><span>${overall(p.data)}</span>
        <span class="energy"><i style="width:${Math.round(p.stamina * 100)}%"></i></span><span>${p.stats.pts}p ${p.stats.pf}f</span></button>`;
      return `<h2>Substitutions</h2>
        <p class="tagline">${subOut ? `Who replaces ${esc(subOut.name)}?` : 'Pick a player on the floor, then one from the bench.'} Changes happen at the next dead ball.</p>
        <div class="subs"><div><h3>On the floor</h3>${team.players.map((p) => row(p, 'subOut')).join('')}</div>
        <div><h3>Bench</h3>${team.bench.map((p) => row(p, 'subIn')).join('')}</div></div>
        <nav class="menu row"><button data-go="autoSubs">Auto subs: ${match.autoSubs ? 'On' : 'Off'}</button><button data-go="pauseMenu" class="primary">Done</button></nav>`;
    },

    final: ({ match, league }) => `
      <h2>Final</h2>
      <div class="final-score">
        ${teamScore(match.teams[0])}<span class="dash">–</span>${teamScore(match.teams[1])}
      </div>
      ${boxScore(match.teams[0])}
      ${boxScore(match.teams[1])}
      <nav class="menu row">
        ${league ? '<button data-go="leagueDone" class="primary">Continue</button>' : '<button data-go="restart" class="primary">Rematch</button><button data-go="quit">Menu</button>'}
      </nav>`,
  };

  let current = null;
  let currentData = null;

  function render(name, data = currentData) {
    current = name;
    currentData = data;
    root.hidden = false;
    root.innerHTML = `<div class="screen screen-${name}">${screens[name](data)}</div>`;
    notice = '';
    root.querySelector('.primary')?.focus({ preventScroll: true });
  }

  function noticeHtml() {
    return notice ? `<p class="notice" role="alert">${esc(notice)}</p>` : '';
  }

  function say(text) {
    notice = text;
    render(current);
  }

  root.addEventListener('input', (e) => {
    const field = e.target.dataset?.input;
    if (field && wizard) wizard.career[field] = e.target.value.replace(/[<>]/g, '').slice(0, 14);
  });

  root.addEventListener('change', (e) => {
    if (e.target.dataset?.go !== 'import') return;
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((text) => {
      const league = importLeague(text);
      if (!league) return say('That file is not a Retro Ball save.');
      const slot = listSaves().find((s) => s.empty)?.slot;
      if (!slot) return say('All three slots are full — delete one first.');
      const r = saveLeague(slot, league);
      if (!r.ok) return say(r.reason);
      mode = league.mode;
      return say(`Imported into slot ${slot}.`);
    });
  });

  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-go], [data-cycle]');
    if (!el || el.tagName === 'INPUT') return;
    onClick();
    if (el.dataset.cycle) {
      const [scope, key] = el.dataset.cycle.split('.');
      if (scope === 'league' && key) {
        cycleLeague(wizard, key, Number(el.dataset.dir));
        render('newLeague');
      } else {
        cycleOption(el.dataset.cycle, Number(el.dataset.dir));
        render('setup');
      }
      return;
    }
    const go = el.dataset.go;
    const slot = Number(el.dataset.slot);
    const match = currentData?.match ?? currentData;
    switch (go) {
      case 'setup':
      case 'controls':
      case 'title':
        render(go, null);
        break;
      case 'mode':
        mode = el.dataset.mode;
        confirmDelete = null;
        render('slots', null);
        break;
      case 'newSlot':
        wizard = defaultSetup(mode, slot);
        render('newLeague', null);
        break;
      case 'continue': {
        const league = loadLeague(slot);
        if (!league) return say('That save could not be read.');
        hide();
        onOpenLeague(league, slot);
        break;
      }
      case 'deleteSlot':
        confirmDelete = slot;
        render('slots');
        break;
      case 'confirmDelete':
        deleteSave(slot);
        confirmDelete = null;
        render('slots');
        break;
      case 'createLeague':
        render('building');
        // Let the "building" screen paint before the generator runs.
        setTimeout(createFromWizard, 30);
        break;
      case 'start':
        saveSettings(settings);
        hide();
        onStart({ ...settings, mode: 'exhibition' });
        break;
      case 'practice':
        hide();
        onStart({ ...settings, mode: 'practice', teamSize: 1 });
        break;
      case 'spectate':
        hide();
        onStart({ ...settings, mode: 'spectate' });
        break;
      case 'resume':
        hide();
        onResume();
        break;
      case 'timeout':
        if (match.requestTimeout(match.humanTeam)) {
          hide();
          onResume();
        } else say('You can call timeout when the ball is dead or your team has it.');
        break;
      case 'subs':
        subOut = null;
        render('subs', match);
        break;
      case 'subOut':
        subOut = match.teams[match.humanTeam].players.find((p) => p.id === el.dataset.id) ?? null;
        render('subs', match);
        break;
      case 'subIn': {
        const team = match.teams[match.humanTeam];
        const inn = team.bench.find((p) => p.id === el.dataset.id);
        if (subOut && inn) {
          match.subQueue = match.subQueue.filter((s) => s.out !== subOut && s.in !== inn);
          match.queueSubstitution(team, subOut, inn);
          // A stopped clock means the change can happen right now.
          if (!match.clockRunning && match.state !== 'live') match.substitutions();
        }
        subOut = null;
        render('subs', match);
        break;
      }
      case 'autoSubs':
        match.autoSubs = !match.autoSubs;
        render('subs', match);
        break;
      case 'pauseMenu':
        render('pause', match);
        break;
      case 'restart':
        hide();
        onRestart();
        break;
      case 'quit':
        onQuit();
        break;
      case 'leagueDone':
        hide();
        onLeagueGameDone();
        break;
      case 'sound':
        onToggleSound();
        render(current);
        break;
      default:
        break;
    }
    return undefined;
  });

  function createFromWizard() {
    const w = wizard;
    const league = createLeague({
      mode: w.mode,
      userTeamId: w.team,
      seed: Date.now() % 2147483647,
      randomRosters: w.randomRosters,
      seasonLength: w.seasonLength,
      quarterMinutes: w.quarterMinutes,
      difficulty: w.difficulty,
    });
    if (w.mode === 'career') {
      const c = w.career;
      createCareer(league, {
        first: c.first.trim() || 'Rookie',
        last: c.last.trim() || 'Phenom',
        pos: c.pos,
        height: c.height,
        archetype: c.archetype,
        number: c.number,
        look: { skin: c.skin, hairStyle: c.hairStyle, facialHair: c.facialHair, hair: c.skin >= 4 ? 0 : 2 },
      });
    }
    prepareMode(league);
    const r = saveLeague(w.slot, league);
    hide();
    onOpenLeague(league, w.slot, r.ok ? null : r.reason);
  }

  function cycleOption(key, dir) {
    const wrap = (list, value) => list[(list.indexOf(value) + dir + list.length) % list.length];
    const teamIds = TEAMS.map((t) => t.id);
    if (key === 'home' || key === 'away') {
      let next = wrap(teamIds, settings[key]);
      const other = key === 'home' ? settings.away : settings.home;
      if (next === other) next = wrap(teamIds, next);
      settings[key] = next;
    } else if (key === 'teamSize') settings.teamSize = wrap([1, 2, 3, 4, 5], settings.teamSize);
    else if (key === 'quarterMinutes') settings.quarterMinutes = wrap([1, 2, 3, 5, 12], settings.quarterMinutes);
    else if (key === 'difficulty') settings.difficulty = wrap(Object.keys(DIFFICULTY), settings.difficulty);
  }

  function hide() {
    root.hidden = true;
    root.innerHTML = '';
    current = null;
  }

  return { show: render, hide, get current() { return current; } };
}

function optionRow(key, label, value, swatch) {
  return `
    <div class="option">
      <span class="option-label">${label}</span>
      <button class="arrow" data-cycle="${key}" data-dir="-1" aria-label="Previous ${label}">◀</button>
      <span class="option-value">${swatch ? `<i class="swatch" style="background:${swatch}"></i>` : ''}${value}</span>
      <button class="arrow" data-cycle="${key}" data-dir="1" aria-label="Next ${label}">▶</button>
    </div>`;
}

const teamLabel = (t) => `${t.city} ${t.name}`;

function teamScore(team) {
  return `<span class="fs-team" style="--team:${team.colors.primary}">${team.abbr} <b>${team.score}</b></span>`;
}

function boxScore(team) {
  const everyone = [...team.players, ...team.bench].filter((p) => p.stats.min > 0 || p.onCourt);
  if (everyone.length === 0) return '';
  const rows = everyone
    .map((p) => {
      const s = p.stats;
      return `<tr><td class="name">${esc(p.name)}</td><td>${Math.round(s.min)}</td><td>${s.pts}</td><td>${s.oreb + s.dreb}</td><td>${s.ast}</td><td>${s.stl}</td><td>${s.blk}</td><td>${s.fgm}-${s.fga}</td><td>${s.tpm}-${s.tpa}</td><td>${s.ftm}-${s.fta}</td><td>${s.pf}</td></tr>`;
    })
    .join('');
  return `
    <table class="box" style="--team:${team.colors.primary}">
      <caption>${team.def.city} ${team.def.name}</caption>
      <thead><tr><th class="name">Player</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>FG</th><th>3P</th><th>FT</th><th>PF</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}
