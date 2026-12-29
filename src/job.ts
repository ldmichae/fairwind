// A contract, its weather, and how it ends. No rendering.
import { type Boat, DEG, type Env, KN, wrap } from './sim.ts';
import { BERTH, type Port } from './world.ts';

type Spell = { t: number; kn: number; from: number };
/** A front passes: the wind builds and swings. The forecast knows roughly how, less surely further ahead. */
export class Weather {
  forecast: (Spell & { sure: number })[];
  peak: number; // kn
  private truth: Spell[];

  constructor(rand: () => number) {
    const start = 11 + rand() * 4, from = rand() * 2 * Math.PI, veer = (20 + rand() * 50) * DEG;
    this.peak = 15 + rand() * 18;
    const shape = [0, 0.35, 1, 0.75];
    this.forecast = shape.map((s, i) => ({ t: i * 900, kn: start + (this.peak - start) * s, from: from + (veer * i) / 3, sure: 1 + 1.5 * i }));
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

export type Contract = {
  from: Port;
  to: Port;
  goods: string;
  kg: number;
  fragile: number; // how fast it suffers, 1 is ordinary
  passengers: boolean; // people mind leaning over long before crates do
  pay: number;
  limit: number; // seconds
};
/** Heel at which the load starts to suffer, degrees. */
export const steady = (c: Contract) => (c.passengers ? 24 : 35);
export const legMiles = (a: Port, b: Port) => Math.hypot(a.x - b.x, a.z - b.z) / 1852;

export class Job {
  c: Contract;
  weather: Weather;
  time = 0;
  cargo = 1; // condition of the goods, or goodwill of the passengers, 1 to 0
  status: 'sailing' | 'delivered' | 'sunk' | 'late' | 'ruined' = 'sailing';
  private alongside = 0;

  constructor(c: Contract, weather: Weather) {
    this.c = c;
    this.weather = weather;
  }

  get earned() { return this.status === 'delivered' ? Math.round(this.c.pay * this.cargo) : 0; }
  distance(b: Boat) { return Math.hypot(this.c.to.x - b.pos.x, this.c.to.z - b.pos.z); }

  update(dt: number, b: Boat, env: Env) {
    if (this.status !== 'sailing') return;
    this.time += dt;
    this.weather.apply(env, this.time);
    // Crates tumble and people suffer when the boat lies over. Nobody likes a flooded hold.
    const over = Math.max(0, Math.abs(b.heel) / DEG - steady(this.c)) / 25;
    this.cargo -= over * (this.c.passengers ? 0.004 : 0.04) * this.c.fragile * dt;
    if (b.flood > 1.5) this.cargo -= 0.01 * dt;
    this.cargo = Math.max(0, this.cargo);

    this.alongside = this.distance(b) < BERTH && b.vel.length() < 2.5 * KN ? this.alongside + dt : 0;
    if (b.sunk) this.status = 'sunk';
    // A boat on her side or swamped has bigger problems: let her recover or go down first.
    else if (this.cargo < 0.25 && Math.abs(b.heel) < 60 * DEG && b.flood < 3) this.status = 'ruined';
    else if (this.alongside > 3) this.status = 'delivered';
    else if (this.time > this.c.limit) this.status = 'late';
  }
}

/** Put a boat at a berth, pointed out to sea or as near as the wind allows. */
export function depart(b: Boat, p: Port, env: Env) {
  const off = wrap(p.out - env.windFrom);
  b.point(Math.abs(off) < 50 * DEG ? env.windFrom + (off < 0 ? -50 : 50) * DEG : p.out);
  b.pos.x = p.x;
  b.pos.z = p.z;
}
