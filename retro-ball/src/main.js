import { PHYSICS } from './config/constants.js';
import { createSfx } from './audio/sfx.js';
import { NO_INPUT, createInput, withoutPresses } from './core/input.js';
import { startLoop } from './core/loop.js';
import { Match } from './game/match.js';
import { createRenderer } from './render/renderer.js';
import { finishLiveGame } from './modes/session.js';
import { gameRotation, teamById } from './league/league.js';
import { createHub } from './ui/hub/hub.js';
import { createHud } from './ui/hud.js';
import { createMenus } from './ui/menus.js';
import { createTouchControls } from './ui/touch-controls.js';

/**
 * Entry point: wires input, simulation, rendering, audio and UI together.
 *
 * App states:
 *   menu     — title/setup screens over a CPU "attract mode" game
 *   playing  — a match is running
 *   paused   — match frozen, pause menu open
 *   final    — final buzzer, box score on screen
 *   hub      — a season mode's front office (Franchise, MyGM, Player Career)
 */

const $ = (sel) => document.querySelector(sel);
const params = new URLSearchParams(location.search);

const input = createInput();
const sfx = createSfx();
const renderer = createRenderer($('#game'));
const hud = createHud($('#hud'));
const touch = createTouchControls($('#touch'), input);
const isTouchDevice = () => matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

let appState = 'menu';
let match = null;
let lastSetup = null;
let detachSfx = () => {};
let debug = params.has('debug');
let frameInput = NO_INPUT;
let pressesPending = false;
let tempoAcc = 0;
/** The league game being played live, if any: { league, slot, game }. */
let leagueGame = null;

const menus = createMenus($('#screens'), {
  onStart: (setup) => startMatch(setup),
  onResume: () => (appState = 'playing'),
  onRestart: () => startMatch(lastSetup),
  onQuit: () => (leagueGame ? backToHub() : showTitle()),
  onOpenLeague: (league, slot, warning) => openHub(league, slot, warning),
  onLeagueGameDone: () => recordLeagueGame(),
  onToggleSound: () => sfx.toggleMute(),
  isMuted: () => sfx.muted,
  onClick: () => {
    sfx.unlock();
    sfx.play('menu');
  },
});

function load(newMatch) {
  match = newMatch;
  renderer.attach(match);
  detachSfx();
  detachSfx = appState === 'menu' ? () => {} : sfx.attach(match);
}

const hub = createHub($('#hub-root'), {
  onPlayGame: (league, game) => startLeagueGame(league, game),
  onQuit: () => showTitle(),
  onClick: () => sfx.play('menu'),
});

const seed = () => (params.has('seed') ? Number(params.get('seed')) : Date.now());

function startMatch(setup) {
  lastSetup = setup;
  leagueGame = null;
  run(
    new Match({
      home: setup.home,
      away: setup.away,
      teamSize: setup.teamSize,
      quarterSeconds: setup.quarterMinutes * 60,
      difficulty: setup.difficulty,
      mode: setup.mode,
      touch: isTouchDevice(),
      seed: seed(),
    }),
  );
}

/** Play one of the user's league games live, with tonight's real rotations. */
function startLeagueGame(league, game) {
  const slot = hub.context.slot;
  leagueGame = { league, slot, game };
  const userIsHome = game.home === league.user.teamId;
  run(
    new Match({
      home: game.home,
      away: game.away,
      rosters: { home: gameRotation(league, teamById(league, game.home)), away: gameRotation(league, teamById(league, game.away)) },
      teamSize: 5,
      quarterSeconds: league.settings.quarterMinutes * 60,
      difficulty: league.settings.difficulty,
      mode: 'league',
      humanTeam: userIsHome ? 0 : 1,
      lockedPlayerId: league.mode === 'career' ? league.user.playerId : null,
      touch: isTouchDevice(),
      seed: seed(),
    }),
  );
}

function run(newMatch) {
  appState = 'playing';
  load(newMatch);
  const setupMode = newMatch.mode;
  hud.show(match);
  if (isTouchDevice() && setupMode !== 'spectate') touch.show();
  else touch.hide();
  const thisMatch = match;
  match.events.on('final', () => {
    setTimeout(() => {
      if (match !== thisMatch || appState !== 'playing') return;
      appState = 'final';
      touch.hide();
      hud.hide();
      menus.show('final', { match, league: Boolean(leagueGame) });
    }, 2600);
  });
}

/** Record the finished live game in the league, save, and go back to the hub. */
function recordLeagueGame() {
  const { league, slot, game } = leagueGame;
  const [home, away] = match.teams;
  finishLiveGame(league, game, match);
  const userWon = (home.score > away.score) === (game.home === league.user.teamId);
  backToHub(`${userWon ? 'Win' : 'Loss'}: ${away.abbr} ${away.score} – ${home.abbr} ${home.score}. Saved.`, slot);
}

function backToHub(message, slot = leagueGame?.slot) {
  const league = leagueGame.league;
  leagueGame = null;
  openHub(league, slot, message);
}

function openHub(league, slot, message) {
  appState = 'hub';
  match = null;
  detachSfx();
  hud.hide();
  touch.hide();
  menus.hide();
  hub.open(league, slot);
  if (message) hub.context.toast(message);
}

/** Title screen with a CPU game playing behind it. */
function showTitle() {
  appState = 'menu';
  leagueGame = null;
  hud.hide();
  touch.hide();
  load(new Match({ home: 'monarchs', away: 'comets', teamSize: 3, quarterSeconds: 600, mode: 'spectate', seed: 7 }));
  menus.show('title');
}

function pause() {
  if (appState !== 'playing' || match.state === 'final') return;
  appState = 'paused';
  menus.show('pause', match);
}

$('[data-action="pause"]').addEventListener('click', pause);
for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => sfx.unlock(), { once: true });
document.addEventListener('visibilitychange', () => document.hidden && pause());

startLoop({
  beginFrame() {
    const snap = input.poll();
    // On high-refresh displays a frame can run zero sim steps; carry any
    // unconsumed presses forward so no tap is ever dropped.
    frameInput = pressesPending ? mergePresses(frameInput, snap) : snap;
    pressesPending = true;
    if (snap.debugPressed) debug = !debug;
    if (snap.pausePressed) {
      if (appState === 'playing') pause();
      else if (appState === 'paused' && menus.current === 'pause') {
        menus.hide();
        appState = 'playing';
      }
    }
  },

  step() {
    if (!match || appState === 'paused' || appState === 'final') return;
    // Presentation tempo (hit-stop on blocks and dunks, slow motion on
    // game-winners): the renderer asks for it, and we simply run fewer of
    // the fixed sim steps — the physics itself never changes.
    tempoAcc += renderer.tempo.scale;
    if (tempoAcc < 1) return;
    tempoAcc -= 1;
    // One-shot presses apply to the first sim step that runs, then clear.
    const snap = appState === 'playing' ? (pressesPending ? frameInput : withoutPresses(frameInput)) : NO_INPUT;
    pressesPending = false;
    match.update(PHYSICS.SIM_STEP, snap);
  },

  render(dt, time) {
    if (!match) return;
    if (appState === 'playing') {
      hud.update(match);
      touch.update(match);
    }
    // Animation runs at the presentation tempo too, so slow motion looks slow.
    const scaled = appState === 'paused' ? 0 : dt * renderer.tempo.scale;
    renderer.draw(match, scaled, time, { debug, realDt: dt });
  },
});

function mergePresses(previous, next) {
  return {
    ...next,
    actionPressed: previous.actionPressed || next.actionPressed,
    passPressed: previous.passPressed || next.passPressed,
    switchPressed: previous.switchPressed || next.switchPressed,
    movePressed: previous.movePressed || next.movePressed,
    moveDirX: next.movePressed ? next.moveDirX : previous.movePressed ? previous.moveDirX : next.moveDirX,
    moveDirY: next.movePressed ? next.moveDirY : previous.movePressed ? previous.moveDirY : next.moveDirY,
  };
}

showTitle();

// Expose for debugging in the console and for automated browser tests.
window.retroBall = { get match() { return match; }, get appState() { return appState; }, get hub() { return hub.context; }, startMatch };
