// Every sound is made on the spot from noise and simple tones. No recordings.
import { type Boat, DEG, type Env, type Seabed, newWater, wrap } from './sim.ts';
import type { Vessel } from './traffic.ts';

const KEY = 'fairwind-mute';
const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** Horns by size of ship: the notes, and how long a blast lasts. */
const HORN: Partial<Record<Vessel['kind'], { notes: number[]; long: number }>> = {
  ferry: { notes: [82, 104, 123], long: 2.6 }, coaster: { notes: [98, 147], long: 2.2 }, trawler: { notes: [208, 262], long: 0.8 }, patrol: { notes: [294, 370], long: 0.7 },
};

/** The nearest shallows: how far, and which way as a compass bearing. Looks 640 m round. */
export function nearestShore(bed: Seabed, x: number, z: number) {
  for (let off = 20; off <= 640; off += 20 + off * 0.1) for (let a = 0; a < 24; a++) {
    const bearing = (a / 24) * 2 * Math.PI;
    if (bed.ground(x + off * Math.sin(bearing), z - off * Math.cos(bearing)) > -1.2) return { off, bearing };
  }
  return null;
}
/** How loud surf is through one wave, 0..1: it rears, breaks, and hisses back down the beach. */
export const breaker = (phase: number) => { const p = phase - Math.floor(phase); return p < 0.22 ? (p / 0.22) ** 2 : Math.exp(-(p - 0.22) * 4.5); };

export class Sound {
  muted = false;
  private ctx?: AudioContext;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private wind!: ReturnType<Sound['hiss']>;
  private whistle!: ReturnType<Sound['hiss']>;
  private wash!: ReturnType<Sound['hiss']>[]; // the sea to the left and to the right
  private crest!: ReturnType<Sound['hiss']>;
  private bow!: ReturnType<Sound['hiss']>;
  private surf!: ReturnType<Sound['hiss']>;
  private rain!: ReturnType<Sound['hiss']>;
  private flap!: ReturnType<Sound['hiss']>;
  private engine!: { beat: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode };
  private beat!: OscillatorNode;
  private slam = 0;
  private groan = 0;
  private lap = 0; // seconds to the next of each of these
  private gull = 4;
  private look = 0;
  private shore: ReturnType<typeof nearestShore> = null;
  private swash = 0; // waves that have broken on the shore
  private dipped = false;
  private hailed = new WeakMap<Vessel, number>(); // when each ship may sound her horn again
  private w = newWater();

  constructor() {
    try { this.muted = localStorage.getItem(KEY) === '1'; } catch { /* then it starts with sound on */ }
    // Browsers only allow sound once the player has touched something.
    for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => this.start(), { once: true });
  }

  toggle() {
    this.muted = !this.muted;
    try { localStorage.setItem(KEY, this.muted ? '1' : '0'); } catch { /* lasts until the page closes */ }
  }

  private start() {
    if (this.ctx) return;
    const ctx = (this.ctx = new AudioContext());
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(ctx.createDynamicsCompressor()).connect(ctx.destination); // so that a horn on top of a gale does not crackle
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.wind = this.hiss('bandpass', 400, 1.2);
    this.whistle = this.hiss('bandpass', 900, 14);
    this.wash = [-0.8, 0.8].map((pan) => this.hiss('lowpass', 400, 0.3, pan));
    this.crest = this.hiss('highpass', 1800, 0.3);
    this.bow = this.hiss('bandpass', 900, 0.5);
    this.surf = this.hiss('bandpass', 600, 0.3);
    // A slow diesel is a string of thuds: a very low sawtooth with the top taken off.
    const beat = ctx.createOscillator(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    beat.type = 'sawtooth';
    beat.frequency.value = 9;
    filter.frequency.value = 170;
    gain.gain.value = 0;
    beat.connect(filter).connect(gain).connect(pan).connect(this.out);
    beat.start();
    this.engine = { beat, filter, gain, pan };
    this.rain = this.hiss('highpass', 2500, 0.3);
    // A flogging sail is noise switched on and off a few times a second.
    this.flap = this.hiss('bandpass', 260, 0.8);
    const gate = ctx.createGain();
    gate.gain.value = 0.5;
    this.flap.gain.disconnect();
    this.flap.gain.connect(gate).connect(this.out);
    this.beat = ctx.createOscillator();
    this.beat.type = 'sawtooth';
    this.beat.frequency.value = 6;
    const depth = ctx.createGain();
    depth.gain.value = 0.5;
    this.beat.connect(depth).connect(gate.gain);
    this.beat.start();
  }

  private hiss(type: BiquadFilterType, frequency: number, Q: number, side = 0) {
    const ctx = this.ctx!, src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    pan.pan.value = side;
    src.buffer = this.noise;
    src.loop = true;
    Object.assign(filter, { type });
    filter.frequency.value = frequency;
    filter.Q.value = Q;
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(pan).connect(this.out);
    src.start(0, Math.random() * 4);
    return { filter, gain, pan };
  }

  /** One note that slides from one pitch to another and dies away. */
  private tone(type: OscillatorType, from: number, to: number, seconds: number, volume: number, delay = 0) {
    const ctx = this.ctx!, t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + seconds);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + seconds);
  }

  /** Two pips: something is safely aboard. */
  call() {
    if (!this.ctx) return;
    this.tone('sine', 880, 880, 0.16, 0.12);
    this.tone('sine', 1170, 1170, 0.3, 0.12, 0.18);
  }

  /** A short burst of noise: a splash, a slap, a drip. */
  private splash(type: BiquadFilterType, from: number, to: number, seconds: number, volume: number, side = 0) {
    const ctx = this.ctx!, t = ctx.currentTime, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), pan = ctx.createStereoPanner();
    src.buffer = this.noise;
    f.type = type;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + seconds);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + seconds * 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    pan.pan.value = side;
    src.connect(f).connect(g).connect(pan).connect(this.out);
    src.start(t, Math.random() * 3, seconds);
  }

  /** A gull: a run of cries that jump up and fall away, quicker and lower towards the end. */
  private cry() {
    const ctx = this.ctx!, voice = 0.85 + Math.random() * 0.35, n = 1 + Math.floor(Math.random() * 6), far = Math.random();
    const f = ctx.createBiquadFilter(), g = ctx.createGain(), pan = ctx.createStereoPanner();
    f.type = 'bandpass';
    f.frequency.value = 2100 * voice;
    f.Q.value = 1.4;
    g.gain.value = 0.16 - 0.12 * far;
    pan.pan.value = Math.random() * 1.8 - 0.9;
    f.connect(g).connect(pan).connect(this.out);
    let t = ctx.currentTime;
    for (let i = 0; i < n; i++) {
      const long = (n === 1 ? 0.65 : 0.34 - 0.025 * i) * (0.9 + Math.random() * 0.2), top = 1350 * voice * (1 - 0.03 * i), o = ctx.createOscillator(), e = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(top * 0.62, t);
      o.frequency.exponentialRampToValueAtTime(top, t + long * 0.25);
      o.frequency.exponentialRampToValueAtTime(top * 0.68, t + long);
      e.gain.setValueAtTime(0, t);
      e.gain.linearRampToValueAtTime(1, t + long * 0.15);
      e.gain.linearRampToValueAtTime(0, t + long);
      o.connect(e).connect(f);
      o.start(t);
      o.stop(t + long);
      t += long + 0.05 + Math.random() * 0.05;
    }
  }

  /** A ship's horn, from where she is: duller and quieter with distance. */
  private blast(kind: Vessel['kind'], off: number, side: number, times: number, seconds?: number) {
    const horn = HORN[kind];
    if (!this.ctx || !horn) return;
    const ctx = this.ctx, f = ctx.createBiquadFilter(), g = ctx.createGain(), pan = ctx.createStereoPanner(), long = seconds ?? horn.long;
    f.frequency.value = 350 + 1500 * Math.exp(-off / 250);
    g.gain.value = 0.2 / (1 + off / 220);
    pan.pan.value = side;
    f.connect(g).connect(pan).connect(this.out);
    for (let i = 0; i < times; i++) for (const note of horn.notes) {
      const t = ctx.currentTime + i * (long + 0.25), o = ctx.createOscillator(), e = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(note * 0.96, t);
      o.frequency.linearRampToValueAtTime(note, t + 0.12);
      e.gain.setValueAtTime(0, t);
      e.gain.linearRampToValueAtTime(1, t + 0.08);
      e.gain.setValueAtTime(1, t + long - 0.05);
      e.gain.linearRampToValueAtTime(0, t + long + 0.2);
      o.connect(e).connect(f);
      o.start(t);
      o.stop(t + long + 0.25);
    }
  }

  /** Five short blasts from the nearest of them: I do not understand what you are doing. */
  warn(ships: readonly Vessel[], b: Boat, facing: number) {
    if (this.muted || !ships.length) return;
    const off = (s: Vessel) => Math.hypot(s.x - b.pos.x, s.z - b.pos.z), s = ships.reduce((p, q) => (off(q) < off(p) ? q : p));
    this.blast(s.kind, off(s), Math.sin(Math.atan2(s.x - b.pos.x, b.pos.z - s.z) - facing) * 0.8, 5, 0.5);
    this.hailed.set(s, b.time + 120); // no friendly toot straight after
  }

  /** Thunder from so many metres away: it comes late, and only close by does it crack before it rumbles. */
  thunder(off: number, side: number) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime + off / 343, near = Math.exp(-off / 450), long = 3.5 + 2.5 * Math.random();
    const roll = (type: BiquadFilterType, from: number, to: number, start: number, seconds: number, volume: number) => {
      const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), pan = ctx.createStereoPanner();
      src.buffer = this.noise;
      src.loop = true;
      f.type = type;
      f.frequency.setValueAtTime(from, start);
      f.frequency.exponentialRampToValueAtTime(to, start + seconds);
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(volume, start + 0.02 + 0.25 * (1 - near) * Math.min(1, seconds));
      g.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
      pan.pan.value = side * 0.7;
      src.connect(f).connect(g).connect(pan).connect(this.out);
      src.start(start, Math.random() * 3);
      src.stop(start + seconds);
    };
    if (near > 0.25) roll('highpass', 1800, 700, t, 0.35, 0.35 * near);
    roll('lowpass', 250 + 900 * near, 70, t, long, 0.9 + 0.5 * near);
    for (let i = 0; i < 4; i++) roll('lowpass', 180 + 200 * near, 60, t + 0.3 + Math.random() * long * 0.6, 1 + Math.random() * 1.5, (0.7 + 0.3 * near) * Math.random()); // echoes
  }

  /** Three blasts on a whistle: someone is in the water. */
  alarm() {
    if (!this.ctx || this.muted) return;
    this.splash('bandpass', 1200, 300, 0.6, 0.5);
    for (let i = 0; i < 3; i++) this.tone('square', 2350, 2250, 0.45, 0.05, 0.3 + i * 0.5);
  }

  /** Hull against hull. */
  bump(volume: number) {
    if (!this.ctx || this.muted) return;
    this.tone('sine', 120, 45, 0.4, 0.6 * volume);
    this.splash('bandpass', 700, 180, 0.3, 0.7 * volume);
  }

  /** `ships` are all those about, moored or not, and `facing` is the compass bearing you look along. */
  update(dt: number, b: Boat, env: Env, paused: boolean, time: number, ships: readonly Vessel[], facing: number) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, to = (p: AudioParam, v: number, lag = 0.25) => p.setTargetAtTime(v, now, lag);
    to(this.out.gain, paused || this.muted ? 0 : 2, 0.08);
    if (paused || this.muted) return;

    const V = b.aw.speed, deep = b.sunk ? 0 : 1, { x, z } = b.pos, period = (2 * Math.PI) / env.peak;
    const side = (bearing: number) => Math.sin(wrap(bearing - facing)) * 0.8;
    // Gusts come through in V. The whistle is the rigging, and starts when it blows.
    to(this.wind.gain.gain, deep * 0.3 * clamp(V / 26) ** 1.8);
    to(this.wind.filter.frequency, 260 + V * 34);
    to(this.whistle.gain.gain, deep * 0.5 * clamp((V - 7) / 18) ** 1.5);
    to(this.whistle.filter.frequency, 480 + V * 38 + 60 * Math.sin(time * 0.7) + 40 * Math.sin(time * 1.9));

    // The sea is heard wave by wave, from the same surface the boat floats on: each side swells as a crest comes by.
    const local = env.hs * (env.seabed?.shelter(x, z, env.swell) ?? 1), size = clamp(local / 3.5) ** 0.7;
    this.wash.forEach(({ gain, filter }, i) => {
      const s = (i ? 1 : -1) * 7, w = env.water(x + s * Math.cos(facing), z + s * Math.sin(facing), this.w), crest = clamp(0.5 + w.y / Math.max(0.1, local));
      to(gain.gain, deep * size * (0.03 + 0.6 * crest ** 2.5), 0.07);
      to(filter.frequency, 220 + (900 - 400 * size) * crest ** 2, 0.07); // big seas rumble, small ones chatter
    });
    const here = env.water(x, z, this.w);
    to(this.crest.gain.gain, deep * 0.22 * here.brk * clamp(local / 1.5), 0.12);
    // Water along the hull, louder as the bow drops into a wave
    const way = Math.abs(b.speed), plunge = clamp(-b.om.z * 4);
    to(this.bow.gain.gain, deep * 0.16 * clamp(way / 5) ** 1.6 * (0.45 + 2 * plunge), 0.09);
    to(this.bow.filter.frequency, 600 + 180 * way + 700 * plunge, 0.09);
    to(this.rain.gain.gain, 0.16 * env.squallAt(x, z));
    // Little slaps under the hull, a few to each wave, that you notice when nothing else is going on
    this.lap -= dt;
    if (this.lap < 0 && deep) {
      this.lap = period * (0.15 + 0.5 * Math.random());
      const soft = (0.05 + 0.1 * Math.random()) * clamp(local / 0.4) * (1 - 0.7 * clamp(V / 18));
      this.splash('bandpass', 500 + 500 * Math.random(), 260, 0.12 + 0.16 * Math.random(), soft * 1.6, Math.random() * 1.4 - 0.7);
      if (Math.random() < 0.5) this.tone('sine', 260 + 160 * Math.random(), 520 + 300 * Math.random(), 0.09, soft * 0.35);
    }

    this.look -= dt;
    if (this.look < 0 && env.seabed) {
      this.look = 1;
      this.shore = nearestShore(env.seabed, x, z);
    }
    const near = this.shore ? 1 - this.shore.off / 700 : 0;
    this.swash += dt / Math.max(3, period * 1.3);
    to(this.surf.gain.gain, 0.32 * near ** 2.5 * (0.3 + 0.7 * clamp(env.hs / 2)) * (0.12 + 0.88 * breaker(this.swash)), 0.1);
    to(this.surf.filter.frequency, 350 + 900 * breaker(this.swash), 0.15);
    if (this.shore) to(this.surf.pan.pan, side(this.shore.bearing), 0.4);

    // Gulls keep near land, by day, and sit out the worst of the weather and the fog.
    this.gull -= dt * near * (1 - env.dark) * (1 - 0.7 * env.murk) * (1 - clamp((env.windKn - 22) / 14));
    if (this.gull < 0) {
      this.gull = 1.5 + Math.random() * 9;
      this.cry();
    }

    // Ships: an engine you hear coming, and a blast as they go by
    let loud = 0;
    for (const s of ships) {
      const off = Math.hypot(s.x - x, s.z - z);
      if (!s.kn) continue;
      const from = side(Math.atan2(s.x - x, z - s.z)), workboat = s.long < 16, heard = clamp(1 - off / (workboat ? 130 : 380)) ** 2 * (workboat ? 0.6 : 1);
      if (heard > loud) {
        loud = heard;
        to(this.engine.pan.pan, from);
        to(this.engine.beat.frequency, s.kind === 'ferry' ? 21 : s.kind === 'coaster' ? 13 : s.kind === 'patrol' ? 26 : 8);
        to(this.engine.filter.frequency, 90 + 200 * heard);
      }
      if (off < (workboat ? 55 : 420) && s.kind !== 'patrol' && b.time > (this.hailed.get(s) ?? 0)) {
        this.hailed.set(s, b.time + (workboat ? 45 : 150));
        this.blast(s.kind, off, from, workboat ? 2 : 1, workboat ? 0.25 : undefined);
      }
    }
    to(this.engine.gain.gain, 0.5 * loud);
    // Oars: blades go in once a stroke, in time with the ones you see
    const dip = b.bare && b.rowers > 0 && deep > 0 && (b.oars.ahead !== 0 || b.oars.turn !== 0) && Math.sin(time * 2.6) > 0;
    if (dip && !this.dipped) {
      this.splash('bandpass', 900, 350, 0.45, 0.22);
      this.tone('triangle', 210, 160, 0.09, 0.05);
    }
    this.dipped = dip;

    const up = b.parts.rig.health > 0;
    const loose = [b.main, b.jib].reduce((s, sail) => s + (up && sail.aoa < 6 * DEG ? sail.up * 0.5 : 0), 0);
    to(this.flap.gain.gain, deep * 0.7 * loose * clamp(V / 14), 0.08);
    to(this.beat.frequency, 4 + V * 0.35);

    // The hull thumps when a sea hits it, and the mast groans under load.
    this.slam -= dt;
    const hit = b.parts.hull.load;
    if (hit > 0.25 && this.slam < 0) {
      this.tone('sine', 95, 38, 0.35, 0.5 * clamp(hit));
      this.splash('lowpass', 2600, 400, 0.7, 0.4 * clamp(hit));
      this.slam = 0.5;
    }
    this.groan -= dt * clamp(b.parts.rig.load);
    if (this.groan < 0 && up) {
      this.tone('sawtooth', 130 + Math.random() * 60, 95 + Math.random() * 50, 0.25 + Math.random() * 0.3, 0.05 * clamp(b.parts.rig.load + 0.2));
      this.groan = 0.8 + Math.random() * 2.5;
    }
  }
}
