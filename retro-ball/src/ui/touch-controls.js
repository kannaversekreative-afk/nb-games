/**
 * On-screen controls for phones and tablets: a floating joystick on the
 * left half of the screen and context-labelled buttons on the right.
 * Uses pointer events, so multi-touch works (run + shoot at once).
 */
export function createTouchControls(root, input) {
  const stickZone = root.querySelector('[data-touch="stick-zone"]');
  const stick = root.querySelector('[data-touch="stick"]');
  const knob = root.querySelector('[data-touch="knob"]');
  const buttons = [...root.querySelectorAll('[data-button]')];
  const RADIUS = 46;
  let stickPointer = null;
  let origin = { x: 0, y: 0 };

  stickZone.addEventListener('pointerdown', (e) => {
    if (stickPointer !== null) return;
    stickPointer = e.pointerId;
    stickZone.setPointerCapture(e.pointerId);
    origin = { x: e.clientX, y: e.clientY };
    const box = stickZone.getBoundingClientRect();
    stick.style.left = `${e.clientX - box.left}px`;
    stick.style.top = `${e.clientY - box.top}px`;
    stick.classList.add('active');
    moveKnob(0, 0);
  });
  stickZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickPointer) return;
    let dx = e.clientX - origin.x;
    let dy = e.clientY - origin.y;
    const len = Math.hypot(dx, dy);
    if (len > RADIUS) {
      dx = (dx / len) * RADIUS;
      dy = (dy / len) * RADIUS;
    }
    moveKnob(dx, dy);
    input.setTouchStick(dx / RADIUS, dy / RADIUS);
  });
  const endStick = (e) => {
    if (e.pointerId !== stickPointer) return;
    stickPointer = null;
    stick.classList.remove('active');
    input.setTouchStick(0, 0);
  };
  stickZone.addEventListener('pointerup', endStick);
  stickZone.addEventListener('pointercancel', endStick);

  function moveKnob(dx, dy) {
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  for (const btn of buttons) {
    const name = btn.dataset.button;
    const press = (e) => {
      e.preventDefault();
      btn.setPointerCapture?.(e.pointerId);
      btn.classList.add('down');
      input.setTouchButton(name, true);
    };
    const release = (e) => {
      e.preventDefault();
      btn.classList.remove('down');
      input.setTouchButton(name, false);
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  const labels = {
    action: root.querySelector('[data-button="action"] span'),
    pass: root.querySelector('[data-button="pass"] span'),
  };
  const switchBtn = root.querySelector('[data-button="switch"]');
  const moveBtn = root.querySelector('[data-button="move"]');
  let lastMode = '';

  return {
    show() {
      root.hidden = false;
    },
    hide() {
      root.hidden = true;
    },
    /** Relabel buttons for offense / defense. */
    update(match) {
      const p = match.controlled;
      const withBall = p && match.ball.holder === p;
      const mode = match.state === 'freethrow' ? 'ft' : withBall ? 'offense' : 'defense';
      if (mode === lastMode) return;
      lastMode = mode;
      labels.action.textContent = mode === 'defense' ? 'JUMP' : 'SHOOT';
      labels.pass.textContent = mode === 'defense' ? 'STEAL' : 'PASS';
      switchBtn.hidden = mode !== 'defense';
      if (moveBtn) moveBtn.hidden = mode !== 'offense';
    },
  };
}
