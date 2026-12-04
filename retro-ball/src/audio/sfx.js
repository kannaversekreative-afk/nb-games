/**
 * Arena sound synthesised with WebAudio — no audio files: a crowd bed
 * that swells on big plays, ball thumps, sneaker squeaks, net swishes,
 * rim clanks, the whistle and the horn.
 * The context is created lazily on the first user gesture (browser rule).
 */
export function createSfx() {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let muted = false;
  try {
    muted = localStorage.getItem('retroball.muted') === '1';
  } catch {
    /* storage unavailable — default to sound on */
  }

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function tone({ freq = 440, end = freq, type = 'square', dur = 0.1, vol = 0.2, delay = 0 }) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, end), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function noise({ dur = 0.2, vol = 0.2, filter = 1200, q = 1, type = 'bandpass', delay = 0 }) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = filter;
    f.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(gain).connect(master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  // A running crowd bed (brown-ish noise through a band filter) whose level we ride.
  let bed = null;
  function ensureBed() {
    if (bed || !ctx) return bed;
    const src = ctx.createBufferSource();
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04;
      d[i] = last * 6;
    }
    src.buffer = buf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 700;
    f.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(master);
    src.start();
    bed = { gain: g, filter: f };
    return bed;
  }
  function swell(level, hold = 1.2) {
    const b = ensureBed();
    if (!b) return;
    const t = ctx.currentTime;
    b.gain.gain.cancelScheduledValues(t);
    b.gain.gain.setTargetAtTime(0.05 + level * 0.12, t, 0.08);
    b.gain.gain.setTargetAtTime(0.045, t + hold, 0.9);
    b.filter.frequency.setTargetAtTime(700 + level * 500, t, 0.1);
    b.filter.frequency.setTargetAtTime(700, t + hold, 0.9);
  }

  const sounds = {
    dribble: () => {
      tone({ freq: 110, end: 55, type: 'sine', dur: 0.09, vol: 0.32 });
      noise({ dur: 0.03, vol: 0.06, filter: 900, q: 1.2 });
    },
    rim: (speed = 8) => {
      const v = Math.min(0.16, 0.04 + speed / 110);
      tone({ freq: 620, end: 560, type: 'triangle', dur: 0.22, vol: v });
      tone({ freq: 1490, end: 1400, type: 'sine', dur: 0.16, vol: v * 0.5 });
      noise({ dur: 0.05, vol: v * 0.6, filter: 2500, q: 2 });
    },
    board: () => {
      tone({ freq: 160, end: 90, type: 'sine', dur: 0.12, vol: 0.2 });
      noise({ dur: 0.08, vol: 0.12, filter: 500, q: 0.8 });
    },
    swish: () => {
      noise({ dur: 0.32, vol: 0.2, filter: 4200, q: 0.6, type: 'highpass' });
      noise({ dur: 0.18, vol: 0.12, filter: 2200, q: 1.5, delay: 0.03 });
    },
    bounce: (speed = 6) => tone({ freq: 95, end: 50, type: 'sine', dur: 0.12, vol: Math.min(0.3, speed / 40) }),
    squeak: () => {
      const f = 1900 + Math.random() * 900;
      tone({ freq: f, end: f * (1.15 + Math.random() * 0.2), type: 'sine', dur: 0.09 + Math.random() * 0.06, vol: 0.035 });
      tone({ freq: f * 2, end: f * 2.3, type: 'sine', dur: 0.07, vol: 0.012 });
    },
    whistle: () => {
      tone({ freq: 2850, end: 2800, type: 'sine', dur: 0.32, vol: 0.1 });
      tone({ freq: 2950, end: 2900, type: 'sine', dur: 0.32, vol: 0.06 });
      noise({ dur: 0.3, vol: 0.03, filter: 2900, q: 8 });
    },
    buzzer: () => {
      tone({ freq: 220, end: 218, type: 'sawtooth', dur: 1.1, vol: 0.12 });
      tone({ freq: 277, end: 275, type: 'sawtooth', dur: 1.1, vol: 0.08 });
    },
    block: () => {
      tone({ freq: 120, end: 60, type: 'sine', dur: 0.15, vol: 0.32 });
      noise({ dur: 0.08, vol: 0.18, filter: 700 });
    },
    steal: () => noise({ dur: 0.06, vol: 0.1, filter: 1400, q: 1 }),
    jump: () => {},
    pass: () => noise({ dur: 0.05, vol: 0.06, filter: 1200, q: 1 }),
    move: () => tone({ freq: 100, end: 60, type: 'sine', dur: 0.07, vol: 0.22 }),
    crowd: (level = 1) => swell(level),
    ooh: () => {
      swell(1.2, 0.8);
      tone({ freq: 220, end: 180, type: 'sine', dur: 0.7, vol: 0.03 });
    },
    dunk: () => {
      tone({ freq: 80, end: 38, type: 'sine', dur: 0.3, vol: 0.4 });
      noise({ dur: 0.25, vol: 0.2, filter: 350 });
      tone({ freq: 520, end: 470, type: 'triangle', dur: 0.4, vol: 0.08 });
    },
    perfect: () => {
      tone({ freq: 880, type: 'sine', dur: 0.08, vol: 0.06 });
      tone({ freq: 1320, type: 'sine', dur: 0.12, vol: 0.06, delay: 0.06 });
    },
    menu: () => tone({ freq: 700, end: 900, type: 'sine', dur: 0.05, vol: 0.06 }),
  };

  /** Route match events to sounds. Returns an unsubscribe function. */
  function attach(match) {
    const on = (type, fn) => match.events.on(type, fn);
    ensureBed();
    swell(0.2, 0.1);
    const offs = [
      on('dribble', sounds.dribble),
      on('squeak', sounds.squeak),
      on('dribbleMove', sounds.move),
      on('anklebreak', sounds.ooh),
      on('rim', (e) => sounds.rim(e.speed)),
      on('board', sounds.board),
      on('bounce', (e) => e.speed > 3 && sounds.bounce(e.speed)),
      on('whistle', sounds.whistle),
      on('buzzer', sounds.buzzer),
      on('block', () => {
        sounds.block();
        sounds.crowd(1);
      }),
      on('steal', sounds.steal),
      on('jump', sounds.jump),
      on('pass', sounds.pass),
      on('dunk', () => {
        sounds.dunk();
        sounds.crowd(1.4);
      }),
      on('score', (e) => {
        sounds.swish();
        if (e.points >= 2) sounds.crowd(e.points === 3 || e.buzzer ? 1.3 : 0.7);
      }),
      on('release', (e) => e.grade === 'perfect' && e.player.humanControlled && sounds.perfect()),
    ];
    return () => offs.forEach((off) => off());
  }

  return {
    unlock: ensure,
    play: (name, ...args) => sounds[name]?.(...args),
    attach,
    get muted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      try {
        localStorage.setItem('retroball.muted', muted ? '1' : '0');
      } catch {
        /* ignore */
      }
      return muted;
    },
  };
}
