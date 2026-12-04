import { PHYSICS } from '../config/constants.js';

/**
 * Fixed-timestep game loop. The simulation always advances in exact
 * SIM_STEP increments (120 Hz) regardless of display refresh rate, so
 * physics behaves identically on a 60 Hz phone and a 144 Hz monitor.
 *
 * Each display frame: beginFrame() (read input) → N × step() → render().
 */
export function startLoop({ beginFrame, step, render }) {
  const STEP = PHYSICS.SIM_STEP;
  const MAX_FRAME = 0.1; // avoid a spiral of death after a tab switch
  let last = performance.now();
  let acc = 0;

  function tick(now) {
    // Schedule the next frame first, so one bad frame can't stop the game.
    requestAnimationFrame(tick);
    const dt = Math.min(MAX_FRAME, (now - last) / 1000);
    last = now;
    acc += dt;
    beginFrame(dt);
    let i = 0;
    while (acc >= STEP) {
      step(i++);
      acc -= STEP;
    }
    render(dt, now / 1000, i);
  }
  requestAnimationFrame(tick);
}
