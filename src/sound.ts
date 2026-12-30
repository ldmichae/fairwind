// Every sound is made on the spot from noise and simple tones. No recordings.
import { type Boat, DEG, type Env } from './sim.ts';

const KEY = 'fairwind-mute';
const clamp = (x: number) => Math.min(1, Math.max(0, x));

export class Sound {
  muted = false;
  private ctx?: AudioContext;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private wind!: ReturnType<Sound['hiss']>;
  private wash!: ReturnType<Sound['hiss']>;
  private rain!: ReturnType<Sound['hiss']>;
  private flap!: ReturnType<Sound['hiss']>;
  private beat!: OscillatorNode;
  private slam = 0;
  private groan = 0;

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
    this.out.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.wind = this.hiss('bandpass', 400, 1.2);
    this.wash = this.hiss('lowpass', 500, 0.4);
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

  private hiss(type: BiquadFilterType, frequency: number, Q: number) {
    const ctx = this.ctx!, src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = this.noise;
    src.loop = true;
    Object.assign(filter, { type });
    filter.frequency.value = frequency;
    filter.Q.value = Q;
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.out);
    src.start(0, Math.random() * 4);
    return { filter, gain };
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

  /** Five short blasts: I do not understand what you are doing. */
  horn(volume: number) {
    if (!this.ctx || this.muted) return;
    for (let i = 0; i < 5; i++) for (const f of [98, 147]) this.tone('sawtooth', f, f * 0.97, 0.55, 0.22 * volume, i * 0.75);
  }

  update(dt: number, b: Boat, env: Env, paused: boolean) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, to = (p: AudioParam, v: number, lag = 0.25) => p.setTargetAtTime(v, now, lag);
    to(this.out.gain, paused || this.muted ? 0 : 1, 0.08);
    if (paused || this.muted) return;

    const V = b.aw.speed, deep = b.sunk ? 0 : 1;
    to(this.wind.gain.gain, deep * 0.5 * clamp(V / 26) ** 1.5);
    to(this.wind.filter.frequency, 220 + V * 32);
    to(this.wash.gain.gain, deep * (0.05 + 0.3 * clamp(Math.abs(b.speed) / 5) ** 1.5 + 0.05 * clamp(env.hs / 3)));
    to(this.wash.filter.frequency, 350 + 220 * Math.abs(b.speed));
    to(this.rain.gain.gain, 0.16 * env.squallAt(b.pos.x, b.pos.z));

    const up = b.parts.rig.health > 0;
    const loose = [b.main, b.jib].reduce((s, sail) => s + (up && sail.aoa < 6 * DEG ? sail.reefs[sail.reef] * 0.5 : 0), 0);
    to(this.flap.gain.gain, deep * 0.7 * loose * clamp(V / 14), 0.08);
    to(this.beat.frequency, 4 + V * 0.35);

    // The hull thumps when a sea hits it, and the mast groans under load.
    this.slam -= dt;
    const hit = b.parts.hull.load;
    if (hit > 0.25 && this.slam < 0) {
      this.tone('sine', 95, 38, 0.35, 0.5 * clamp(hit));
      this.slam = 0.5;
    }
    this.groan -= dt * clamp(b.parts.rig.load);
    if (this.groan < 0 && up) {
      this.tone('sawtooth', 130 + Math.random() * 60, 95 + Math.random() * 50, 0.25 + Math.random() * 0.3, 0.05 * clamp(b.parts.rig.load + 0.2));
      this.groan = 0.8 + Math.random() * 2.5;
    }
  }
}
