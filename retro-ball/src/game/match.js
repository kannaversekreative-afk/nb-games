import { COURT, HOOP, RULES } from '../config/constants.js';
import { SLIDERS } from '../config/sliders.js';
import { DIFFICULTY, DEFAULT_DIFFICULTY } from '../config/difficulty.js';
import { findTeam } from '../config/teams.js';
import { createEventBus } from '../core/events.js';
import { createRng } from '../core/rng.js';
import { allPlayers, createTeam } from '../entities/team.js';
import { rotationFor } from '../league/default-league.js';
import { createBall, stepFreeBall } from '../physics/ball.js';
import { canSecureBall, classifyShotContact, deflectOffHand, handGap, separatePlayers } from '../physics/contact.js';
import { createHoop, isThreePointSpot } from '../physics/hoop.js';
import { badge } from '../players/badges.js';
import { SHOT_TYPE } from '../physics/shot.js';
import { think } from '../ai/brain.js';
import { freeThrowSpots } from '../ai/spots.js';
import { checkHeldBallBlocks, onLanded, startShot, updateAction, updateHeldBall } from './actions.js';
import { attachHeat, heatTier, updateHeat } from './heat.js';
import { clockStopsAfterMakes, inLastTwoMinutes, periodLength } from './clock.js';
import { coachSubstitutions, restAll, tickEnergy, wantsTimeout } from './coach.js';
import { applyHumanControl, autoSelectControlled } from './control.js';
import { checkAirborneContact, checkDriveContact, recordFoul } from './fouls.js';
import { baselineSpot, chooseInbounder, frontcourtSpot, inFrontcourt, isOutOfBounds, primaryHandler, receiveSpot, spotNear } from './inbound.js';

/**
 * Match — owns a live game's state and enforces the rules.
 *
 * States:
 *   jumpball    opening tip
 *   live        ball in play
 *   dead        whistle; the ball is out of play briefly
 *   inbound     a throw-in is being set up and taken
 *   freethrow   free-throw sequence
 *   timeout     a team called time
 *   periodBreak between quarters
 *   final       game over
 *
 * Clocks follow NBA rules: the game clock stops on whistles and restarts
 * when the throw-in is touched, keeps running after made baskets except in
 * the last two minutes of the 4th and overtime, and the shot clock starts on
 * the inbound touch.
 */
export class Match {
  constructor({
    home = 'nightcats',
    away = 'breakers',
    rosters = null,
    teamSize = 5,
    quarterSeconds = 150,
    difficulty = DEFAULT_DIFFICULTY,
    mode = 'exhibition',
    humanTeam = 0,
    lockedPlayerId = null,
    autoSubs = true,
    touch = false,
    seed = Date.now(),
  } = {}) {
    this.mode = mode;
    /** Played on a touch screen: wider green window, taps never pump fake (SLIDERS.touch). */
    this.touch = touch;
    this.settings = { home, away, teamSize, quarterSeconds, difficulty };
    this.difficulty = DIFFICULTY[difficulty] ?? DIFFICULTY[DEFAULT_DIFFICULTY];
    this.events = createEventBus();
    this.rng = createRng(seed);
    attachHeat(this);
    this.hoops = [createHoop(-1), createHoop(1)];

    const practice = mode === 'practice';
    const [left, right] = this.hoops;
    const homeRotation = rosters?.home ?? rotationFor(home);
    const awayRotation = rosters?.away ?? rotationFor(away);
    this.teams = [
      createTeam(findTeam(home), homeRotation, 0, practice ? 1 : teamSize, right, left),
      createTeam(findTeam(away), awayRotation, 1, practice ? 0 : teamSize, left, right),
    ];
    this.players = [...this.teams[0].players, ...this.teams[1].players];

    this.humanTeam = mode === 'spectate' ? -1 : humanTeam;
    this.lockedPlayerId = lockedPlayerId;
    this.autoSubs = autoSubs;
    this.controlled = null;
    this.subQueue = [];

    this.ball = createBall();
    this.time = 0;
    this.period = 1;
    this.clock = practice ? Infinity : quarterSeconds;
    this.clockRunning = false;
    this.clockWaitsForTouch = false;
    this.shotClock = RULES.SHOT_CLOCK;
    this.shotClockOn = false;
    this.offense = 0;
    /** Changes of possession, for projecting a short game's stats to 48 minutes. */
    this.possessions = 0;
    this.state = 'dead';
    this.stateTimer = 0;
    this.afterDead = null;
    this.periodEndPending = false;
    this.ft = null;
    this.inboundPlay = null;
    this.jumpBall = null;
    this.possessionArrow = 1;
    this.frontcourt = false;
    this.backcourtTimer = 0;
    this.lastPass = null;
    this.ballEvents = [];
    this.message = null;
    this.run = { team: -1, points: 0, timeoutCalled: false };
    this.lateTimeoutUsed = [false, false];
    this.protectedPlayers = new Set();

    if (practice) this.startPractice();
    else this.placeForTipoff();
    autoSelectControlled(this);
  }

  // ─── Setup ───────────────────────────────────────────────────────────────

  startPractice() {
    const p = this.teams[0].players[0];
    p.place(this.teams[0].attacking.rim.x - this.teams[0].attacking.end * 20, COURT.MID_Y + 4);
    this.state = 'live';
    this.shotClockOn = false;
    this.gainPossession(p, { silent: true });
  }

  /** Opening tip: the two best leapers jump at centre court. */
  placeForTipoff() {
    const jumpers = this.teams.map((t) => t.players.reduce((a, b) => (b.standingReach + b.leap > a.standingReach + a.leap ? b : a)));
    for (const team of this.teams) {
      const end = team.attacking.end;
      const others = team.players.filter((p) => !jumpers.includes(p));
      const spots = [
        { x: COURT.MID_X - end * 9, y: COURT.MID_Y - 7 },
        { x: COURT.MID_X - end * 9, y: COURT.MID_Y + 7 },
        { x: COURT.MID_X + end * 7, y: COURT.MID_Y - 10 },
        { x: COURT.MID_X + end * 7, y: COURT.MID_Y + 10 },
      ];
      others.forEach((p, i) => p.place(spots[i % 4].x, spots[i % 4].y));
      team.players.forEach((p) => (p.facing = end));
    }
    jumpers.forEach((j, i) => {
      j.place(COURT.MID_X - this.teams[i].attacking.end * 1.3, COURT.MID_Y);
      j.facing = this.teams[i].attacking.end;
    });
    this.jumpBall = { jumpers, tossed: false };
    Object.assign(this.ball, { x: COURT.MID_X, y: COURT.MID_Y, z: 5, vx: 0, vy: 0, vz: 0, state: 'dead', holder: null });
    this.state = 'dead';
    this.stateTimer = 1.4;
    this.flash('TIP OFF', 1.4);
    this.afterDead = () => this.tossJumpBall();
  }

  tossJumpBall() {
    Object.assign(this.ball, { x: COURT.MID_X, y: COURT.MID_Y, z: 6.2, vx: 0, vy: 0, vz: 21.5, state: 'loose', holder: null, shot: null, pass: null });
    this.jumpBall.tossed = true;
    this.jumpBall.tossedAt = this.time;
    this.state = 'jumpball';
    this.events.emit('toss', {});
  }

  /** A jumper's hand meets the descending ball: tap it to a teammate. */
  checkTip() {
    const { ball } = this;
    const jb = this.jumpBall;
    for (const j of jb.jumpers) {
      if (!j.isAirborne || handGap(j, ball) > 0) continue;
      if (ball.vz > 0) {
        // Touching the toss on its way up is a violation.
        this.flash('JUMP BALL VIOLATION');
        this.events.emit('whistle', {});
        this.jumpBall = null;
        this.possessionArrow = j.team.index;
        this.setDead('violation', 1 - j.team.index, { spot: spotNear({ x: COURT.MID_X, y: COURT.WIDTH }) });
        return;
      }
      const target = mostOpenTeammate(this, j);
      const dir = target ? { x: target.x - ball.x, y: target.y - ball.y } : { x: -j.team.attacking.end, y: 0 };
      const len = Math.hypot(dir.x, dir.y) || 1;
      ball.vx = (dir.x / len) * 13;
      ball.vy = (dir.y / len) * 13;
      ball.vz = -2;
      ball.lastTouch = j;
      this.jumpBall = null;
      this.state = 'live';
      this.clockRunning = true;
      this.possessionArrow = 1 - j.team.index; // loser of the tip starts the 2nd and 3rd quarters
      this.events.emit('tip', { player: j });
      return;
    }
    // Nobody got it: toss it again.
    if (ball.z < 5 && ball.vz < 0) this.tossJumpBall();
  }

  /** Shot-spread multiplier from difficulty: who's shooting decides which knob applies. */
  spreadMultiplierFor(p) {
    if (this.mode === 'practice') return this.difficulty.humanSpread;
    const heat = heatTier(p).spread;
    if (this.humanTeam < 0) return heat;
    return heat * (p.team.index === this.humanTeam ? this.difficulty.humanSpread : this.difficulty.cpuSpread);
  }

  // ─── Main update ─────────────────────────────────────────────────────────

  update(dt, input) {
    this.time += dt;
    if (this.state === 'live') updateHeat(this, dt);
    if (this.message) {
      this.message.t -= dt;
      if (this.message.t <= 0) this.message = null;
    }

    switch (this.state) {
      case 'live':
        this.tickClocks(dt);
        if (this.state !== 'live') break;
        this.stepWorld(dt, input, true);
        this.checkViolations(dt);
        break;
      case 'jumpball':
        this.stepWorld(dt, input, true);
        if (this.state === 'jumpball') this.checkTip();
        break;
      case 'dead':
        this.tickClocks(dt);
        if (this.state !== 'dead') break;
        this.stepWorld(dt, input, true);
        this.stateTimer -= dt;
        if (this.stateTimer <= 0) {
          const next = this.afterDead;
          this.afterDead = null;
          next?.();
        }
        break;
      case 'inbound':
        this.tickClocks(dt);
        if (this.state !== 'inbound') break;
        this.stepWorld(dt, input, true);
        this.stepInbound(dt);
        break;
      case 'freethrow':
        this.stepFreeThrow(dt, input);
        break;
      case 'timeout':
      case 'periodBreak':
        this.stepWorld(dt, input, true);
        this.stateTimer -= dt;
        if (this.stateTimer <= 0) {
          const next = this.afterDead;
          this.afterDead = null;
          next?.();
        }
        break;
      default:
        this.stepWorld(dt, input, false);
        break;
    }
  }

  tickClocks(dt) {
    if (this.mode === 'practice') return;
    if (this.clockRunning && !this.clockWaitsForTouch && this.clock > 0) {
      this.clock = Math.max(0, this.clock - dt);
      tickEnergy(this, dt);
      if (this.clock === 0) {
        this.events.emit('buzzer', {});
        this.clockRunning = false;
        if (this.ballInShotFlight()) this.periodEndPending = true;
        else this.endPeriod();
        return;
      }
    }
    if (this.shotClockOn && this.state === 'live' && this.shotClock > 0) this.shotClock = Math.max(0, this.shotClock - dt);
  }

  ballInShotFlight() {
    return Boolean(this.ball.shot && !this.ball.shot.resolved && this.ball.state !== 'held');
  }

  /** The team in control of the ball right now (holding it or passing it), or -1. */
  possessingTeam() {
    const { ball } = this;
    if (ball.state === 'held' && ball.holder) return ball.holder.team.index;
    if (ball.pass) return ball.pass.team.index;
    return -1;
  }

  checkViolations(dt) {
    if (this.state !== 'live' || this.mode === 'practice') return;
    if (this.periodEndPending && !this.ballInShotFlight()) {
      this.endPeriod();
      return;
    }
    const { ball } = this;
    const holder = ball.state === 'held' ? ball.holder : null;

    if (this.shotClockOn && this.shotClock <= 0 && !this.ballInShotFlight()) {
      this.turnover(this.teams[this.offense], holder, 'SHOT CLOCK VIOLATION', spotNear(ball));
      return;
    }
    // Stepping on or over the line with the ball.
    if (holder && !holder.isAirborne && isOutOfBounds(holder, 0.15)) {
      this.turnover(holder.team, holder, 'OUT OF BOUNDS', spotNear(holder));
      return;
    }
    // Backcourt: 8 seconds to get it over half court, and no going back once you have.
    const owner = this.possessingTeam();
    if (owner === this.offense && this.teams.length && this.settings.teamSize > 1) {
      const hoop = this.teams[owner].attacking;
      if (!this.frontcourt) {
        if (holder && inFrontcourt(holder, hoop) && inFrontcourt(ball, hoop)) this.frontcourt = true;
        else {
          this.backcourtTimer += dt;
          if (this.backcourtTimer > RULES.BACKCOURT_SECONDS) {
            this.turnover(this.teams[owner], holder, '8-SECOND VIOLATION', spotNear(holder ?? ball));
            return;
          }
        }
      } else if (holder && !holder.isAirborne && !inFrontcourt({ x: holder.x + hoop.end * 0.3, y: holder.y }, hoop)) {
        this.turnover(holder.team, holder, 'BACKCOURT VIOLATION', spotNear(holder));
        return;
      }
    }
    const contact = checkDriveContact(this);
    if (contact) this.onDriveContact(contact);
    checkAirborneContact(this);
  }

  /** Advance players and ball. `aiOn` false freezes decision making (game over). */
  stepWorld(dt, input, aiOn) {
    const { ball } = this;
    const inbounder = this.state === 'inbound' ? this.inboundPlay?.inbounder : null;
    for (const p of this.players) p.withBall = ball.holder === p;
    for (const p of this.players) {
      const human = p === this.controlled && this.humanTeam >= 0 && this.state !== 'final' && p !== inbounder;
      if (human) applyHumanControl(this, p, input, dt);
      else if (aiOn) think(this, p, dt);
      else p.steer(0, 0, false, dt);
    }
    for (const p of this.players) {
      updateAction(this, p, dt);
      if (p.integrate(dt)) onLanded(this, p);
      if (p.planted) {
        p.planted = false;
        if (Math.hypot(p.vx, p.vy) > 5) this.events.emit('squeak', { player: p });
      }
    }
    separatePlayers(this.players);

    if (ball.state === 'held') {
      checkHeldBallBlocks(this);
      updateHeldBall(this, dt);
    }
    if (ball.state !== 'held') this.stepFreeBall(dt);
  }

  stepFreeBall(dt) {
    const { ball } = this;
    this.ballEvents.length = 0;
    stepFreeBall(ball, dt, this.hoops, this.ballEvents);
    if (this.state === 'jumpball') return;

    const shot = ball.shot;
    if (shot && !shot.resolved && !shot.apexReached && ball.vz <= 0) shot.apexReached = true;

    for (const e of this.ballEvents) {
      if (e.type === 'rim' || e.type === 'board') {
        if (shot && !shot.resolved) {
          if (e.type === 'rim') shot.touchedRim = true;
          else shot.touchedBoard = true;
          this.shotClockOn = false;
          if (this.state === 'freethrow' && this.ft?.phase === 'inAir' && this.ft.remaining === 1) this.liveAfterLastFreeThrow();
        }
        this.events.emit(e.type, { speed: e.speed, hoop: e.hoop });
      } else if (e.type === 'score') {
        this.handleScore(e.hoop);
      } else if (e.type === 'floor') {
        this.events.emit('bounce', { speed: e.speed });
        if (shot && !shot.resolved && !shot.scored) this.resolveMiss();
      }
    }

    if (ball.state === 'dead' || this.state === 'freethrow' || this.state === 'dead' || this.state === 'inbound') return;
    this.checkOutOfBounds();
    if (ball.state === 'dead') return;
    if (ball.shot && !ball.shot.resolved && !ball.shot.touchedRim && !ball.shot.blocked) this.checkShotContacts();
    this.checkCatches();
  }

  // ─── Contact: blocks, goaltending, catches ───────────────────────────────

  checkShotContacts() {
    const { ball } = this;
    const shot = ball.shot;
    if (this.time - shot.releasedAt < 0.04 || shot.type === SHOT_TYPE.FREE_THROW) return;
    for (const d of this.teams[1 - shot.team.index].players) {
      const kind = classifyShotContact(d, ball);
      if (!kind) continue;
      // CPU players know the rule and pull their hand back from a ball on its
      // way down (NBA: a few goaltends a week, not a few a game). You don't
      // get that help — like in 2K, a late swat is your call.
      if (kind === 'goaltend' && !d.humanControlled && this.rng.chance(SLIDERS.blocks.CPU_AVOIDS_GOALTEND)) continue;
      if (kind === 'goaltend') {
        this.events.emit('goaltend', { player: d });
        this.flash('GOALTENDING!');
        deflectOffHand(d, ball, this.rng, 0.4);
        this.awardMadeShot(shot, { goaltend: true });
      } else {
        shot.blocked = true;
        deflectOffHand(d, ball, this.rng, d.ratings.block / 100);
        ball.state = 'loose';
        ball.lastTouch = d;
        d.stats.blk++;
        this.shotClockOn = true;
        this.events.emit('block', { player: d, shooter: shot.shooter });
        this.flash(`BLOCKED BY ${d.name.toUpperCase()}!`);
      }
      return;
    }
  }

  isCatchable() {
    const { ball } = this;
    if (ball.state === 'dead' || ball.state === 'held') return false;
    const shot = ball.shot;
    if (shot && !shot.resolved) {
      if (shot.scored) return false;
      if (shot.blocked || shot.touchedRim) return true;
      // An air ball becomes live once it drops below the rim.
      return ball.vz < 0 && ball.z < HOOP.RIM_HEIGHT - 1;
    }
    return true;
  }

  checkCatches() {
    if (!this.isCatchable()) return;
    const { ball } = this;
    if (ball.pass && this.checkDeflection()) return;
    let best = null;
    let bestGap = Infinity;
    for (const p of this.players) {
      if (p.action?.type === 'steal' && !p.action.resolved) continue;
      if (ball.pass && ball.pass.from === p && this.time - ball.pass.thrownAt < 0.25) continue;
      const bonus = ball.pass?.to === p ? 0.7 : 0;
      const expecting = !ball.pass || ball.pass.to === p;
      if (!expecting && this.time - ball.pass.thrownAt < PASS_REACTION_TIME) {
        // Too quick to react to — only a pass thrown right into the body is caught.
        if (Math.hypot(ball.x - p.x, ball.y - p.y) > 0.9) continue;
      }
      if (!canSecureBall(p, ball, bonus, { expecting })) continue;
      const gap = handGap(p, ball) - bonus;
      if (gap < bestGap) {
        bestGap = gap;
        best = p;
      }
    }
    if (best) this.gainPossession(best);
  }

  /**
   * A defender who gets a hand on a pass he couldn't catch tips it loose.
   * If his team recovers it, he gets the steal (NBA scoring rule).
   */
  checkDeflection() {
    const { ball } = this;
    if (this.time - ball.pass.thrownAt < PASS_REACTION_TIME) return false;
    for (const d of this.teams[1 - ball.pass.team.index].players) {
      if (handGap(d, ball) > -0.05 || canSecureBall(d, ball)) continue;
      // Fingertips don't always change its path.
      if (!this.rng.chance(0.4 + d.ratings.steal / 400 + badge(d, 'interceptor'))) continue;
      const dir = { x: ball.x - d.x, y: ball.y - d.y };
      const len = Math.hypot(dir.x, dir.y) || 1;
      ball.vx = ball.vx * 0.35 + (dir.x / len) * 5 + this.rng.range(-3, 3);
      ball.vy = ball.vy * 0.35 + (dir.y / len) * 5 + this.rng.range(-3, 3);
      ball.vz = Math.min(ball.vz, 2);
      ball.state = 'loose';
      ball.deflectedBy = { player: d, from: ball.pass.from };
      ball.pass = null;
      ball.lastTouch = d;
      this.events.emit('deflection', { player: d });
      return true;
    }
    return false;
  }

  checkOutOfBounds() {
    const { ball } = this;
    if (!isOutOfBounds(ball) || ball.z > 3) return;
    if (this.mode === 'practice') {
      Object.assign(ball, { x: Math.min(Math.max(ball.x, 1), COURT.LENGTH - 1), y: Math.min(Math.max(ball.y, 1), COURT.WIDTH - 1), vx: 0, vy: 0 });
      return;
    }
    const last = ball.lastTouch;
    const next = last ? 1 - last.team.index : 1 - this.offense;
    if (ball.shot && !ball.shot.resolved) this.resolveMiss({ quiet: true });
    this.events.emit('whistle', {});
    this.flash('OUT OF BOUNDS');
    if (last && last.team.index === this.offense && next !== this.offense) last.stats.to++;
    const shotClock = next === this.offense ? Math.max(this.shotClock, RULES.OFFENSIVE_REBOUND_SHOT_CLOCK) : RULES.SHOT_CLOCK;
    this.setDead('oob', next, { spot: spotNear(ball), shotClock, keepFrontcourt: next === this.offense });
  }

  // ─── Possession ──────────────────────────────────────────────────────────

  gainPossession(p, { silent = false } = {}) {
    const { ball } = this;
    const shot = ball.shot && !ball.shot.resolved ? ball.shot : null;
    const pass = ball.pass;
    const deflectedByDefense = ball.lastTouch && ball.lastTouch.team !== p.team;

    if (shot) {
      this.resolveMiss({ quiet: true });
      if (!silent) {
        if (p.team === shot.team) p.stats.oreb++;
        else p.stats.dreb++;
        this.events.emit('rebound', { player: p, offensive: p.team === shot.team });
      }
    }

    const changed = p.team.index !== this.offense;
    if (!silent && changed && pass && pass.team !== p.team) {
      p.stats.stl++;
      pass.from.stats.to++;
      this.events.emit('steal', { player: p, from: pass.from });
      this.flash(`PICKED OFF BY ${p.name.toUpperCase()}!`);
    }
    if (pass && pass.team === p.team && pass.to) this.lastPass = { from: pass.from, to: p, time: this.time };
    const tipped = ball.deflectedBy;
    ball.deflectedBy = null;
    if (!silent && tipped && changed && tipped.player.team === p.team) {
      tipped.player.stats.stl++;
      tipped.from.stats.to++;
      this.events.emit('steal', { player: tipped.player, from: tipped.from });
      this.flash(`DEFLECTED BY ${tipped.player.name.toUpperCase()}!`);
    }

    // Over and back: a team with frontcourt status can't bring it back.
    if (!changed && this.frontcourt && !deflectedByDefense && !shot && !silent && this.settings.teamSize > 1 && !inFrontcourt(p, p.team.attacking)) {
      ball.state = 'held';
      ball.holder = p;
      this.turnover(p.team, p, 'BACKCOURT VIOLATION', spotNear(p));
      return;
    }

    ball.state = 'held';
    ball.holder = p;
    ball.lastTouch = p;
    ball.pass = null;
    ball.shot = null;
    ball.dribblePhase = 0;
    p.brain.catchTime = this.time;

    if (this.clockWaitsForTouch) {
      this.clockWaitsForTouch = false;
      this.clockRunning = true;
    }
    if (changed) {
      this.possessions++;
      this.offense = p.team.index;
      this.shotClock = RULES.SHOT_CLOCK;
      this.lastPass = null;
      this.frontcourt = false;
      this.backcourtTimer = 0;
    } else if (shot && (shot.touchedRim || shot.blocked)) {
      this.shotClock = RULES.OFFENSIVE_REBOUND_SHOT_CLOCK;
    }
    if (shot && (shot.touchedRim || shot.blocked)) {
      // After a shot there is no backcourt status: a long rebound has to be brought up again.
      this.frontcourt = !changed && inFrontcourt(p, p.team.attacking);
      this.backcourtTimer = 0;
    }
    this.shotClockOn = this.mode !== 'practice';
    if (this.state === 'live' || this.state === 'inbound') this.state = 'live';
    if (p.action?.type === 'block' || p.action?.type === 'steal') p.action = null;
    autoSelectControlled(this);
  }

  /** Steal on the dribble — ball is knocked loose, possession decided by who secures it. */
  onStealPoke(defender, handler) {
    defender.stats.stl++;
    handler.stats.to++;
    this.events.emit('steal', { player: defender, from: handler });
    this.flash(`STRIPPED BY ${defender.name.toUpperCase()}!`);
  }

  onStrip(defender, holder) {
    defender.stats.blk++;
    this.events.emit('block', { player: defender, shooter: holder });
    this.flash(`DENIED BY ${defender.name.toUpperCase()}!`);
  }

  /** Hand got the ball, but the body got the shooter: shooting foul. */
  onShootingFoulStrip(defender, shooter) {
    recordFoul(this, defender);
    this.events.emit('whistle', {});
    this.flash(`SHOOTING FOUL ON ${defender.name.toUpperCase()}`);
    // Fouled going up for a three: three shots.
    const three = shooter.action?.takeoff && isThreePointSpot(shooter.action.takeoff, shooter.team.attacking);
    this.setDead('foul', shooter.team.index, { then: () => this.setupFreeThrows(shooter, three ? 3 : 2), protect: shooter });
  }

  /** Non-shooting defensive foul: side out, or two shots in the penalty. */
  onReachInFoul(defender, handler, { intentional = false } = {}) {
    const { penalty } = recordFoul(this, defender);
    this.events.emit('whistle', {});
    this.flash(intentional ? `${defender.lastName.toUpperCase()} FOULS TO STOP THE CLOCK` : `FOUL ON ${defender.name.toUpperCase()}`);
    if (penalty) {
      this.setDead('foul', handler.team.index, { then: () => this.setupFreeThrows(handler, 2), protect: handler });
    } else {
      const keep = Math.max(this.shotClock, RULES.OFFENSIVE_REBOUND_SHOT_CLOCK);
      this.setDead('foul', handler.team.index, { shotClock: keep, spot: spotNear(handler), keepFrontcourt: true });
    }
  }

  onDriveContact({ kind, defender, handler, shooting }) {
    if (kind === 'charge') {
      recordFoul(this, handler, { offensive: true });
      handler.stats.to++;
      this.events.emit('whistle', {});
      this.events.emit('charge', { player: defender, on: handler });
      this.flash(`CHARGE! ${defender.lastName.toUpperCase()} TAKES IT`);
      this.setDead('turnover', defender.team.index, { spot: spotNear(handler) });
    } else if (shooting) {
      recordFoul(this, defender);
      this.events.emit('whistle', {});
      this.flash(`BLOCKING FOUL ON ${defender.lastName.toUpperCase()}`);
      this.setDead('foul', handler.team.index, { then: () => this.setupFreeThrows(handler, 2), protect: handler });
    } else {
      this.onReachInFoul(defender, handler);
    }
  }

  /** Late-game foul to stop the clock (called by the trailing CPU team). */
  intentionalFoul(defender, handler) {
    if (this.state !== 'live' || this.ball.holder !== handler) return;
    this.onReachInFoul(defender, handler, { intentional: true });
  }

  onTravel(p) {
    this.turnover(p.team, p, 'TRAVELLING', spotNear(p));
  }

  turnover(team, player, label, spot = null) {
    if (player) player.stats.to++;
    this.events.emit('whistle', {});
    this.events.emit('turnover', { team, player, label });
    this.flash(label);
    this.setDead('turnover', 1 - team.index, { spot: spot ?? spotNear(this.ball) });
  }

  onShotReleased(shot) {
    const s = shot.shooter.stats;
    if (shot.type === SHOT_TYPE.FREE_THROW) s.fta++;
    else {
      s.fga++;
      if (shot.points === 3) s.tpa++;
    }
    this.shotClockOn = false;
    if (this.ft) this.ft.phase = 'inAir';
  }

  // ─── Scoring ─────────────────────────────────────────────────────────────

  handleScore(hoop) {
    const { ball } = this;
    const shot = ball.shot;
    if (this.mode === 'practice') {
      if (shot && !shot.scored) {
        shot.scored = true;
        shot.resolved = true;
        this.addPoints(shot.team, shot.points);
        shot.shooter.stats.pts += shot.points;
        shot.shooter.stats.fgm++;
        if (shot.points === 3) shot.shooter.stats.tpm++;
        this.events.emit('score', { team: shot.team, points: shot.points, player: shot.shooter, shot, swish: !shot.touchedRim && !shot.touchedBoard });
        ball.shot = null;
      }
      return;
    }
    if (shot && !shot.resolved && shot.hoop === hoop && !shot.scored) {
      this.awardMadeShot(shot);
      return;
    }
    // Tip-ins, put-backs, a loose ball rolling in: two for whoever attacks this hoop.
    const team = this.teams.find((t) => t.attacking === hoop);
    if (this.state !== 'live' || !team) return;
    this.addPoints(team, 2);
    // Credit the tipper; if a defender put it in, credit the nearest attacker (NBA rule).
    const tipper = ball.lastTouch?.team === team ? ball.lastTouch : null;
    const scorer = tipper ?? nearestTo(team.players, hoop.rim);
    if (scorer) {
      scorer.stats.pts += 2;
      scorer.stats.fgm++;
      scorer.stats.fga++;
    }
    this.events.emit('score', { team, points: 2, player: scorer });
    this.flash(tipper ? `TIP IN ${tipper.name.toUpperCase()}` : 'IT DROPS!');
    this.madeBasket(team);
  }

  awardMadeShot(shot, { goaltend = false } = {}) {
    shot.scored = true;
    shot.resolved = true;
    const p = shot.shooter;
    const team = shot.team;
    this.addPoints(team, shot.points);
    p.stats.pts += shot.points;

    if (shot.type === SHOT_TYPE.FREE_THROW) {
      p.stats.ftm++;
      this.events.emit('score', { team, points: 1, player: p, freeThrow: true });
      if (this.ft) this.afterFreeThrow(true);
      else this.madeBasket(team, { freeThrow: true }); // last FT rattled in after going live
      return;
    }

    p.stats.fgm++;
    if (shot.points === 3) p.stats.tpm++;
    const assisted = this.lastPass && this.lastPass.to === p && this.time - this.lastPass.time <= RULES.ASSIST_WINDOW;
    if (assisted) this.lastPass.from.stats.ast++;
    const buzzer = shot.beforeBuzzer && this.clock === 0;
    const swish = !shot.touchedRim && !shot.touchedBoard;
    this.events.emit('score', { team, points: shot.points, player: p, shot, swish, buzzer, goaltend, assisted });

    if (buzzer) this.flash('BUZZER BEATER!');
    else if (!goaltend) this.flash(scoreCall(p, shot, swish));

    if (shot.foul) {
      this.flash('AND ONE!');
      recordFoul(this, shot.foul.by);
      this.setDead('andOne', team.index, { then: () => this.setupFreeThrows(p, 1), protect: p });
    } else {
      this.madeBasket(team);
    }
  }

  /**
   * After a make the other team takes it out under the basket it defends.
   * The clock keeps running after a field goal, but not after a free throw.
   */
  madeBasket(scoringTeam, { freeThrow = false } = {}) {
    const next = this.teams[1 - scoringTeam.index];
    const side = this.ball.y >= COURT.MID_Y ? 1 : -1;
    this.setDead(freeThrow ? 'freeThrowMade' : 'score', next.index, { delay: RULES.MADE_BASKET_PAUSE, spot: baselineSpot(next, side) });
  }

  resolveMiss({ quiet = false } = {}) {
    const shot = this.ball.shot;
    if (!shot || shot.resolved) return;
    shot.resolved = true;
    if (shot.type === SHOT_TYPE.FREE_THROW && !shot.freeThrowRebound) {
      this.afterFreeThrow(false);
      return;
    }
    if (shot.foul) {
      // Fouled on a miss: no field-goal attempt, shooter goes to the line.
      shot.shooter.stats.fga--;
      if (shot.points === 3) shot.shooter.stats.tpa--;
      const fouler = shot.foul.by;
      recordFoul(this, fouler);
      this.events.emit('whistle', {});
      this.flash(`SHOOTING FOUL ON ${fouler.name.toUpperCase()}`);
      this.setDead('foul', shot.team.index, { then: () => this.setupFreeThrows(shot.shooter, shot.points), protect: shot.shooter });
      return;
    }
    if (!quiet) this.events.emit('miss', { shot });
  }

  addPoints(team, points) {
    team.score += points;
    const q = this.period - 1;
    team.periodScores[q] = (team.periodScores[q] ?? 0) + points;
    for (const p of team.players) p.stats.pm += points;
    for (const p of this.teams[1 - team.index]?.players ?? []) p.stats.pm -= points;
    if (this.run.team === team.index) this.run.points += points;
    else this.run = { team: team.index, points, timeoutCalled: false };
  }

  // ─── Dead balls, timeouts and inbounds ───────────────────────────────────

  /**
   * Whistle. `spot` is where the next throw-in happens; `then` replaces the
   * throw-in (free throws). Substitutions and timeouts happen here.
   */
  setDead(reason, nextOffense, { delay = RULES.DEAD_BALL_TIME, then = null, shotClock = RULES.SHOT_CLOCK, spot = null, protect = null, keepFrontcourt = false } = {}) {
    const { ball } = this;
    if (ball.holder) {
      ball.holder = null;
      ball.vx *= 0.3;
      ball.vy *= 0.3;
    }
    if (ball.shot && !ball.shot.resolved && !ball.shot.scored) ball.shot.resolved = true;
    ball.state = 'dead';
    ball.pass = null;
    this.state = 'dead';
    this.deadReason = reason;
    this.stateTimer = delay;
    if (nextOffense !== this.offense) this.possessions++;
    this.offense = nextOffense;
    this.shotClockOn = false;
    this.clockWaitsForTouch = false;
    // The game clock only keeps running through a made field goal (and not late in the game).
    this.clockRunning = reason === 'score' && !clockStopsAfterMakes(this);
    if (!keepFrontcourt) this.frontcourt = false;
    this.backcourtTimer = 0;
    this.protectedPlayers = new Set(protect ? [protect] : []);
    for (const p of this.players) if (p.action?.type === 'steal' || p.action?.type === 'pass') p.action = null;

    if (this.periodEndPending && reason !== 'andOne' && reason !== 'foul') {
      this.afterDead = () => this.endPeriod();
      return;
    }
    const resume = then ?? (() => this.beginInbound(nextOffense, spot ?? spotNear(ball), shotClock));
    this.afterDead = () => {
      if (!this.clockRunning) this.substitutions();
      if (this.considerTimeouts(nextOffense, resume)) return;
      resume();
    };
  }

  /** Both coaches make their changes (only allowed with the clock stopped). */
  substitutions() {
    for (const team of this.teams) coachSubstitutions(this, team, [...this.protectedPlayers]);
    autoSelectControlled(this);
  }

  /** CPU coaches may call time out at a dead ball. Returns true if one was called. */
  considerTimeouts(nextOffense, resume) {
    if (this.mode === 'practice') return false;
    for (const team of this.teams) {
      const why = wantsTimeout(this, team);
      if (!why) continue;
      if (why === 'late' && team.index !== nextOffense) continue;
      this.callTimeout(team.index, resume, why);
      return true;
    }
    return false;
  }

  /** Human request from the pause menu. Allowed when your team has the ball or it's dead. */
  requestTimeout(teamIndex) {
    const team = this.teams[teamIndex];
    if (!team || team.timeouts <= 0) return false;
    const dead = this.state === 'dead' || this.state === 'inbound';
    const ours = this.state === 'live' && this.possessingTeam() === teamIndex && this.ball.state === 'held';
    if (!dead && !ours) return false;
    const spot = spotNear(this.ball.holder ?? this.ball);
    const shotClock = ours ? this.shotClock : RULES.SHOT_CLOCK;
    const offense = ours ? teamIndex : this.offense;
    const resume = () => this.beginInbound(offense, spot, shotClock);
    if (ours) {
      this.setDead('timeout', teamIndex, { delay: 0, spot, shotClock, keepFrontcourt: true });
      this.afterDead = null;
    }
    this.callTimeout(teamIndex, resume, 'called');
    return true;
  }

  callTimeout(teamIndex, resume, why) {
    const team = this.teams[teamIndex];
    team.timeouts--;
    if (why === 'run') this.run.timeoutCalled = true;
    if (why === 'late') this.lateTimeoutUsed[teamIndex] = true;
    this.state = 'timeout';
    this.clockRunning = false;
    this.stateTimer = RULES.TIMEOUT_TIME;
    this.flash(`TIMEOUT — ${team.def.city.toUpperCase()}`, RULES.TIMEOUT_TIME);
    this.events.emit('timeout', { team });
    restAll(this, 0.08);
    this.substitutions();
    // Late in the 4th/OT a timeout advances the ball to the frontcourt.
    const advance = this.period >= RULES.QUARTERS && inLastTwoMinutes(this) && this.offense === teamIndex;
    this.afterDead = advance ? () => this.beginInbound(teamIndex, frontcourtSpot(team), Math.max(this.shotClock, RULES.OFFENSIVE_REBOUND_SHOT_CLOCK)) : resume;
  }

  queueSubstitution(team, out, inn) {
    this.subQueue.push({ team, out, in: inn });
  }

  /** Set up a throw-in: the inbounder walks to the spot, then has five seconds to pass. */
  beginInbound(teamIndex, spot, shotClock = RULES.SHOT_CLOCK) {
    const team = this.teams[teamIndex];
    this.offense = teamIndex;
    this.shotClock = shotClock;
    this.shotClockOn = false;
    this.protectedPlayers = new Set();
    // One-on-one: nobody to throw it to, so you check it at the spot.
    if (team.players.length === 1) {
      const p = team.players[0];
      const at = receiveSpot(spot);
      p.place(at.x, at.y);
      this.state = 'live';
      this.clockWaitsForTouch = !this.clockRunning;
      this.gainPossession(p, { silent: true });
      this.events.emit('inbound', { team });
      return;
    }
    const handler = primaryHandler(team);
    const inbounder = chooseInbounder(team, spot, handler);
    this.inboundPlay = { team, spot, inbounder, handler, phase: 'walk', timer: 0 };
    this.state = 'inbound';
    // Ball waits at the spot for the inbounder to pick it up.
    Object.assign(this.ball, { state: 'dead', holder: null, shot: null, pass: null });
    autoSelectControlled(this);
  }

  stepInbound(dt) {
    const play = this.inboundPlay;
    if (!play) return;
    const { inbounder, spot } = play;
    play.timer += dt;
    if (play.phase === 'walk') {
      const d = Math.hypot(inbounder.x - spot.x, inbounder.y - spot.y);
      if (d < 0.7 || play.timer > 3) {
        if (d >= 0.7) inbounder.place(spot.x, spot.y);
        inbounder.vx = 0;
        inbounder.vy = 0;
        inbounder.action = { type: 'inbound', t: 0, locksMovement: true };
        inbounder.facing = spot.intoCourt.x !== 0 ? Math.sign(spot.intoCourt.x) : inbounder.facing;
        Object.assign(this.ball, { state: 'held', holder: inbounder, shot: null, pass: null });
        this.ball.lastTouch = inbounder;
        play.phase = 'ready';
        play.timer = 0;
      }
      return;
    }
    // Five-second count once he has it.
    if (play.timer > RULES.INBOUND_SECONDS) {
      inbounder.action = null;
      this.turnover(play.team, inbounder, '5-SECOND VIOLATION', spot);
      return;
    }
    // Once the pass is away the ball is live, but the clock waits for the touch
    // (unless it kept running through a made basket).
    if (this.ball.state === 'flight' && this.ball.pass?.from === inbounder) {
      this.inboundPlay = null;
      this.state = 'live';
      if (!this.clockRunning) {
        this.clockRunning = true;
        this.clockWaitsForTouch = true;
      }
      this.events.emit('inbound', { team: play.team });
    }
  }

  // ─── Free throws ─────────────────────────────────────────────────────────

  setupFreeThrows(shooter, count) {
    if (!shooter.onCourt) {
      // Can't happen in normal play; guard anyway so the game never stalls.
      this.beginInbound(shooter.team.index, spotNear(this.ball));
      return;
    }
    this.state = 'freethrow';
    this.clockRunning = false;
    this.offense = shooter.team.index;
    this.ft = { shooter, total: count, remaining: count, phase: 'walk', timer: 1.1 };
    Object.assign(this.ball, { state: 'dead', holder: null, shot: null, pass: null });
    this.events.emit('freeThrowSetup', { shooter, count });
    this.flash(`${shooter.name.toUpperCase()} — ${count} SHOT${count > 1 ? 'S' : ''}`, 1.6);
  }

  stepFreeThrow(dt, input) {
    const ft = this.ft;
    if (!ft) {
      this.state = 'live';
      return;
    }
    ft.timer -= dt;
    if (ft.phase === 'walk') {
      this.stepWorld(dt, input, true);
      if (ft.timer <= 0) this.lineUpFreeThrow();
      return;
    }
    if (ft.phase === 'ready' && !ft.shooter.humanControlled && ft.timer <= 0 && !ft.shooter.action) {
      startShot(this, ft.shooter, { freeThrow: true });
    }
    // Only the shooter acts; everybody else holds their lane spot.
    if (ft.shooter === this.controlled && this.humanTeam >= 0) applyHumanControl(this, ft.shooter, input, dt);
    for (const p of this.players) {
      updateAction(this, p, dt);
      if (p.integrate(dt)) onLanded(this, p);
      if (p.planted) {
        p.planted = false;
        if (Math.hypot(p.vx, p.vy) > 5) this.events.emit('squeak', { player: p });
      }
    }
    if (this.ball.state === 'held') updateHeldBall(this, dt);
    else this.stepFreeBall(dt);
    if (ft.phase === 'between' && ft.timer <= 0) this.lineUpFreeThrow();
  }

  lineUpFreeThrow() {
    const ft = this.ft;
    const spots = freeThrowSpots(this, ft.shooter);
    for (const [p, spot] of spots) {
      p.place(spot.x, spot.y);
      p.facing = Math.sign(ft.shooter.team.attacking.rim.x - p.x) || 1;
    }
    ft.phase = 'ready';
    ft.timer = 0.8;
    this.ball.state = 'held';
    this.ball.holder = ft.shooter;
    this.ball.shot = null;
    autoSelectControlled(this);
  }

  afterFreeThrow(made) {
    const ft = this.ft;
    if (!ft) return;
    ft.remaining--;
    if (made) this.flash('GOOD!', 0.9);
    if (ft.remaining > 0) {
      ft.phase = 'between';
      ft.timer = 1.0;
      this.state = 'freethrow';
      return;
    }
    const shooterTeam = ft.shooter.team;
    this.ft = null;
    if (made) this.madeBasket(shooterTeam, { freeThrow: true });
    else if (this.state === 'freethrow') {
      // Missed everything on the last one: violation, other team's ball.
      this.flash('VIOLATION');
      this.setDead('turnover', 1 - shooterTeam.index, { spot: spotNear({ x: shooterTeam.attacking.rim.x, y: COURT.WIDTH }) });
    }
  }

  liveAfterLastFreeThrow() {
    this.state = 'live';
    this.shotClock = RULES.SHOT_CLOCK;
    this.clockRunning = true;
    this.clockWaitsForTouch = true; // clock starts when a player touches the rebound
    const ft = this.ft;
    this.ball.shot.freeThrowRebound = true;
    this.ft = null;
    if (ft) ft.remaining = 0;
  }

  // ─── Periods ─────────────────────────────────────────────────────────────

  endPeriod() {
    this.periodEndPending = false;
    this.clockRunning = false;
    const [home, away] = this.teams;
    const regulationOver = this.period >= RULES.QUARTERS;
    this.inboundPlay = null;
    for (const p of this.players) if (p.action?.type === 'inbound') p.action = null;
    Object.assign(this.ball, { state: 'dead', holder: null, pass: null });
    if (regulationOver && home.score !== away.score) {
      this.state = 'final';
      this.finalizeStats();
      this.events.emit('final', { home, away });
      this.flash('FINAL', 999);
      return;
    }
    this.state = 'periodBreak';
    this.stateTimer = RULES.QUARTER_BREAK_TIME;
    const label = regulationOver ? 'OVERTIME!' : this.period === 2 ? 'HALFTIME' : `END OF Q${this.period}`;
    this.flash(label, RULES.QUARTER_BREAK_TIME);
    this.events.emit('periodEnd', { period: this.period });
    restAll(this, this.period === 2 ? 0.35 : 0.12);
    this.afterDead = () => this.startNextPeriod();
  }

  startNextPeriod() {
    this.period++;
    this.clock = periodLength(this, this.period);
    for (const t of this.teams) {
      t.teamFouls = 0;
      t.lateFouls = 0;
    }
    // Teams switch baskets at halftime.
    if (this.period === 3) {
      for (const t of this.teams) [t.attacking, t.defending] = [t.defending, t.attacking];
    }
    this.substitutions();
    // NBA: the loser of the opening tip starts the 2nd and 3rd quarters; the winner the 4th. OT is a jump ball.
    if (this.period > RULES.QUARTERS) {
      this.placeForTipoff();
      return;
    }
    const team = this.period === 4 ? 1 - this.possessionArrow : this.possessionArrow;
    this.beginInbound(team, baselineSpot(this.teams[team], 1));
  }

  /** Mark who played, for the box score. */
  finalizeStats() {
    for (const team of this.teams) for (const p of allPlayers(team)) if (p.stats.min > 0 || p.stats.gs) p.stats.gp = 1;
  }

  /** Box score keyed by league player id (used by the season modes). */
  boxScore() {
    return this.teams.map((team) => ({
      teamId: team.def.id,
      score: team.score,
      periods: team.periodScores.slice(),
      players: allPlayers(team).map((p) => ({ id: p.id, line: { ...p.stats, min: Math.round(p.stats.min * 10) / 10 } })),
    }));
  }

  // ─── Presentation helpers ────────────────────────────────────────────────

  flash(text, duration = 1.8) {
    this.message = { text, t: duration };
    this.events.emit('message', { text });
  }

  get periodLabel() {
    if (this.mode === 'practice') return 'PRACTICE';
    return this.period > RULES.QUARTERS ? `OT${this.period - RULES.QUARTERS > 1 ? this.period - RULES.QUARTERS : ''}` : `Q${this.period}`;
  }
}

/** Teammate with the most space around him (where a jump ball gets tapped). */
function mostOpenTeammate(match, p) {
  const opponents = match.teams[1 - p.team.index].players;
  let best = null;
  let bestSpace = -1;
  for (const t of p.team.players) {
    if (t === p) continue;
    const space = Math.min(...opponents.map((o) => Math.hypot(o.x - t.x, o.y - t.y)));
    if (space > bestSpace) {
      bestSpace = space;
      best = t;
    }
  }
  return best;
}

function nearestTo(players, point) {
  let best = null;
  let bestD = Infinity;
  for (const p of players) {
    const d = Math.hypot(p.x - point.x, p.y - point.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

function scoreCall(p, shot, swish) {
  const name = p.lastName.toUpperCase();
  if (shot.type === SHOT_TYPE.DUNK) return `${name} THROWS IT DOWN!`;
  if (shot.points === 3) return swish ? `${name} FROM DOWNTOWN — SWISH!` : `${name} HITS THE THREE!`;
  if (shot.type === SHOT_TYPE.LAYUP) return `${name} LAYS IT IN`;
  return swish ? `NOTHING BUT NET — ${name}` : `${name} KNOCKS IT DOWN`;
}

/** Seconds before a defender can react to a pass he wasn't expecting. */
const PASS_REACTION_TIME = 0.2;
