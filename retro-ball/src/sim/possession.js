import { SIM } from '../config/sim.js';
import { clamp } from '../core/math.js';
import { tickEnergy, lineup } from './bench.js';
import { ZONES, expectedPoints, foulZone, freeThrowProbability, isThree, makeProbability } from './shot-model.js';
import { weightedPick } from './sim-player.js';

/**
 * One possession, played as a chain of basketball decisions:
 *
 *   start (transition or bring it up)
 *   → an initiator (usage) runs a play (his tendencies)
 *   → the defense reacts (its scheme; doubles a star; help rotates)
 *   → the ball handler reads it: shoot, kick, dump off, or reset
 *   → the shot (zone, contest, block, foul) or a turnover
 *   → rebound (an offensive board keeps the possession alive)
 *
 * Ratings decide how each matchup goes; success chances for shots come
 * from the shared shot model. Everything that happens is explainable from
 * the players on the floor and what they chose.
 */

const g = (rng, { mean, sd }) => Math.max(0.6, mean + rng.gaussian() * sd);
const uniform = (rng, [a, b]) => a + (b - a) * rng.next();

/** Matchup edge: rating difference scaled to roughly ±1, plus game-day noise. */
const edge = (rng, off, def, noise = 1) => (off - def) / 24 + rng.gaussian() * noise;

export function runPossession(game) {
  const off = game.teams[game.poss];
  const def = game.teams[1 - game.poss];
  const ctx = {
    game,
    off,
    def,
    rng: game.rng,
    shotClock: game.nextShotClock ?? 24,
    carry: 0,
    actions: 0,
  };
  game.nextShotClock = 24;
  game.deadBall = false;

  const late = lateGame(game, off, def);
  if (late.defenseFouls) return intentionalFoul(ctx);

  // Getting into the offense.
  const start = game.start ?? 'dead';
  // Teams that like to run (tendency) and play fast (style) push more often.
  const push = clamp(0.7 + (1 - off.strategy.pace) * 3 + (avgTend(off, 'transition') - 50) / 200, 0.4, 1.4);
  const transition = ctx.rng.chance((SIM.TRANSITION_CHANCE[start] ?? 0) * push);
  if (transition) {
    if (!elapse(ctx, g(ctx.rng, SIM.TRANSITION_TIME) * off.strategy.pace)) return;
    const result = fastBreak(ctx);
    if (result) return finish(ctx, result);
  } else if (start === 'made' || start === 'dead' || start === 'periodStart') {
    if (!elapse(ctx, g(ctx.rng, SIM.BRING_UP_AFTER_MAKE) * off.strategy.pace)) return;
  } else if (!elapse(ctx, g(ctx.rng, SIM.BRING_UP_AFTER_MISS) * off.strategy.pace)) return;

  // Half-court offense.
  for (;;) {
    if (ctx.shotClock <= 0) return turnover(ctx, holder(ctx), { kind: 'shotClock' });
    const hold = holdDecision(game, off, ctx);
    let t = g(ctx.rng, SIM.ACTION_TIME) * off.strategy.pace;
    if (hold > 0) t = Math.max(t, Math.min(hold, ctx.shotClock - 4));
    t = Math.min(t, Math.max(0.5, ctx.shotClock - 0.5));
    if (!elapse(ctx, t)) return;
    ctx.actions++;
    const result = runAction(ctx, late);
    if (!result) continue; // reset — swing it and run something else
    return finish(ctx, result);
  }
}

// ─── Plays ─────────────────────────────────────────────────────────────────

function runAction(ctx, late) {
  const { rng, off, def } = ctx;
  const O = lineup(off);
  const D = lineup(def);
  const scheme = def.strategy.defense;
  // Usage: who has the ball in his hands. A star initiates ~35% of trips, a role player ~12%.
  const initiator = weightedPick(rng, O, (p) => (15 + p.t.usage) * (0.7 + p.ovr / 200));
  ctx.handler = initiator;

  // Ball security against the pressure in front of him.
  const guard = matchup(ctx, initiator);
  const security = (initiator.r.handle + initiator.r.pass + initiator.r.iq) / 3;
  const pressure = (guard.r.steal + guard.r.perimD) / 2 + (scheme === 'zone' ? -4 : 0);
  const toChance = SIM.TURNOVER_PER_ACTION * Math.exp((pressure - security) / 32) * (ctx.carry > 0.5 ? 0.8 : 1);
  if (rng.chance(toChance)) return { kind: 'turnover', player: initiator, defender: guard };

  const foulChance = SIM.NONSHOOTING_FOUL_PER_ACTION * (1.1 - (guard.r.perimD + guard.r.iq) / 400) * foulBias(ctx);
  if (rng.chance(foulChance)) return { kind: 'foul', player: initiator, defender: pickFouler(ctx, D) };

  // Star treatment: a dominant scorer draws a double team, and has to give it up.
  if (initiator.ovr >= 84 && rng.chance(0.06 + (initiator.ovr - 84) * 0.025)) return doubleTeam(ctx, initiator, O, D);

  const play = choosePlay(ctx, initiator, O, scheme, late);
  switch (play) {
    case 'pnr': return pickAndRoll(ctx, initiator, O, D, scheme, late);
    case 'post': return postUp(ctx, initiator, O, D, late);
    case 'spot': return ballMovement(ctx, initiator, O, D, late);
    case 'cut': return cutter(ctx, initiator, O, D, late);
    default: return isolation(ctx, initiator, O, D, scheme, late);
  }
}

function choosePlay(ctx, p, O, scheme, late) {
  const { rng } = ctx;
  const t = p.t;
  const bigs = O.filter((q) => q !== p && (q.pos === 'C' || q.pos === 'PF'));
  const w = {
    pnr: bigs.length ? t.pickRoll * (p.r.handle / 70) : 0,
    iso: (t.usage * 0.4 + t.drive * 0.4) * ((p.r.handle + p.r.speed) / 150),
    post: t.postUp * (p.r.post / 60) * (p.pos === 'C' || p.pos === 'PF' || p.pos === 'SF' ? 1 : 0.3),
    spot: 34 + (100 - t.usage) * 0.45 + t.passFirst * 0.3,
    cut: O.some((q) => q !== p && q.t.cut > 60) ? 14 : 4,
  };
  if (scheme === 'zone') { w.iso *= 0.7; w.pnr *= 0.8; w.spot *= 1.4; }
  if (scheme === 'switch') { w.iso *= 1.25; w.pnr *= 0.85; }
  if (late.needThree) { w.post *= 0.2; w.cut *= 0.2; w.spot *= 1.5; }
  return weightedPick(rng, Object.keys(w), (k) => w[k]);
}

function isolation(ctx, p, O, D, scheme, late) {
  const { rng } = ctx;
  const d = matchup(ctx, p);
  const attack = p.r.handle * 0.35 + p.r.speed * 0.35 + p.r.layup * 0.3 + (p.r.iq - 70) * 0.1;
  const guard = d.r.perimD * 0.6 + d.r.speed * 0.4;
  const adv = edge(rng, attack, guard) + ctx.carry + coachEdge(ctx);
  if (adv > 0.35 && !late.needThree) return drive(ctx, p, O, D, scheme, d);
  if (adv > -0.1 || ctx.shotClock < 5) {
    const quality = adv > 0.35 ? 'open' : adv > -0.6 ? 'tight' : 'smothered';
    return pullUp(ctx, p, quality, late);
  }
  ctx.carry = Math.max(0, adv + 0.5) * 0.3;
  return null;
}

/** He's past his man: does the help come, and does he find the open man? */
function drive(ctx, p, O, D, scheme, beaten) {
  const { rng } = ctx;
  const helper = D.filter((q) => q !== beaten).reduce((a, b) => (b.r.interiorD + b.r.block > a.r.interiorD + a.r.block ? b : a));
  const helpChance = clamp(0.42 + helper.r.iq / 300 + (scheme === 'zone' ? 0.25 : scheme === 'drop' ? 0.1 : 0), 0, 0.92);
  if (!rng.chance(helpChance)) return look(p, 'rim', quality(rng, 'open'), { movement: 0 });
  // Help came. Read it.
  const vision = 0.25 + p.r.pass / 260 + p.t.passFirst / 300 + p.r.iq / 600;
  if (rng.chance(clamp(vision, 0.1, 0.9))) {
    const options = O.filter((q) => q !== p);
    const big = options.find((q) => q === matchupOwner(ctx, helper)) ?? null;
    const shooter = bestShooter(ctx, options, 'wideOpen');
    const dumpOff = big ? look(big, 'rim', quality(rng, 'open'), { assister: p, movement: 0.1 }) : null;
    const kick = shooter ? catchAndShoot(ctx, shooter, 'wideOpen', p) : null;
    if (dumpOff && (!kick || expectedPoints(big, dumpOff) > expectedPoints(shooter, kick))) return dumpOff;
    if (kick) return kick;
  }
  return look(p, rng.chance(0.75) ? 'rim' : 'paint', quality(rng, rng.chance(0.55) ? 'tight' : 'smothered'), { movement: 0.3, protector: helper });
}

function pullUp(ctx, p, q, late) {
  const { rng } = ctx;
  const t = p.t;
  const threeW = t.threes * (p.r.three / 70) * (1 + ctx.off.strategy.threeBias) * (late.needThree ? 6 : 1);
  const midW = t.midrange * (p.r.mid / 70) * (late.needThree ? 0.1 : 1);
  const floaterW = (t.drive * 0.9 + t.postUp * 0.3) * (p.r.close / 70) * (late.needThree ? 0.05 : 1);
  const zone = weightedPick(rng, ['three', 'mid', 'paint'], (z) => (z === 'three' ? threeW : z === 'mid' ? midW : floaterW));
  return look(p, zone, quality(rng, q), { movement: zone === 'three' && rng.chance(0.35) ? SIM.MOVEMENT.stepBack : SIM.MOVEMENT.pullUp });
}

function pickAndRoll(ctx, p, O, D, scheme, late) {
  const { rng } = ctx;
  const screener = weightedPick(rng, O.filter((q) => q !== p && (q.pos === 'C' || q.pos === 'PF')), (q) => 20 + q.t.rollMan + q.base.strength / 2);
  const rolls = rng.chance(screener.t.rollMan / 100);
  const d = matchup(ctx, p);
  const big = matchup(ctx, screener);
  const read = p.r.handle * 0.3 + p.r.pass * 0.3 + p.r.iq * 0.2 + p.r.speed * 0.2 + (screener.base.strength - 60) * 0.1;
  const adv = edge(rng, read, d.r.perimD * 0.5 + big.r.perimD * 0.2 + big.r.iq * 0.3) + ctx.carry + coachEdge(ctx);

  if (scheme === 'switch') {
    // The switch hands someone a mismatch. Hunt it.
    const guardOnBig = big.base.speed + 10 < p.base.speed;
    if (guardOnBig && rng.chance(0.6)) {
      ctx.carry = 0.35;
      return isolation(ctx, p, O, D, 'man', late);
    }
    if (rolls && screener.base.post + screener.base.strength > d.base.strength + d.base.interiorD + 20) {
      return look(screener, rng.chance(0.6) ? 'rim' : 'paint', quality(rng, adv > 0 ? 'open' : 'tight'), { assister: rng.chance(0.4) ? p : null, movement: 0.1 });
    }
  }
  if (scheme === 'drop' && adv > -0.4) {
    // The big sits back: the pull-up is there.
    if (p.t.midrange + p.r.mid > p.t.threes + p.r.three - 10 || rng.chance(0.4)) return look(p, rng.chance(0.75) ? 'mid' : 'paint', quality(rng, 'open'), { movement: SIM.MOVEMENT.pullUp });
    return look(p, 'three', quality(rng, 'open'), { movement: SIM.MOVEMENT.pullUp });
  }
  if (adv > 0.7 && !late.needThree) return drive(ctx, p, O, D, scheme, d);
  if (adv > 0.1) {
    if (rolls) {
      const vision = p.r.pass / 100;
      if (rng.chance(vision)) return look(screener, 'rim', quality(rng, adv > 0.45 ? 'open' : 'tight'), { assister: p, movement: 0.1 });
    } else if (screener.r.three > 62 || screener.t.threes > 55) {
      return catchAndShoot(ctx, screener, adv > 0.4 ? 'wideOpen' : 'open', p) ?? null;
    } else {
      return look(screener, 'mid', quality(rng, 'open'), { assister: p, movement: SIM.MOVEMENT.catchAndShoot });
    }
  }
  if (adv > -0.5 && rng.chance(0.45)) return pullUp(ctx, p, 'tight', late);
  ctx.carry = 0.2;
  return null;
}

function postUp(ctx, p, O, D, late) {
  const { rng } = ctx;
  const d = matchup(ctx, p);
  const power = p.r.post * 0.45 + p.base.strength * 0.35 + p.r.close * 0.2;
  const stop = d.r.interiorD * 0.5 + d.base.strength * 0.5;
  const adv = edge(rng, power, stop) + coachEdge(ctx);
  // Good post scorers draw the double — and a good passer punishes it.
  if ((p.ovr >= 78 || adv > 0.8) && rng.chance(0.3)) {
    if (rng.chance(p.r.pass / 140)) {
      const shooter = bestShooter(ctx, O.filter((q) => q !== p), 'wideOpen');
      if (shooter) return catchAndShoot(ctx, shooter, 'wideOpen', p);
    }
    if (rng.chance(0.18)) return { kind: 'turnover', player: p, defender: d };
  }
  const entry = rng.chance(0.45) ? weightedPick(rng, O.filter((q) => q !== p), (q) => q.r.pass) : null;
  if (adv > 0.45) return look(p, 'rim', quality(rng, adv > 1 ? 'open' : 'tight'), { assister: entry, movement: 0.2, protector: d });
  if (adv > -0.4 || ctx.shotClock < 6) return look(p, 'paint', quality(rng, adv > 0 ? 'tight' : 'smothered'), { assister: entry, movement: 0.35, protector: d });
  ctx.carry = 0.1;
  return null;
}

/** Swing it around the perimeter until the closeout is late. */
function ballMovement(ctx, p, O, D, late) {
  const { rng } = ctx;
  const passQuality = (p.r.pass + p.r.iq) / 2;
  const roll = rng.next() + ctx.carry * 0.4 + (passQuality - 70) / 300 + (ctx.def.strategy.defense === 'zone' ? 0.1 : 0);
  // NBA tracking: ~39% of threes are wide open, ~42% open, ~19% tight.
  const q = roll > 0.6 ? 'wideOpen' : roll > 0.18 ? 'open' : 'tight';
  const shooter = bestShooter(ctx, O.filter((x) => x !== p), q);
  if (!shooter) return null;
  // A weak shooter attacks the closeout instead of shooting it.
  if (shooter.r.three < 64 && shooter.t.drive > 35 && rng.chance(0.65)) {
    // Attacking a closeout off the catch: a finish here is usually assisted.
    ctx.carry = 0.45;
    const result = isolation(ctx, shooter, O, D, 'man', late);
    if (result?.kind === 'shot' && !result.assister && rng.chance(0.5)) result.assister = p;
    return result;
  }
  return catchAndShoot(ctx, shooter, q, p);
}

function cutter(ctx, p, O, D, late) {
  const { rng } = ctx;
  const c = weightedPick(rng, O.filter((q) => q !== p), (q) => q.t.cut ** 1.5);
  const d = matchup(ctx, c);
  const adv = edge(rng, c.r.speed * 0.5 + c.r.iq * 0.5, d.r.iq * 0.5 + d.r.perimD * 0.5);
  if (adv > 0.5 && !late.needThree) {
    if (rng.chance(0.08 + (100 - p.r.pass) / 500)) return { kind: 'turnover', player: p, defender: d };
    return look(c, 'rim', quality(rng, adv > 1 ? 'wideOpen' : 'open'), { assister: p, movement: 0.15 });
  }
  return null;
}

/** Two on the star: he gives it up and the defense is in rotation (4-on-3). */
function doubleTeam(ctx, star, O, D) {
  const { rng } = ctx;
  if (rng.chance(0.12 * (1.3 - star.r.pass / 100))) return { kind: 'turnover', player: star, defender: matchup(ctx, star) };
  if (rng.chance(0.18 + star.t.usage / 600)) return pullUp(ctx, star, 'smothered', { needThree: false });
  ctx.carry = 0.9;
  const shooter = bestShooter(ctx, O.filter((q) => q !== star), rng.chance(0.55) ? 'wideOpen' : 'open');
  return shooter ? catchAndShoot(ctx, shooter, 'open', star) : null;
}

function fastBreak(ctx) {
  const { rng, off } = ctx;
  const O = lineup(off);
  const leader = weightedPick(rng, O, (p) => p.r.speed + p.r.handle + p.t.transition);
  ctx.handler = leader;
  const roll = rng.next();
  if (roll < 0.06) return { kind: 'turnover', player: leader, defender: weightedPick(rng, lineup(ctx.def), (p) => p.r.speed) };
  if (roll < 0.55) {
    const finisher = rng.chance(0.5) ? weightedPick(rng, O.filter((p) => p !== leader), (p) => p.r.speed + p.t.transition) : leader;
    return look(finisher, 'rim', quality(rng, rng.chance(0.45) ? 'wideOpen' : 'open'), { assister: finisher === leader ? null : leader, movement: 0.2, dunkBoost: 0.25 });
  }
  if (roll < 0.75) {
    const trailer = bestShooter(ctx, O.filter((p) => p !== leader), 'open');
    if (trailer) return catchAndShoot(ctx, trailer, 'open', leader);
  }
  return null; // pull it out and run offense
}

// ─── Looks and decisions ───────────────────────────────────────────────────

function quality(rng, q) {
  return { level: q, contest: uniform(rng, SIM.CONTEST[q]) };
}

function look(shooter, zone, q, { assister = null, movement = 0, protector = null, dunkBoost = 0 } = {}) {
  const [a, b] = ZONES[zone].distance;
  return { kind: 'shot', shooter, zone, quality: q.level, contest: q.contest, movement, assister, protector, dunkBoost, distance: (a + b) / 2, spread: [a, b] };
}

function catchAndShoot(ctx, shooter, q, passer) {
  const { rng } = ctx;
  const threeW = shooter.t.threes * (shooter.r.three / 72) ** 2 * (1 + ctx.off.strategy.threeBias);
  const midW = shooter.t.midrange * (shooter.r.mid / 75) * 0.35;
  let zone = weightedPick(rng, ['three', 'mid'], (z) => (z === 'three' ? threeW : midW));
  if (zone === 'three' && rng.chance(0.25)) zone = 'corner3';
  return look(shooter, zone, quality(rng, q), { assister: rng.chance(0.93) ? passer : null, movement: SIM.MOVEMENT.catchAndShoot });
}

/** Who the ball finds. Better shooters get more looks, but defenses deny the best one. */
function bestShooter(ctx, options, q) {
  if (!options.length) return null;
  // Elite shooters are denied: defenses stay attached and make someone else beat them.
  return weightedPick(ctx.rng, options, (p) => (p.r.three / 60) * (0.35 + p.t.threes / 100) / (1 + Math.max(0, p.r.three - 82) / 12));
}

/** Take it, or keep the ball moving? The bar drops as the shot clock runs. */
function wantsShot(ctx, l) {
  const sc = ctx.shotClock;
  if (sc < 4) return true;
  const shooter = l.shooter;
  const ev = expectedPoints(shooter, { ...l, fatigue: shooter.fatigue });
  const bar = 0.98 - (1 - sc / 24) * 0.55 - (shooter.t.usage - 50) / 500 - ctx.actions * 0.04;
  return ev >= bar;
}

function finish(ctx, result) {
  if (result.kind === 'shot') {
    if (!wantsShot(ctx, result) && ctx.shotClock > 4 && ctx.game.clock > 3) {
      ctx.carry = result.quality === 'wideOpen' ? 0.3 : 0.1;
      return continuePossession(ctx);
    }
    return shoot(ctx, result);
  }
  if (result.kind === 'turnover') return turnover(ctx, result.player, result);
  if (result.kind === 'foul') return nonShootingFoul(ctx, result.player, result.defender);
  return continuePossession(ctx);
}

/** Back into the half-court loop (after a pass-up or an offensive rebound). */
function continuePossession(ctx) {
  for (;;) {
    if (ctx.shotClock <= 0) return turnover(ctx, holder(ctx), { kind: 'shotClock' });
    let t = g(ctx.rng, SIM.ACTION_TIME) * ctx.off.strategy.pace;
    t = Math.min(t, Math.max(0.5, ctx.shotClock - 0.5));
    if (!elapse(ctx, t)) return;
    ctx.actions++;
    const result = runAction(ctx, lateGame(ctx.game, ctx.off, ctx.def));
    if (!result) continue;
    if (result.kind === 'shot' && !wantsShot(ctx, result) && ctx.shotClock > 4 && ctx.game.clock > 3) {
      ctx.carry = 0.15;
      continue;
    }
    if (result.kind === 'shot') return shoot(ctx, result);
    if (result.kind === 'turnover') return turnover(ctx, result.player, result);
    return nonShootingFoul(ctx, result.player, result.defender);
  }
}

// ─── Outcomes ──────────────────────────────────────────────────────────────

function shoot(ctx, l) {
  const { rng, game, off, def } = ctx;
  const shooter = l.shooter;
  const D = lineup(def);
  const zoneKey = foulZone(l.zone);
  const distance = uniform(rng, l.spread);
  const three = isThree(l.zone);
  const line = shooter.line;

  // Rim protection: the best shot blocker on the floor, or the man who contested.
  // Whoever is in position: usually the best shot blocker, but help comes from everywhere.
  const protector = l.protector ?? weightedPick(rng, D, (q) => (q.r.block / 60) ** 3);
  const blockChance = SIM.BLOCK[zoneKey] * (protector.r.block / 62) ** 1.8 * (0.35 + l.contest * 1.3) * (l.zone === 'rim' ? 1.25 - shooter.base.strength / 300 : 1);
  if (rng.chance(blockChance)) {
    line.fga++;
    if (three) line.tpa++;
    protector.line.blk++;
    game.log?.('block', { shooter, by: protector });
    return rebound(ctx, l, { blocked: true });
  }

  const foulChance = SIM.SHOOTING_FOUL[zoneKey] * (0.55 + l.contest * 0.9) * (1 + (shooter.base.strength - 60) / 150) * (1.2 - (protector.r.iq + protector.r.interiorD) / 400) * foulBias(ctx);
  const fouled = rng.chance(foulChance);
  const dunk = l.zone === 'rim' && shooter.r.dunk >= 55 && rng.chance(clamp((shooter.r.dunk - 50) / 70 + l.dunkBoost - l.contest * 0.4, 0, 0.9));
  const p = makeProbability(shooter, {
    zone: l.zone,
    contest: l.contest + (fouled ? 0.35 : 0),
    movement: l.movement,
    fatigue: shooter.fatigue,
    distance,
    dunk,
    multiplier: (game.homeIndex === game.poss ? SIM.HOME_SPREAD : 1) * gameScript(game, off, def),
  });
  const made = rng.chance(p);
  const fouler = fouled ? (l.protector && rng.chance(0.6) ? l.protector : pickFouler(ctx, D)) : null;

  if (fouled && !made) {
    chargeFoul(ctx, fouler);
    game.log?.('shootingFoul', { shooter, by: fouler });
    return freeThrows(ctx, shooter, three ? 3 : 2);
  }
  line.fga++;
  if (three) line.tpa++;
  if (made) {
    line.fgm++;
    if (three) line.tpm++;
    score(ctx, off, shooter, three ? 3 : 2);
    if (l.assister && l.assister !== shooter) l.assister.line.ast++;
    game.log?.('made', { shooter, zone: l.zone, dunk, assister: l.assister });
    if (fouled) {
      chargeFoul(ctx, fouler);
      return freeThrows(ctx, shooter, 1);
    }
    return endPossession(ctx, 'made');
  }
  game.log?.('miss', { shooter, zone: l.zone });
  return rebound(ctx, l, { blocked: false });
}

function rebound(ctx, l, { blocked }) {
  const { rng, game, off, def } = ctx;
  const O = lineup(off);
  const D = lineup(def);
  const crash = O.reduce((s, p) => s + p.r.oreb * (0.6 + p.t.crash / 125), 0) / O.length;
  const box = D.reduce((s, p) => s + p.r.dreb, 0) / D.length;
  let chance = (blocked ? SIM.OREB_AFTER_BLOCK : SIM.OREB_BASE) * (crash / 52) ** 1.1 * (60 / box) ** 1.1;
  if (isThree(l.zone)) chance += 0.02;
  const offensive = rng.chance(clamp(chance, 0.08, 0.55));
  if (rng.chance(SIM.TEAM_REBOUND)) {
    // Out of bounds off a body: a team rebound, nobody gets credit.
    game.deadBall = true;
    if (offensive) {
      ctx.shotClock = 14;
      ctx.actions = 1;
      return continuePossession(ctx);
    }
    return endPossession(ctx, 'dead');
  }
  if (offensive) {
    const r = weightedPick(rng, O, (p) => (p.r.oreb / 50) ** 2.5 * (0.5 + p.t.crash / 100));
    r.line.oreb++;
    ctx.shotClock = 14;
    if (rng.chance(SIM.PUTBACK_CHANCE * (r.pos === 'C' || r.pos === 'PF' ? 1.2 : 0.7))) {
      if (!elapse(ctx, 0.8 + rng.next())) return;
      return shoot(ctx, look(r, 'rim', quality(rng, rng.chance(0.4) ? 'open' : 'tight'), { movement: SIM.MOVEMENT.putback }));
    }
    ctx.actions = 1;
    ctx.carry = 0.25;
    return continuePossession(ctx);
  }
  const r = weightedPick(rng, D, (p) => (p.r.dreb / 55) ** 2);
  r.line.dreb++;
  return endPossession(ctx, 'defensiveRebound');
}

function freeThrows(ctx, shooter, n) {
  const { rng, game, off } = ctx;
  const mult = game.homeIndex === game.poss ? SIM.HOME_SPREAD : 1;
  const p = freeThrowProbability(shooter, mult);
  let lastMade = false;
  for (let i = 0; i < n; i++) {
    shooter.line.fta++;
    lastMade = rng.chance(p);
    if (lastMade) {
      shooter.line.ftm++;
      score(ctx, off, shooter, 1);
    }
  }
  game.deadBall = true;
  if (lastMade) return endPossession(ctx, 'madeFreeThrow');
  // Missed last free throw: the defense has the lane spots.
  if (rng.chance(0.12)) {
    const r = weightedPick(rng, lineup(off), (p) => p.r.oreb ** 2);
    r.line.oreb++;
    ctx.shotClock = 14;
    ctx.actions = 1;
    return continuePossession(ctx);
  }
  const r = weightedPick(rng, lineup(ctx.def), (p) => p.r.dreb ** 2);
  r.line.dreb++;
  return endPossession(ctx, 'defensiveRebound');
}

function turnover(ctx, player, { kind = null, defender = null } = {}) {
  const { rng, game } = ctx;
  player.line.to++;
  if (kind !== 'shotClock' && rng.chance(SIM.STEAL_SHARE)) {
    const stealer = defender && rng.chance(0.55) ? defender : weightedPick(rng, lineup(ctx.def), (p) => p.r.steal ** 2 * (0.6 + p.t.gamble / 100));
    stealer.line.stl++;
    game.log?.('steal', { by: stealer, from: player });
    return endPossession(ctx, 'steal');
  }
  if (kind !== 'shotClock' && rng.chance(SIM.OFFENSIVE_FOUL_SHARE / (1 - SIM.STEAL_SHARE))) {
    player.line.pf++;
    game.log?.('offensiveFoul', { player });
  } else {
    game.log?.('turnover', { player, kind });
  }
  game.deadBall = true;
  return endPossession(ctx, 'dead');
}

function nonShootingFoul(ctx, player, fouler) {
  const { game, def } = ctx;
  chargeFoul(ctx, fouler);
  game.deadBall = true;
  if (inPenalty(def)) return freeThrows(ctx, player, 2);
  // Side out: same possession, shot clock to at least 14.
  ctx.shotClock = Math.max(ctx.shotClock, 14);
  return continuePossession(ctx);
}

/** Trailing late: foul right away to stop the clock (worst free-throw shooter if they can find him). */
function intentionalFoul(ctx) {
  const { rng, def } = ctx;
  if (!elapse(ctx, 1 + rng.next() * 2.5)) return;
  const O = lineup(ctx.off);
  const target = rng.chance(0.35) ? O.reduce((a, b) => (b.r.freeThrow < a.r.freeThrow ? b : a)) : weightedPick(rng, O, (p) => p.r.handle);
  const fouler = weightedPick(rng, lineup(def), (p) => 6 - p.line.pf);
  chargeFoul(ctx, fouler);
  ctx.game.deadBall = true;
  if (inPenalty(def)) return freeThrows(ctx, target, 2);
  return intentionalFoul(ctx);
}

// ─── Bookkeeping ───────────────────────────────────────────────────────────

function score(ctx, team, player, points) {
  player.line.pts += points;
  team.score += points;
  ctx.game.periodScores[team.index][ctx.game.period - 1] = (ctx.game.periodScores[team.index][ctx.game.period - 1] ?? 0) + points;
  for (const p of lineup(team)) p.line.pm += points;
  for (const p of lineup(ctx.game.teams[1 - team.index])) p.line.pm -= points;
  const run = ctx.game.run;
  if (run.team === team.index) run.points += points;
  else ctx.game.run = { team: team.index, points };
}

function chargeFoul(ctx, fouler) {
  fouler.line.pf++;
  const team = fouler.team;
  team.fouls++;
  if (ctx.game.clock <= 120) team.lateFouls++;
}

const inPenalty = (team) => team.fouls >= 5 || team.lateFouls >= 2;

function pickFouler(ctx, D) {
  return weightedPick(ctx.rng, D, (p) => (p.pos === 'C' || p.pos === 'PF' ? 1.4 : 1) * (1.3 - (p.r.iq + Math.max(p.r.perimD, p.r.interiorD)) / 250) * (p.line.pf >= 5 ? 0.2 : 1));
}

function foulBias(ctx) {
  // Road teams get whistled a little more (home-court effect).
  return ctx.game.homeIndex === ctx.game.poss ? SIM.HOME_FOUL_BIAS : 1;
}

/** Leaders coast, trailers push (see SIM.LEAD_EFFECT_PER_POINT). */
function gameScript(game, off, def) {
  const lead = off.score - def.score;
  const k = clamp(lead * SIM.LEAD_EFFECT_PER_POINT, -SIM.LEAD_EFFECT_MAX, SIM.LEAD_EFFECT_MAX);
  return 1 + k;
}

function coachEdge(ctx) {
  return (ctx.off.strategy.coaching - ctx.def.strategy.coaching) / 400;
}

function endPossession(ctx, how) {
  ctx.game.start = how === 'madeFreeThrow' ? 'made' : how;
  ctx.game.poss = 1 - ctx.game.poss;
}

/** Run the clocks. Returns false if the period ended. */
function elapse(ctx, seconds) {
  const { game } = ctx;
  const s = Math.min(seconds, game.clock);
  game.clock -= s;
  ctx.shotClock -= s;
  for (const team of game.teams) tickEnergy(team, s);
  if (game.clock <= 0) {
    game.periodOver = true;
    return false;
  }
  return true;
}

function matchup(ctx, p) {
  const O = lineup(ctx.off);
  const D = lineup(ctx.def);
  const i = O.indexOf(p);
  return D[i] ?? D[0];
}

function matchupOwner(ctx, d) {
  const O = lineup(ctx.off);
  const D = lineup(ctx.def);
  return O[D.indexOf(d)] ?? null;
}

function holder(ctx) {
  return ctx.handler ?? lineup(ctx.off)[0];
}

const avgTend = (team, key) => lineup(team).reduce((s, p) => s + p.t[key], 0) / 5;

// ─── Game situation ────────────────────────────────────────────────────────

function lateGame(game, off, def) {
  const margin = off.score - def.score; // from the offense's view
  const fourth = game.period >= 4;
  return {
    defenseFouls: fourth && game.clock < 35 && margin >= 3 && margin <= 9,
    needThree: fourth && game.clock < 25 && margin <= -3 && margin >= -5,
    milk: fourth && game.clock < 90 && margin > 0,
  };
}

/** Seconds to burn before attacking: last shot of a quarter, or milking a late lead. */
function holdDecision(game, off, ctx) {
  const late = lateGame(game, off, game.teams[1 - off.index]);
  if (game.clock < ctx.shotClock && game.clock > 6) return game.clock - 5;
  if (late.milk && ctx.shotClock > 8) return ctx.shotClock - 7;
  return 0;
}
