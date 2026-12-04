import { COURT } from '../config/constants.js';

/**
 * Offensive floor spots, described relative to the hoop being attacked so
 * the same playbook works at either end. `d` is distance from the rim (ft),
 * `a` the angle in degrees off the straight-on line (negative = far side).
 */
const SPOTS = {
  top: { d: 25, a: 0 },
  wingL: { d: 24, a: -52 },
  wingR: { d: 24, a: 52 },
  cornerL: { corner: -1 },
  cornerR: { corner: 1 },
  elbowR: { d: 13.5, a: 38 },
  post: { d: 10, a: 42 },
  dunkerL: { d: 6.5, a: -68 },
};

/** Spacing by team size: guards on the perimeter, bigs inside. */
const FORMATIONS = {
  1: ['top'],
  2: ['top', 'post'],
  3: ['top', 'wingL', 'post'],
  4: ['top', 'wingL', 'wingR', 'post'],
  5: ['top', 'wingL', 'cornerR', 'elbowR', 'dunkerL'],
};

function spotPosition(name, hoop) {
  const s = SPOTS[name];
  if (s.corner) {
    return { x: hoop.rim.x + hoop.courtDir * 4, y: COURT.MID_Y + s.corner * 22.6 };
  }
  const rad = (s.a * Math.PI) / 180;
  return {
    x: hoop.rim.x + hoop.courtDir * s.d * Math.cos(rad),
    y: hoop.rim.y + s.d * Math.sin(rad),
  };
}

/** The floor spot a player occupies in the half-court offense. */
export function offensiveSpot(p) {
  const formation = FORMATIONS[p.team.players.length] ?? FORMATIONS[5];
  return spotPosition(formation[p.slot] ?? 'top', p.team.attacking);
}

/** True for the players who crash the glass (the inside spots). */
export function isInsidePlayer(p) {
  const formation = FORMATIONS[p.team.players.length] ?? FORMATIONS[5];
  const spot = formation[p.slot];
  return spot === 'post' || spot === 'dunkerL' || spot === 'elbowR' || p.team.players.length <= 2;
}

/** Positions for a free throw: shooter at the line, others on the lane or the arc. */
export function freeThrowSpots(match, shooter) {
  const hoop = shooter.team.attacking;
  const dir = hoop.courtDir;
  const lineX = hoop.boardX + dir * COURT.FT_LINE_FROM_BOARD + dir * 0.6;
  const lane = [7, 10.5, 14].flatMap((fromBoard) => [-1, 1].map((side) => ({
    x: hoop.boardX + dir * fromBoard,
    y: COURT.MID_Y + side * (COURT.LANE_HALF_WIDTH + 1.2),
  })));
  const arc = [-1, 1, 0, -2, 2].map((k) => ({ x: lineX + dir * 9, y: COURT.MID_Y + k * 9 }));

  const spots = new Map([[shooter, { x: lineX, y: COURT.MID_Y }]]);
  const defenders = match.teams[1 - shooter.team.index].players;
  const offense = shooter.team.players.filter((p) => p !== shooter);
  // Defenders take the spots nearest the rim, as in the real game.
  const laneOrder = [0, 1, 4, 5, 2, 3];
  let li = 0;
  let ai = 0;
  defenders.slice(0, 2).forEach((p) => spots.set(p, lane[laneOrder[li++]]));
  offense.slice(0, 2).forEach((p) => spots.set(p, lane[laneOrder[li++]]));
  [...defenders.slice(2), ...offense.slice(2)].forEach((p) => spots.set(p, arc[ai++ % arc.length]));
  return spots;
}
