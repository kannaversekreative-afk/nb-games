/**
 * Broadcast camera projection.
 *
 * The game is drawn like a TV broadcast: a camera high in the stands behind
 * the near sideline, looking down across the floor with a long lens. It
 * pans along the court (x) and zooms, but never yaws or rolls — so every
 * line of constant depth (a row of the floor, a row of seats) projects to a
 * horizontal line on screen. court.js and arena.js use that to draw the
 * floor and the stands as perspective-correct horizontal strips.
 *
 * World units are feet: x along the court (0 → 94), y across it (0 = far
 * sideline, 50 = near sideline, the camera's side) and z up.
 *
 * Everything renders into a fixed LOGICAL space of 1280×720; renderer.js
 * scales that to the real canvas size (device pixels), so art is authored
 * once and stays sharp on every screen.
 */
export const VIEW = Object.freeze({
  WIDTH: 1280,
  HEIGHT: 720,
});

/** Lens and rig. Tuned so a 6'6" wing is ~115 px tall on the near side and ~87 px on the far side. */
export const LENS = Object.freeze({
  /** Camera height (ft) and distance behind the near sideline (ft). */
  HEIGHT: 55,
  BACK: 95,
  /** The point the camera looks at sits on this screen row. */
  LOOK_Y: 26,
  LOOK_Z: 0,
  /** Focal length in logical pixels at zoom 1. */
  FOCAL: 2150,
});

/**
 * The camera this frame. renderer.js sets x (with shake) and zoom before
 * drawing; everything else reads it through project().
 */
const cam = {
  x: 47,
  y: 50 + LENS.BACK,
  z: LENS.HEIGHT,
  focal: LENS.FOCAL,
  cos: 1,
  sin: 0,
  horizon: VIEW.HEIGHT / 2,
  rollY: 0,
};
setPitch();

function setPitch() {
  const th = Math.atan2(cam.z - LENS.LOOK_Z, cam.y - LENS.LOOK_Y);
  cam.cos = Math.cos(th);
  cam.sin = Math.sin(th);
}

/** Point the camera for this frame. `lift` raises the shot a few feet (dunk punch-ins look up a touch). */
export function setCamera({ x, zoom = 1, offsetY = 0 }) {
  cam.x = x;
  cam.focal = LENS.FOCAL * zoom;
  cam.horizon = VIEW.HEIGHT / 2 + offsetY;
}

export const cameraState = () => cam;

const scratch = { sx: 0, sy: 0, k: 1, depth: 1 };

/**
 * World (ft) → logical screen (px). `k` is pixels per foot at that depth —
 * multiply any world size by it. `camX` overrides the camera x (callers
 * pass the frame's camera x so the old call sites keep working).
 * Returns a shared object unless `out` is given.
 */
export function project(x, y, z, camX = cam.x, out = scratch) {
  const dx = x - camX;
  const dy = y - cam.y;
  const dz = z - cam.z;
  const depth = Math.max(1, -dy * cam.cos - dz * cam.sin);
  const up = -dy * cam.sin + dz * cam.cos;
  const k = cam.focal / depth;
  out.sx = VIEW.WIDTH / 2 + dx * k;
  out.sy = cam.horizon - up * k;
  out.k = k;
  out.depth = depth;
  return out;
}

/** Project into a fresh object (when two points are needed at once). */
export const projectNew = (x, y, z, camX) => project(x, y, z, camX, { sx: 0, sy: 0, k: 1, depth: 1 });

/**
 * Inverse for a horizontal plane at height z: which world depth y does
 * screen row `sy` show? Used to draw the floor row by row.
 */
export function rowToPlaneY(sy, z = 0) {
  // up/depth = (horizon - sy) / focal = r  →  solve for dy with dz fixed.
  const r = (cam.horizon - sy) / cam.focal;
  const dz = z - cam.z;
  // up = -dy*sin + dz*cos ; depth = -dy*cos - dz*sin ; up = r*depth
  // -dy*sin + dz*cos = r*(-dy*cos - dz*sin)  →  dy*(r*cos - sin) = -dz*cos - r*dz*sin
  const denom = r * cam.cos - cam.sin;
  if (Math.abs(denom) < 1e-6) return -Infinity;
  const dy = (-dz * cam.cos - r * dz * cam.sin) / denom;
  return cam.y + dy;
}

/** Pixels per foot on the plane at height z, depth row y. */
export function scaleAt(y, z = 0) {
  return project(cam.x, y, z).k;
}

/** World x at the left and right screen edges for depth row y on plane z. */
export function visibleXRange(y, z = 0) {
  const k = scaleAt(y, z);
  const half = VIEW.WIDTH / 2 / k;
  return [cam.x - half, cam.x + half];
}
