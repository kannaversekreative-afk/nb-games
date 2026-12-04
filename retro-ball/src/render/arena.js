import { COURT } from '../config/constants.js';
import { createRng } from '../core/rng.js';
import { makeCanvas, mix } from './canvas.js';
import { FONT, PALETTE, luminance, rgba, shade } from './palette.js';

/** Team trim on a team background, unless they're too close to read — then white. */
const readable = (fg, bg) => (Math.abs(luminance(fg) - luminance(bg)) < 0.28 ? '#ffffff' : fg);
import { VIEW, project, projectNew } from './view.js';

/**
 * The building around the floor, all in world feet so it sits in the same
 * perspective as the court and slides past at the right speed:
 *
 *   upper deck · LED fascia ribbon · lower bowl · courtside seats ·
 *   LED ad boards · team benches · scorer's table · the haze under the lights
 *
 * The crowd is pre-rendered into strips (one per row of seats, a seated and
 * an on-their-feet version). A row of seats is a line of constant depth, so
 * each strip is drawn as one horizontal band, scaled by the row's
 * perspective. On big plays sections stand up at their own moment, which
 * reads as a real crowd reacting instead of a wallpaper.
 */

const W = VIEW.WIDTH;
/** World x span of the seating bowl (it wraps around behind the baselines). */
const SX0 = -46;
const SX1 = COURT.LENGTH + 46;
const PPF = 10; // strip texture pixels per foot
const STRIP_H = 48; // 4.8 ft: room for a fan on his feet with his arms up
const SEAT = 1.85; // seat spacing (ft)

/** Rows of the bowl, back to front: depth y, riser height z. */
const ROWS = (() => {
  const rows = [];
  // Upper deck, behind and above the fascia.
  for (let r = 15; r >= 0; r--) rows.push({ y: -60 - 2.5 * r, z: 25 + 1.6 * r, deck: 'upper' });
  // Lower bowl.
  for (let r = 13; r >= 0; r--) rows.push({ y: -15 - 2.85 * r, z: 1.2 + 1.3 * r, deck: 'lower' });
  // Courtside: three flat rows of floor seats.
  for (const y of [-12.4, -11.0, -9.6]) rows.push({ y, z: 0, deck: 'courtside' });
  return rows;
})();

const FASCIA = { y: -55.5, z0: 19.5, z1: 24.2 };
const AD_BOARDS = { y: -8.1, h: 1.7 };
const BENCH_Y = -5.6;
const TABLE = { y: -4.6, h: 2.6, half: 6.5 };

const SPONSORS = ['HOOP COLA', 'NIGHTSHIFT ENERGY', 'FASTBREAK AIR', 'CORNER STORE BANK', 'SWISH MOBILE', 'BACKBOARD INSURANCE'];
const NEUTRALS = ['#e9ecef', '#495057', '#868e96', '#f1f3f5', '#343a40', '#1c1c24', '#2b3a55', '#5c3d2e'];
const SKINS = ['#ffdbac', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5c3a1e'];
const HAIRS = ['#141414', '#3b2314', '#6b4423', '#c8a165', '#2b2b2b', '#8b2c1a', '#d9d9d9'];

// ─── Setup ──────────────────────────────────────────────────────────────────

export function createArena(home, away) {
  const rng = createRng(1977);
  const strips = buildStrips(rng, home.colors, away.colors);
  // Sections stand up on their own schedule: each 12-ft block has its own eagerness.
  const blocks = [];
  for (let i = 0; i < ROWS.length * 20; i++) blocks.push({ eager: 0.25 + rng.next() * 0.75, phase: rng.next() * 6.28 });
  return { home, away, strips, blocks, excitement: 0, flashes: [], rng, ribbonT: 0 };
}

/** Big play: the crowd gets up and the cameras go off. */
export function cheer(arena, amount) {
  arena.excitement = Math.min(1.6, arena.excitement + amount);
  const n = Math.round(amount * 26);
  for (let i = 0; i < n; i++) {
    const row = ROWS[Math.floor(arena.rng.next() * ROWS.length)];
    arena.flashes.push({ x: SX0 + arena.rng.next() * (SX1 - SX0), y: row.y, z: row.z + 2.6, t: 0.04 + arena.rng.next() * 0.45 });
  }
}

/** Every row's fans, seated and standing, painted once. */
function buildStrips(rng, homeColors, awayColors) {
  const width = Math.round((SX1 - SX0) * PPF);
  const sit = makeCanvas(width, STRIP_H * ROWS.length);
  const stand = makeCanvas(width, STRIP_H * ROWS.length);
  for (const c of [sit.ctx, stand.ctx]) c.imageSmoothingEnabled = true;
  ROWS.forEach((row, ri) => {
    const top = ri * STRIP_H;
    const seatColor = row.deck === 'courtside' ? '#1b1b26' : shade(homeColors.primary, row.deck === 'upper' ? -0.42 : -0.3);
    for (const ctx of [sit.ctx, stand.ctx]) {
      // Seat backs.
      ctx.fillStyle = seatColor;
      for (let x = 0; x < width; x += SEAT * PPF) ctx.fillRect(x + 2, top + STRIP_H - 16, SEAT * PPF - 4, 12);
    }
    const offset = (ri % 2) * SEAT * 0.5;
    for (let fx = SX0 + offset; fx < SX1; fx += SEAT) {
      // Aisles every ~30 ft in the bowl.
      if (row.deck !== 'courtside' && Math.abs(((fx - SX0) % 30) - 15) < 1.2) continue;
      if (rng.chance(row.deck === 'upper' ? 0.1 : 0.05)) continue; // empty seat
      const fan = makeFan(rng, homeColors, awayColors);
      const px = (fx - SX0) * PPF;
      paintFan(sit.ctx, px, top + STRIP_H - 6, fan, false);
      paintFan(stand.ctx, px, top + STRIP_H - 6, fan, true);
    }
  });
  return { sit: sit.canvas, stand: stand.canvas, width };
}

function makeFan(rng, homeColors, awayColors) {
  const r = rng.next();
  const shirt = r < 0.38 ? homeColors.primary : r < 0.5 ? homeColors.secondary : r < 0.58 ? homeColors.trim : r < 0.66 ? awayColors.primary : rng.pick(NEUTRALS);
  return {
    shirt,
    skin: rng.pick(SKINS),
    hair: rng.pick(HAIRS),
    bald: rng.chance(0.12),
    cap: rng.chance(0.12) ? rng.pick([homeColors.primary, '#111111', homeColors.trim]) : null,
    big: 0.85 + rng.next() * 0.3,
    arms: rng.chance(0.55),
    lean: rng.range(-1.5, 1.5),
  };
}

/** One fan, feet at (x, base) in strip pixels. */
function paintFan(ctx, x, base, f, standing) {
  const s = f.big;
  const lift = standing ? 12 : 0;
  const torsoH = 15 * s;
  const torsoW = 11 * s;
  const shoulder = base - 10 - torsoH - lift;
  const cx = x + 9 + f.lean;
  // Arms up when on his feet (some clap instead).
  if (standing && f.arms) {
    ctx.strokeStyle = f.skin;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - torsoW / 2 + 1, shoulder + 2);
    ctx.lineTo(cx - torsoW / 2 - 3, shoulder - 13);
    ctx.moveTo(cx + torsoW / 2 - 1, shoulder + 2);
    ctx.lineTo(cx + torsoW / 2 + 3, shoulder - 13);
    ctx.stroke();
  }
  // Torso.
  ctx.fillStyle = f.shirt;
  roundRect(ctx, cx - torsoW / 2, shoulder, torsoW, torsoH + lift + 2, 4);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(cx - torsoW / 2, shoulder + torsoH * 0.55, torsoW, torsoH * 0.45 + lift + 2);
  // Head.
  const hr = 4.4 * s;
  const hy = shoulder - hr + 1;
  ctx.fillStyle = f.skin;
  ctx.beginPath();
  ctx.arc(cx, hy, hr, 0, Math.PI * 2);
  ctx.fill();
  if (f.cap) {
    ctx.fillStyle = f.cap;
    ctx.beginPath();
    ctx.arc(cx, hy - 0.5, hr, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(cx - hr, hy - 1, hr * 2 + 2, 1.6);
  } else if (!f.bald) {
    ctx.fillStyle = f.hair;
    ctx.beginPath();
    ctx.arc(cx, hy - 0.6, hr, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fill();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ─── Drawing ────────────────────────────────────────────────────────────────

/** The bowl behind the floor: upper deck, fascia ribbon, lower bowl. Drawn before the floor. */
export function drawStands(ctx, arena, camX, time, dt, match) {
  arena.excitement = Math.max(0, arena.excitement - dt * 0.38);
  arena.ribbonT += dt;
  // The building: near-black with a cool haze.
  const g = ctx.createLinearGradient(0, 0, 0, VIEW.HEIGHT * 0.5);
  g.addColorStop(0, '#04050b');
  g.addColorStop(1, '#0d1020');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, VIEW.HEIGHT);

  // Rows back to front; the fascia goes in where the decks meet.
  let fasciaDone = false;
  ROWS.forEach((row, ri) => {
    if (row.deck === 'courtside') return;
    if (!fasciaDone && row.deck !== 'upper') {
      drawFascia(ctx, arena, camX, time, match);
      fasciaDone = true;
    }
    drawRow(ctx, arena, row, ri, camX, time);
  });
  drawStandsShade(ctx, camX);
  drawFlashes(ctx, arena, camX, dt);
}

/** Everything that stands on the floor beyond the far sideline. Drawn after the floor. */
export function drawCourtside(ctx, arena, camX, time, match) {
  ROWS.forEach((row, ri) => {
    if (row.deck === 'courtside') drawRow(ctx, arena, row, ri, camX, time);
  });
  drawAdBoards(ctx, arena, camX, time);
  drawBenches(ctx, match, camX, time);
  drawTable(ctx, arena, camX);
}

/** One row of fans: sections stand when the place gets loud, each at its own moment. */
function drawRow(ctx, arena, row, ri, camX, time) {
  const base = project(camX, row.y, row.z, camX);
  const k = base.k;
  const dh = (STRIP_H / PPF) * k;
  const y = base.sy - dh + (6 / PPF) * k;
  if (y > VIEW.HEIGHT || y + dh < -10) return;
  const xl = camX - W / 2 / k;
  const xr = camX + W / 2 / k;
  const blockW = 12;
  const first = Math.floor((Math.max(SX0, xl) - SX0) / blockW);
  const last = Math.floor((Math.min(SX1, xr) - SX0) / blockW);
  const hype = arena.excitement;
  for (let b = first; b <= last; b++) {
    const wx0 = SX0 + b * blockW;
    const blk = arena.blocks[(ri * 20 + b) % arena.blocks.length];
    const standing = hype * blk.eager > 0.55 + 0.12 * Math.sin(time * 3 + blk.phase);
    const src = standing ? arena.strips.stand : arena.strips.sit;
    const sx = VIEW.WIDTH / 2 + (wx0 - camX) * k;
    // Standing fans bob a little.
    const bob = standing ? Math.abs(Math.sin(time * 7 + blk.phase)) * 0.12 * k : 0;
    ctx.drawImage(src, (wx0 - SX0) * PPF, ri * STRIP_H, blockW * PPF, STRIP_H, sx, y - bob, blockW * k + 0.6, dh);
  }
}

/** Darken the stands as they climb away from the lights, and veil the far rows in haze. */
function drawStandsShade(ctx, camX) {
  const front = project(camX, -13, 0, camX).sy;
  const g = ctx.createLinearGradient(0, 0, 0, front);
  g.addColorStop(0, 'rgba(3,4,10,0.86)');
  g.addColorStop(0.45, 'rgba(6,8,20,0.5)');
  g.addColorStop(0.85, 'rgba(10,12,30,0.18)');
  g.addColorStop(1, 'rgba(10,12,30,0.05)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, front);
  // Light haze hanging under the roof.
  const haze = ctx.createRadialGradient(W / 2, -60, 40, W / 2, -60, W * 0.7);
  haze.addColorStop(0, 'rgba(180,200,255,0.10)');
  haze.addColorStop(1, 'rgba(180,200,255,0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, W, front);
}

/** The LED ribbon between the decks: scrolling wordmarks, team colours, the score. */
function drawFascia(ctx, arena, camX, time, match) {
  const top = project(camX, FASCIA.y, FASCIA.z1, camX);
  const bot = project(camX, FASCIA.y, FASCIA.z0, camX);
  const h = bot.sy - top.sy;
  if (bot.sy < -4 || top.sy > VIEW.HEIGHT) return;
  const k = top.k;
  ctx.fillStyle = '#05060c';
  ctx.fillRect(0, top.sy - 2, W, h + 4);
  const { home, away } = arena;
  const [ht, at] = match.teams;
  const loud = arena.excitement > 0.85;
  const segW = 34;
  const scroll = (arena.ribbonT * 6) % (segW * 3);
  const xl = camX - W / 2 / k;
  const xr = camX + W / 2 / k;
  for (let i = Math.floor((xl + scroll) / segW) - 1; i * segW - scroll < xr + segW; i++) {
    const wx = i * segW - scroll;
    const sx = W / 2 + (wx - camX) * k;
    const sw = segW * k;
    const kind = ((i % 4) + 4) % 4;
    let bg = '#0b0d1c';
    let fg = '#ffffff';
    let text = '';
    if (loud) {
      bg = Math.floor(time * 6 + i) % 2 ? home.colors.primary : home.colors.secondary;
      fg = Math.floor(time * 6 + i) % 2 ? home.colors.secondary : home.colors.primary;
      text = kind % 2 ? 'DEFENSE' : 'LET\'S GO';
    } else if (kind === 0) {
      bg = mix(home.colors.primary, '#000000', 0.25);
      fg = readable(home.colors.trim, bg);
      text = home.def.name.toUpperCase();
    } else if (kind === 1) {
      text = `${at.abbr} ${at.score}   ${ht.abbr} ${ht.score}`;
    } else if (kind === 2) {
      text = SPONSORS[((i % SPONSORS.length) + SPONSORS.length) % SPONSORS.length];
      fg = '#cfd6ff';
    } else {
      bg = mix(away.colors.primary, '#000000', 0.55);
      text = 'RETRO BALL';
      fg = '#ffffff';
    }
    ctx.fillStyle = bg;
    ctx.fillRect(sx, top.sy, sw - 1, h);
    ctx.fillStyle = fg;
    ctx.font = `800 ${Math.round(h * 0.62)}px ${FONT.display}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, sx + sw / 2, top.sy + h / 2 + 1);
  }
  // LED grain and a glow spill on the rows below.
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let y = top.sy; y < bot.sy; y += 2) ctx.fillRect(0, y, W, 1);
  const spill = ctx.createLinearGradient(0, bot.sy, 0, bot.sy + h * 3);
  spill.addColorStop(0, rgba(home.colors.primary, loud ? 0.35 : 0.16));
  spill.addColorStop(1, rgba(home.colors.primary, 0));
  ctx.fillStyle = spill;
  ctx.fillRect(0, bot.sy, W, h * 3);
}

/** Camera flashes in the crowd on big plays. */
function drawFlashes(ctx, arena, camX, dt) {
  arena.flashes = arena.flashes.filter((f) => (f.t -= dt) > 0);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const f of arena.flashes) {
    const p = project(f.x, f.y, f.z, camX);
    if (p.sx < -10 || p.sx > W + 10) continue;
    const r = 1.2 * p.k * Math.min(1, f.t * 6);
    const g = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, r);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(p.sx - r, p.sy - r, r * 2, r * 2);
  }
  ctx.restore();
}

/** LED ad boards in front of the courtside seats (they flash team colours on big plays). */
function drawAdBoards(ctx, arena, camX, time) {
  const top = project(camX, AD_BOARDS.y, AD_BOARDS.h, camX);
  const bot = project(camX, AD_BOARDS.y, 0, camX);
  const k = top.k;
  const h = bot.sy - top.sy;
  const { home } = arena;
  const loud = arena.excitement > 0.9 && Math.floor(time * 5) % 2 === 0;
  const segW = 20;
  const xl = camX - W / 2 / k;
  const xr = camX + W / 2 / k;
  for (let i = Math.floor((xl + 30) / segW) - 1; i * segW - 30 < xr; i++) {
    const wx = i * segW - 30;
    // Leave the gap where the benches and scorer's table sit.
    if (wx + segW > COURT.MID_X - 24 && wx < COURT.MID_X + 24) continue;
    const sx = W / 2 + (wx - camX) * k;
    const sw = segW * k - 2;
    const idx = ((i % SPONSORS.length) + SPONSORS.length) % SPONSORS.length;
    const cycle = Math.floor(time / 7 + i * 0.37) % 3;
    const text = cycle === 2 ? home.def.name.toUpperCase() : SPONSORS[idx];
    const bg = loud ? home.colors.primary : cycle === 2 ? mix(home.colors.primary, '#000000', 0.35) : '#0a0b16';
    const g = ctx.createLinearGradient(0, top.sy, 0, bot.sy);
    g.addColorStop(0, shade(bg, 0.06));
    g.addColorStop(1, shade(bg, -0.04));
    ctx.fillStyle = g;
    ctx.fillRect(sx, top.sy, sw, h);
    ctx.fillStyle = loud ? '#ffffff' : cycle === 2 ? readable(home.colors.trim, bg) : '#e9ecef';
    ctx.font = `800 ${Math.round(h * 0.6)}px ${FONT.display}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, sx + sw / 2, top.sy + h / 2 + 1);
  }
  // Floor glow from the boards.
  ctx.fillStyle = 'rgba(120,140,255,0.05)';
  ctx.fillRect(0, bot.sy, W, h * 0.6);
}

/** Team benches either side of the table, with the real bench players in warm-ups. */
function drawBenches(ctx, match, camX, time) {
  match.teams.forEach((team, i) => {
    const x0 = i === 0 ? COURT.MID_X - 22 : COURT.MID_X + 8;
    const x1 = i === 0 ? COURT.MID_X - 8 : COURT.MID_X + 22;
    const a = projectNew(x0, BENCH_Y, 0, camX);
    const b = projectNew(x1, BENCH_Y, 0, camX);
    if (b.sx < -40 || a.sx > W + 40) return;
    // Chairs in a row.
    const kit = team.kit ?? { jersey: team.colors.primary, trim: team.colors.trim };
    const bench = team.bench.slice(0, 8);
    const n = Math.max(6, bench.length);
    const step = (x1 - x0) / n;
    for (let s = 0; s < n; s++) {
      const p = projectNew(x0 + step * (s + 0.5), BENCH_Y, 0, camX);
      const k = p.k;
      // Chair: dark frame, team-colour back.
      ctx.fillStyle = '#0b0c13';
      ctx.fillRect(p.sx - 0.75 * k, p.sy - 1.7 * k, 1.5 * k, 0.25 * k);
      ctx.fillRect(p.sx - 0.7 * k, p.sy - 1.5 * k, 0.12 * k, 1.5 * k);
      ctx.fillRect(p.sx + 0.58 * k, p.sy - 1.5 * k, 0.12 * k, 1.5 * k);
      ctx.fillStyle = shade(team.colors.primary, -0.45);
      ctx.fillRect(p.sx - 0.75 * k, p.sy - 3.4 * k, 1.5 * k, 1.5 * k);
      const pl = bench[s];
      if (pl) drawSeated(ctx, pl, kit, p, time, s);
    }
  });
}

function drawSeated(ctx, p, kit, at, time, seat) {
  const k = at.k;
  const tall = (p.height - 6) * 0.5;
  const bob = Math.sin(time * 1.3 + seat * 1.7) > 0.95 ? 0.08 : 0;
  const hip = at.sy - 1.7 * k;
  const shoulder = hip - (2.1 + tall + bob) * k;
  const look = p.look ?? {};
  const skin = ['#ffdbac', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5c3a1e'][look.skin ?? 3] ?? '#c68642';
  // Legs.
  ctx.fillStyle = '#20222e';
  ctx.fillRect(at.sx - 0.2 * k, hip - 0.1 * k, 0.9 * k, 1.8 * k);
  // Warm-up top.
  ctx.fillStyle = kit.jersey;
  ctx.beginPath();
  ctx.moveTo(at.sx - 0.75 * k, shoulder + 0.2 * k);
  ctx.lineTo(at.sx + 0.75 * k, shoulder + 0.2 * k);
  ctx.lineTo(at.sx + 0.65 * k, hip + 0.1 * k);
  ctx.lineTo(at.sx - 0.65 * k, hip + 0.1 * k);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = kit.trim;
  ctx.fillRect(at.sx - 0.75 * k, shoulder + 0.15 * k, 1.5 * k, 0.18 * k);
  // Head.
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(at.sx, shoulder - 0.4 * k, 0.42 * k, 0, Math.PI * 2);
  ctx.fill();
}

/** Scorer's table at center court. */
function drawTable(ctx, arena, camX) {
  const { home } = arena;
  const a = projectNew(COURT.MID_X - TABLE.half, TABLE.y, 0, camX);
  const b = projectNew(COURT.MID_X + TABLE.half, TABLE.y, TABLE.h, camX);
  if (b.sx < 0 || a.sx > W) return;
  const back = projectNew(COURT.MID_X - TABLE.half, TABLE.y - 2.2, TABLE.h, camX);
  // Top surface.
  ctx.fillStyle = '#1a1c28';
  ctx.fillRect(a.sx, back.sy, b.sx - a.sx, b.sy - back.sy + 1);
  // Front face: an LED panel.
  const h = a.sy - b.sy;
  const g = ctx.createLinearGradient(0, b.sy, 0, a.sy);
  g.addColorStop(0, shade(home.colors.primary, 0.08));
  g.addColorStop(1, shade(home.colors.primary, -0.18));
  ctx.fillStyle = g;
  ctx.fillRect(a.sx, b.sy, b.sx - a.sx, h);
  ctx.fillStyle = readable(home.colors.trim, home.colors.primary);
  ctx.font = `800 ${Math.round(h * 0.5)}px ${FONT.display}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${home.def.city.toUpperCase()} ${home.def.name.toUpperCase()}`, (a.sx + b.sx) / 2, b.sy + h / 2 + 1);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(a.sx, b.sy, b.sx - a.sx, Math.max(1, h * 0.08));
  void PALETTE;
}
