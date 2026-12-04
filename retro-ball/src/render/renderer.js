import { COURT } from '../config/constants.js';
import { createRng } from '../core/rng.js';
import { cheer, createArena, drawCourtside, drawStands } from './arena.js';
import { createBallTrail, drawBall, drawBallShadow, drawBallTrail, updateBallTrail } from './ball.js';
import { cameraOffsets, createCamera, kick, updateCamera } from './camera.js';
import { createCourt, drawCourt, drawFloorLighting } from './court.js';
import { createEffects, drawScreenFlash, emit, rimSpot, updateAndDrawEffects } from './effects.js';
import { drawHoopBack, drawHoopFront } from './hoop.js';
import { drawContestArc, drawControlRing, drawControlTag, drawHitboxes, drawPlayArt, drawPredictedPath, drawShotMeter } from './overlays.js';
import { celebrate, drawPlayer, drawShadow, kitsFor, updatePlayerPose } from './players.js';
import { VIEW, setCamera } from './view.js';

/**
 * Renderer — draws one frame of a match, broadcast style.
 *
 *   stands → floor → courtside → floor gloss → reflections → shadows →
 *   your ring and the contest arc → depth-sorted bodies (players, ball,
 *   both layers of each hoop) → effects → play art, name plate, shot
 *   meter → screen flash
 *
 * It also directs the presentation of big moments: camera shake and
 * punch-ins, hit-stop and slow motion (it asks main.js for them through
 * `tempo`), callouts, crowd reactions.
 *
 * It only reads the match and listens to its events; it never changes it.
 */
export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  let scale = 1;

  const camera = createCamera();
  /** Requested time scale for presentation (hit-stop, slow motion). main.js applies it. */
  const tempo = { scale: 1, until: 0, now: 0 };
  let arena = null;
  let court = null;
  let courtFor = null;
  let effects = null;
  let trail = createBallTrail();
  let meterFeedback = null;
  let contest = null;
  let unsubscribe = [];

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let w = Math.round((rect.width || VIEW.WIDTH) * dpr);
    // Cap the backing store so big monitors don't melt phones' worth of fill rate.
    w = Math.min(w, 2560);
    const h = Math.round((w * VIEW.HEIGHT) / VIEW.WIDTH);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    scale = canvas.width / VIEW.WIDTH;
  }

  function slowMo(scaleValue, seconds) {
    tempo.scale = scaleValue;
    tempo.until = tempo.now + seconds;
  }

  function attach(match) {
    unsubscribe.forEach((off) => off());
    const [home, away] = match.teams;
    [home.kit, away.kit] = kitsFor(home, away);
    arena = createArena(home, away);
    const build = () => {
      court = createCourt(home);
      courtFor = home.def.id;
    };
    if (courtFor !== home.def.id) build();
    // Rebuild once the web fonts arrive so the floor lettering uses them.
    if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => match === currentMatch && build());
    effects = createEffects(createRng(7));
    trail = createBallTrail();
    camera.x = COURT.MID_X;
    meterFeedback = null;
    contest = null;
    currentMatch = match;
    const human = (p) => p && match.humanTeam >= 0 && p.team.index === match.humanTeam;
    const callout = (p, text, color, glow, size = 1) => emit(effects, 'callout', { x: p.x, y: p.y, z: p.z + p.height + 1.6 }, { text, color, glow, size });
    unsubscribe = [
      match.events.on('score', (e) => {
        cheer(arena, e.points >= 3 || e.buzzer ? 1.3 : e.freeThrow ? 0.25 : 0.8);
        const hoop = e.team.attacking;
        hoop.netSwish = 1;
        if (!e.freeThrow) emit(effects, 'points', rimSpot(hoop), { text: `+${e.points}`, color: e.team.kit?.trim ?? '#ffffff' });
        if (e.player && !e.freeThrow) celebrate(e.player);
        if (e.buzzer) {
          slowMo(0.3, 1.1);
          kick(camera, { punch: 0.8, at: hoop.rim.x });
          callout(e.player, 'AT THE BUZZER', '#ffd43b', '#ffb703', 1.3);
        }
      }),
      match.events.on('block', ({ player }) => {
        cheer(arena, 1.1);
        emit(effects, 'impact', { x: match.ball.x, y: match.ball.y, z: match.ball.z });
        kick(camera, { shake: 0.7, punch: 0.45, at: match.ball.x });
        slowMo(0.12, 0.09); // hit-stop: the hand meets the ball
        callout(player, 'REJECTED', '#ffffff', human(player) ? '#4dabf7' : null);
      }),
      match.events.on('dunk', ({ player }) => {
        cheer(arena, 1.4);
        const hoop = player.team.attacking;
        hoop.rimShake = 1;
        kick(camera, { shake: 1.25, punch: 1, at: hoop.rim.x });
        slowMo(0.1, 0.11);
        emit(effects, 'sparks', rimSpot(hoop));
        emit(effects, 'ripple', { x: hoop.rim.x, y: hoop.rim.y });
        emit(effects, 'flash', null, { strength: 0.22 });
      }),
      match.events.on('rim', (e) => {
        if (e.speed > 14) e.hoop.rimShake = Math.max(e.hoop.rimShake, 0.5);
      }),
      match.events.on('steal', ({ player }) => {
        cheer(arena, 0.6);
        if (human(player)) callout(player, 'PICKED', '#ffffff', '#4dabf7', 0.9);
      }),
      match.events.on('anklebreak', ({ player, defender }) => {
        cheer(arena, 1.2);
        kick(camera, { shake: 0.4, punch: 0.35, at: player.x });
        slowMo(0.35, 0.45);
        callout(defender, 'ANKLES!', '#ffd43b', '#ff922b', 1.15);
      }),
      match.events.on('heat', ({ player, tier }) => {
        if (tier === 'takeover') {
          callout(player, 'TAKEOVER', '#ff6b3d', '#ff3b30', 1.2);
          emit(effects, 'flash', null, { color: '255,90,40', strength: 0.18, time: 0.4 });
        } else if (tier === 'hot' && human(player)) callout(player, 'HEATING UP', '#ffa94d', '#ff6b3d', 0.85);
        else if (tier === 'cold' && human(player)) callout(player, 'ICE COLD', '#a5d8ff', '#4dabf7', 0.8);
      }),
      match.events.on('final', () => {
        const winner = home.score >= away.score ? home : away;
        emit(effects, 'confetti', null, { colors: [winner.colors.primary, winner.colors.trim, '#ffffff'] });
        cheer(arena, 1.6);
      }),
      match.events.on('release', (e) => {
        const shooter = e.player;
        // Contest arc: shown when you're in the play (your shot, or you're defending it).
        const defenders = match.teams[1 - shooter.team.index].players;
        const nearest = defenders.reduce((b, d) => (!b || Math.hypot(d.x - shooter.x, d.y - shooter.y) < Math.hypot(b.x - shooter.x, b.y - shooter.y) ? d : b), null);
        if (nearest && (shooter === match.controlled || nearest === match.controlled) && e.shot.type !== 'freeThrow') {
          contest = { shooter, from: { x: nearest.x, y: nearest.y }, contest: e.shot.contest, t: 1.1, t0: 1.1 };
        }
        if (shooter !== match.controlled) return;
        const a = shooter.action;
        meterFeedback = { grade: e.grade, fill: Math.min(1.12, a.t / a.apexT), apexT: a.apexT, green: e.shot.green ? a.green : null, t: 0.9 };
        meterFeedback.green = e.shot.green;
        meterFeedback.window = a.green;
        if (e.shot.green) {
          callout(shooter, 'GREEN', '#3ddc84', '#3ddc84', 1);
          emit(effects, 'flash', null, { color: '61,220,132', strength: 0.12, time: 0.18 });
          if (e.shot.points === 3) slowMo(0.55, 0.5);
        }
      }),
    ];
  }
  let currentMatch = null;

  function draw(match, dt, time, { debug = false, realDt = dt } = {}) {
    resize();
    tempo.now += realDt;
    if (tempo.now > tempo.until) tempo.scale = 1;
    if (meterFeedback) {
      meterFeedback.t -= dt;
      if (meterFeedback.t <= 0) meterFeedback = null;
    }
    if (contest) {
      contest.t -= dt;
      if (contest.t <= 0) contest = null;
    }
    updateCamera(camera, match, dt);
    const off = cameraOffsets(camera, time);
    setCamera({ x: off.x, zoom: camera.zoom, offsetY: off.y });
    const camX = off.x;
    const { ball } = match;

    // Start every frame from a clean canvas state, whatever the last one did.
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.imageSmoothingEnabled = true;
    drawStands(ctx, arena, camX, time, dt, match);
    drawCourt(ctx, court, scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawCourtside(ctx, arena, camX, time, match);
    drawFloorLighting(ctx, camX, time);

    for (const p of match.players) updatePlayerPose(p, match, dt);
    // Reflections in the gloss, then contact shadows.
    for (const p of match.players) drawPlayer(ctx, p, match, camX, { reflection: true });
    drawBall(ctx, ball, camX, { reflection: true });
    for (const p of match.players) drawShadow(ctx, p, camX);
    drawBallShadow(ctx, ball, camX);
    if (match.controlled && match.state !== 'final') drawControlRing(ctx, match.controlled, camX, time);
    drawContestArc(ctx, match, camX, contest);

    updateBallTrail(trail, ball);
    const shotClockOff = match.shotClock > match.clock && Number.isFinite(match.clock);
    const shotClock = (match.shotClockOn || match.state === 'live') && !shotClockOff ? Math.ceil(match.shotClock) : '';
    const drawables = [];
    for (const hoop of match.hoops) {
      const look = { pad: match.teams[0].colors.primary, shotClock: match.mode === 'practice' ? undefined : shotClock };
      drawables.push({ y: hoop.rim.y - 1.2, draw: () => drawHoopBack(ctx, hoop, camX, dt, look) });
      drawables.push({ y: hoop.rim.y + 0.85, draw: () => drawHoopFront(ctx, hoop, camX) });
    }
    for (const p of match.players) drawables.push({ y: p.y, draw: () => drawPlayer(ctx, p, match, camX) });
    const ballY = ball.holder ? Math.max(ball.y, ball.holder.y + 0.05) : ball.y;
    drawables.push({ y: ballY, draw: () => (drawBallTrail(ctx, trail, camX), drawBall(ctx, ball, camX)) });
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.draw();

    updateAndDrawEffects(ctx, effects, camX, dt, time);
    drawPlayArt(ctx, match, camX, time);
    const me = match.controlled;
    const shootingNow = me?.action && (me.action.type === 'gather' || me.action.type === 'shoot');
    if (me && match.state !== 'final' && !shootingNow && !meterFeedback) drawControlTag(ctx, me, camX);
    drawShotMeter(ctx, match, camX, meterFeedback, time);
    drawScreenFlash(ctx, effects);
    drawVignette(ctx);

    if (debug) {
      for (const p of match.players) drawHitboxes(ctx, p, match, camX);
      drawPredictedPath(ctx, match, camX);
    }
  }

  return { attach, draw, camera, tempo };
}

/** Broadcast lens falloff. */
function drawVignette(ctx) {
  const g = ctx.createRadialGradient(VIEW.WIDTH / 2, VIEW.HEIGHT * 0.55, VIEW.HEIGHT * 0.45, VIEW.WIDTH / 2, VIEW.HEIGHT * 0.55, VIEW.WIDTH * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW.WIDTH, VIEW.HEIGHT);
}
