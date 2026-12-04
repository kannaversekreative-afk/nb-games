import { SLIDERS } from '../config/sliders.js';

/**
 * Unified input: keyboard, gamepad and on-screen touch controls all feed
 * one snapshot per frame. Presses are latched, so a quick tap that starts
 * and ends between two frames (a pump fake!) is never lost.
 *
 * Snapshot fields:
 *   moveX, moveY        stick, -1..1 (moveY -1 = toward the far sideline)
 *   actionHeld/Pressed  shoot / jump
 *   passPressed         pass / steal
 *   turbo               sprint (held)
 *   movePressed         dribble move (MOVE button, or a flick of the right stick)
 *   moveDirX/Y          the direction that move asks for
 *   switchPressed       change player on defense
 *   pausePressed, debugPressed
 */

const TOUCH = SLIDERS.touch;

const KEY_BINDINGS = {
  action: ['KeyJ', 'Space', 'KeyZ'],
  pass: ['KeyK', 'KeyX'],
  move: ['KeyU', 'KeyV'],
  turbo: ['ShiftLeft', 'ShiftRight', 'KeyL'],
  switch: ['KeyI', 'KeyC'],
  pause: ['Escape', 'KeyP'],
  debug: ['Backquote'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
};

const GAMEPAD_BUTTONS = { action: [0], pass: [2, 1], turbo: [7, 5], switch: [4, 3], pause: [9], move: [10] };
const BUTTONS = ['action', 'pass', 'turbo', 'switch', 'pause', 'debug', 'move'];

export function createInput(target = window) {
  const held = Object.fromEntries(BUTTONS.map((b) => [b, false]));
  const latched = Object.fromEntries(BUTTONS.map((b) => [b, false]));
  const keyDirs = { left: false, right: false, up: false, down: false };
  const touch = { moveX: 0, moveY: 0, buttons: Object.fromEntries(BUTTONS.map((b) => [b, false])) };
  const padPrev = Object.fromEntries(BUTTONS.map((b) => [b, false]));
  const lookup = new Map();
  /** Right-stick flick detection: a dribble move fires when the stick crosses out past the edge. */
  const flick = { out: false, x: 0, y: 0, pending: false };
  for (const [name, codes] of Object.entries(KEY_BINDINGS)) codes.forEach((c) => lookup.set(c, name));

  function setButton(name, down) {
    if (down && !held[name]) latched[name] = true;
    held[name] = down;
  }

  target.addEventListener('keydown', (e) => {
    const name = lookup.get(e.code);
    if (!name) return;
    e.preventDefault();
    if (name in keyDirs) keyDirs[name] = true;
    else if (!e.repeat) setButton(name, true);
  });
  target.addEventListener('keyup', (e) => {
    const name = lookup.get(e.code);
    if (!name) return;
    if (name in keyDirs) keyDirs[name] = false;
    else setButton(name, false);
  });
  target.addEventListener('blur', () => {
    BUTTONS.forEach((b) => (held[b] = false));
    Object.keys(keyDirs).forEach((k) => (keyDirs[k] = false));
  });

  function readGamepad() {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = [...pads].find(Boolean);
    if (!pad) return null;
    const dead = (v) => (Math.abs(v) < 0.18 ? 0 : v);
    const state = { moveX: dead(pad.axes[0] ?? 0), moveY: dead(pad.axes[1] ?? 0), buttons: {} };
    if (pad.buttons[14]?.pressed) state.moveX = -1;
    if (pad.buttons[15]?.pressed) state.moveX = 1;
    if (pad.buttons[12]?.pressed) state.moveY = -1;
    if (pad.buttons[13]?.pressed) state.moveY = 1;
    for (const [name, idx] of Object.entries(GAMEPAD_BUTTONS)) {
      state.buttons[name] = idx.some((i) => pad.buttons[i]?.pressed);
    }
    const rx = pad.axes[2] ?? 0;
    const ry = pad.axes[3] ?? 0;
    const rmag = Math.hypot(rx, ry);
    if (rmag > 0.75 && !flick.out) {
      flick.out = true;
      flick.pending = true;
      flick.x = rx / rmag;
      flick.y = ry / rmag;
    } else if (rmag < 0.35) flick.out = false;
    return state;
  }

  return {
    /** Called by the touch UI. */
    setTouchStick(x, y) {
      touch.moveX = x;
      touch.moveY = y;
    },
    setTouchButton(name, down) {
      touch.buttons[name] = down;
      setButton(name, down);
    },

    /** Take this frame's snapshot (consumes latched presses). */
    poll() {
      const pad = readGamepad();
      if (pad) {
        for (const name of BUTTONS) {
          const down = Boolean(pad.buttons[name]);
          if (down !== padPrev[name]) setButton(name, down || touch.buttons[name]);
          padPrev[name] = down;
        }
      }
      // Touch stick: a dead zone so a resting thumb doesn't drift, and pushing
      // it all the way out sprints (no third finger needed for TURBO).
      const touchMag = Math.hypot(touch.moveX, touch.moveY);
      const tScale = touchMag < TOUCH.STICK_DEADZONE ? 0 : (touchMag - TOUCH.STICK_DEADZONE) / (1 - TOUCH.STICK_DEADZONE) / (touchMag || 1);
      let moveX = (keyDirs.right ? 1 : 0) - (keyDirs.left ? 1 : 0) + touch.moveX * tScale + (pad?.moveX ?? 0);
      let moveY = (keyDirs.down ? 1 : 0) - (keyDirs.up ? 1 : 0) + touch.moveY * tScale + (pad?.moveY ?? 0);
      const mag = Math.hypot(moveX, moveY);
      if (mag > 1) {
        moveX /= mag;
        moveY /= mag;
      }
      const snap = {
        moveX,
        moveY,
        actionHeld: held.action,
        actionPressed: latched.action,
        passPressed: latched.pass,
        turbo: held.turbo || touchMag >= TOUCH.SPRINT_PUSH,
        movePressed: latched.move || flick.pending,
        moveDirX: flick.pending ? flick.x : moveX,
        moveDirY: flick.pending ? flick.y : moveY,
        switchPressed: latched.switch,
        pausePressed: latched.pause,
        debugPressed: latched.debug,
      };
      BUTTONS.forEach((b) => (latched[b] = false));
      flick.pending = false;
      return snap;
    },
  };
}

/** A snapshot with nothing pressed (used for extra sim steps and CPU-only games). */
export const NO_INPUT = Object.freeze({
  moveX: 0, moveY: 0, actionHeld: false, actionPressed: false, passPressed: false,
  turbo: false, switchPressed: false, pausePressed: false, debugPressed: false,
  movePressed: false, moveDirX: 0, moveDirY: 0,
});

/** Same stick/held state, but with one-shot presses cleared. */
export function withoutPresses(snap) {
  return { ...snap, actionPressed: false, passPressed: false, switchPressed: false, pausePressed: false, debugPressed: false, movePressed: false };
}
