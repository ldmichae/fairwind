// A contract, its weather, and how it ends. No rendering.
import { type Boat, DEG, type Env, KN, wrap } from './sim.ts';
import { BERTH, type Port, PORTS } from './world.ts';

type Spell = { t: number; kn: number; from: number };
/** A front passes: the wind builds and swings. The forecast knows roughly how, less surely further ahead. */
export class Weather {
  forecast: (Spell & { sure: number })[];
  private truth: Spell[];

  constructor(rand = Math.random) {
    const start = 11 + rand() * 4, peak = 21 + rand() * 11, from = rand() * 2 * Math.PI, veer = (20 + rand() * 50) * DEG;
    const shape = [0, 0.35, 1, 0.75];
    this.forecast = shape.map((s, i) => ({ t: i * 900, kn: start + (peak - start) * s, from: from + (veer * i) / 3, sure: 1 + 1.5 * i }));
    this.truth = this.forecast.map((f, i) => ({ t: f.t, kn: f.kn + (rand() * 2 - 1) * f.sure, from: f.from + (rand() * 2 - 1) * 9 * i * DEG }));
  }

  apply(env: Env, t: number) {
    const last = this.truth.length - 1;
    let i = 0;
    while (i < last - 1 && t > this.truth[i + 1].t) i++;
    const a = this.truth[i], b = this.truth[i + 1], s = Math.min(1, (t - a.t) / (b.t - a.t));
    env.windKn = a.kn + (b.kn - a.kn) * s;
    env.windFrom = a.from + wrap(b.from - a.from) * s;
    env.gust = 0.15 + env.windKn * 0.004;
    env.fetchKm = 30;
  }
}

export class Job {
  from: Port = PORTS[0];
  to: Port = PORTS[1];
  goods = 'Lamp glass and tinned fish';
  kg = 1200;
  pay = 480;
  limit = 45 * 60;
  weather: Weather;
  time = 0;
  cargo = 1; // condition, 1 to 0
  status: 'sailing' | 'delivered' | 'sunk' | 'late' | 'ruined' = 'sailing';
  private alongside = 0;

  constructor(rand = Math.random) { this.weather = new Weather(rand); }

  get earned() { return this.status === 'delivered' ? Math.round(this.pay * this.cargo) : 0; }
  distance(b: Boat) { return Math.hypot(this.to.x - b.pos.x, this.to.z - b.pos.z); }

  update(dt: number, b: Boat, env: Env) {
    if (this.status !== 'sailing') return;
    this.time += dt;
    this.weather.apply(env, this.time);
    // Cargo tumbles when the boat lies over, and spoils when the hold floods.
    const over = Math.abs(b.heel) / DEG - 35;
    if (over > 0) this.cargo -= (over / 25) * 0.04 * dt;
    if (b.flood > 1.5) this.cargo -= 0.01 * dt;
    this.cargo = Math.max(0, this.cargo);

    this.alongside = this.distance(b) < BERTH && b.vel.length() < 2.5 * KN ? this.alongside + dt : 0;
    if (b.sunk) this.status = 'sunk';
    else if (this.cargo < 0.25) this.status = 'ruined';
    else if (this.alongside > 3) this.status = 'delivered';
    else if (this.time > this.limit) this.status = 'late';
  }
}

/** Put a boat at a berth, pointed out to sea or as near as the wind allows. */
export function depart(b: Boat, p: Port, env: Env) {
  const off = wrap(p.out - env.windFrom);
  b.point(Math.abs(off) < 50 * DEG ? env.windFrom + (off < 0 ? -50 : 50) * DEG : p.out);
  b.pos.x = p.x;
  b.pos.z = p.z;
}
