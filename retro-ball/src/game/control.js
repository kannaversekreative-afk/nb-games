import { SLIDERS } from '../config/sliders.js';
import { openness, passLaneOpen, shotValue } from '../ai/evaluate.js';
import { beatenBy, defend } from '../ai/defense.js';
import { meetThePass } from '../ai/offense.js';
import { startJump, startPass, startShot, startSteal } from './actions.js';
import { startMove } from './moves.js';

/**
 * Human control. Context-sensitive buttons, like the classics:
 *
 *            OFFENSE (with ball)      DEFENSE / OFF-BALL
 *   ACTION   hold = shoot, release    jump (block / rebound)
 *            at the apex; tap = fake
 *   PASS     pass (aim with stick)    steal
 *   MOVE     dribble move (stick      —
 *            picks which one)
 *   SWITCH   —                        switch to player nearest the ball
 *   TURBO    sprint                   sprint
 */
export function applyHumanControl(match, p, input, dt) {
  const { ball } = match;

  // Release-timing: letting go of ACTION fires the jumper. On a touch screen
  // a quick tap is still a shot (let go early), never a surprise pump fake.
  if (p.action && (p.action.type === 'gather' || p.action.type === 'shoot') && !input.actionHeld) {
    p.action.buttonHeld = false;
    if (match.touch) p.action.noPumpFake = true;
  }

  if (match.state === 'freethrow') {
    p.steer(0, 0, false, dt);
    if (match.ft?.shooter === p && match.ft.phase === 'ready' && ball.holder === p && !p.action && input.actionPressed) {
      startShot(match, p, { freeThrow: true });
      if (p.action) p.action.buttonHeld = input.actionHeld;
    }
    return;
  }
  if (match.state === 'final' || match.state === 'periodBreak' || match.state === 'timeout') {
    p.steer(0, 0, false, dt);
    return;
  }
  if (match.state === 'jumpball') {
    // Only the jumper acts on a jump ball; everyone else holds their spot.
    p.steer(0, 0, false, dt);
    if (match.jumpBall?.jumpers.includes(p) && match.jumpBall.tossed && input.actionPressed) startJump(match, p, match.ball, { vertical: true });
    return;
  }

  const stick = Math.hypot(input.moveX, input.moveY);
  const onDefense = match.state === 'live' && match.offense !== p.team.index;
  if (ball.pass?.to === p && ball.state === 'flight' && !p.isLocked) meetThePass(match, p, dt);
  else if (onDefense && stick < SLIDERS.defense.ASSIST_WHEN_STICK_BELOW && !p.isLocked) {
    // Defensive assist: hands off the stick, he stays in front of his man.
    defend(match, p, dt, { assist: true });
  } else {
    // Guarding the ball in front of him, you slide at your lateral quickness, like the CPU does.
    const handler = ball.holder && ball.holder.team !== p.team ? ball.holder : null;
    const sliding = handler && Math.hypot(handler.x - p.x, handler.y - p.y) < 6 && !beatenBy(p, handler);
    if (sliding) p.steer(input.moveX, input.moveY, false, dt, p.slideSpeed);
    else p.steer(input.moveX, input.moveY, input.turbo, dt);
    bodyUp(match, p);
  }
  if (match.state !== 'live') return;

  if (ball.holder === p) {
    if (input.movePressed && startMove(match, p, { x: input.moveDirX ?? input.moveX, y: input.moveDirY ?? input.moveY })) return;
    if (input.actionPressed) {
      startShot(match, p);
      if (p.action) p.action.buttonHeld = input.actionHeld;
    } else if (input.passPressed) {
      startPass(match, p, pickPassTarget(match, p, input));
    }
    return;
  }

  if (input.actionPressed) {
    // Contesting a shooter or the ball handler: hands straight up (like 2K's
    // contest button), so your run-up doesn't carry you into his body. A jump
    // at a loose ball or rebound still goes where you're heading.
    const opponent = ball.holder && ball.holder.team !== p.team ? ball.holder : ball.shot && !ball.shot.resolved && ball.shot.team !== p.team ? ball.shot.shooter : null;
    const contest = opponent && Math.hypot(opponent.x - p.x, opponent.y - p.y) < 8;
    startJump(match, p, opponent ?? ball, { vertical: Boolean(contest) });
  }
  if (input.passPressed && ball.holder && ball.holder.team !== p.team) startSteal(match, p);
  if (input.switchPressed && !match.lockedPlayerId) setControlled(match, nearestToBall(match, match.teams[match.humanTeam]));
}

/**
 * On defense, holding the stick into the ball handler or a shooter doesn't
 * crash you through him: like 2K's body-up, you arrive and stay square
 * (a CPU defender does the same with keepOffBody).
 */
function bodyUp(match, p) {
  const { ball } = match;
  const opp = ball.holder && ball.holder.team !== p.team ? ball.holder : ball.shot && !ball.shot.resolved && ball.shot.team !== p.team ? ball.shot.shooter : null;
  if (!opp || p.isAirborne) return;
  const dx = opp.x - p.x;
  const dy = opp.y - p.y;
  const d = Math.hypot(dx, dy);
  if (d > 3.4 || d < 1e-3) return;
  const closing = (p.vx * dx + p.vy * dy) / d;
  const allowed = Math.max(0, (d - SLIDERS.defense.BODY_UP_DISTANCE) * 4);
  if (closing <= allowed) return;
  const cut = closing - allowed;
  p.vx -= (dx / d) * cut;
  p.vy -= (dy / d) * cut;
}

/** Aim with the stick; with no direction held, hit the most open teammate. */
export function pickPassTarget(match, p, input) {
  const mates = p.team.players.filter((t) => t !== p);
  if (mates.length === 0) return null;
  const aim = Math.hypot(input.moveX, input.moveY);
  if (aim > 0.35) {
    let best = null;
    let bestScore = -Infinity;
    for (const t of mates) {
      const dx = t.x - p.x;
      const dy = t.y - p.y;
      const d = Math.hypot(dx, dy) || 1;
      const align = (dx * input.moveX + dy * input.moveY) / (d * aim);
      const score = align * 2 - d / 60;
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }
  return mates.reduce((a, b) => {
    const v = (t) => shotValue(match, t) + openness(match, t) / 20 + (passLaneOpen(match, p, t) ? 0.5 : 0);
    return v(b) > v(a) ? b : a;
  });
}

function nearestToBall(match, team) {
  const { ball } = match;
  const target = ball.holder ?? ball;
  return team.players.reduce((a, b) =>
    Math.hypot(b.x - target.x, b.y - target.y) < Math.hypot(a.x - target.x, a.y - target.y) ? b : a,
  );
}

function setControlled(match, p) {
  if (match.controlled) match.controlled.humanControlled = false;
  match.controlled = p;
  if (p) p.humanControlled = true;
}

/**
 * Keep the human on the right player: the ball handler on offense, the
 * defender nearest the ball when possession flips. On our own throw-in the
 * human takes the player coming to receive it (the inbounder is automatic).
 * In Player Career the human is always his own player — or nobody while
 * he sits on the bench.
 */
export function autoSelectControlled(match) {
  if (match.humanTeam < 0) return;
  const team = match.teams[match.humanTeam];
  if (match.lockedPlayerId) {
    const me = team.players.find((p) => p.id === match.lockedPlayerId) ?? null;
    if (match.controlled !== me) setControlled(match, me);
    return;
  }
  if (team.players.length === 0) return;
  if (match.controlled && !match.controlled.onCourt) setControlled(match, null);
  const play = match.state === 'inbound' ? match.inboundPlay : null;
  if (play && play.team === team) {
    setControlled(match, play.handler !== play.inbounder ? play.handler : team.players.find((p) => p !== play.inbounder));
    return;
  }
  if (match.state === 'jumpball' || (match.jumpBall && !match.jumpBall.tossed)) {
    setControlled(match, match.jumpBall.jumpers.find((j) => j.team === team) ?? team.players[0]);
    return;
  }
  const holder = match.ball.holder;
  if (holder && holder.team === team && holder.action?.type !== 'inbound') {
    setControlled(match, holder);
    return;
  }
  if (!match.controlled) {
    setControlled(match, nearestToBall(match, team));
    return;
  }
  // On defense you keep YOUR man (2K style): no flipping to whoever is
  // nearest every time the ball is passed. You pick up the ball handler's
  // defender when the possession starts; after that the game only hands
  // you someone else if the ball is caught far away from you. SWITCH still
  // takes over the defender nearest the ball any time.
  const opponents = match.teams[1 - team.index].players;
  const onDefense = holder && holder.team !== team;
  if (!onDefense) return;
  // (This runs whenever someone gains the ball, not every tick.)
  const memory = (match.controlMemory ??= { possession: -1 });
  if (memory.possession !== match.possessions) {
    memory.possession = match.possessions;
    const matchup = team.players[opponents.indexOf(holder)];
    setControlled(match, matchup ?? nearestToBall(match, team));
    return;
  }
  const c = match.controlled;
  if (Math.hypot(c.x - match.ball.x, c.y - match.ball.y) > FAR_FROM_PLAY) setControlled(match, nearestToBall(match, team));
}

/** On defense, if the ball is caught this far (ft) from your player, the game hands you someone closer. */
const FAR_FROM_PLAY = 26;
