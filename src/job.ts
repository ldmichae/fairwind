// A contract and how it ends. No rendering.
import { type Weather } from './almanac.ts';
import { type Events } from './events.ts';
import { type Boat, DEG, type Env, KN, wrap } from './sim.ts';
import { BERTH, type Port } from './world.ts';

export type Contract = {
  from: Port;
  to: Port;
  goods: string;
  kg: number;
  fragile: number; // how fast it suffers, 1 is ordinary
  passengers: boolean; // people mind leaning over long before crates do
  pay: number;
  limit: number; // seconds
  special?: string; // why it pays better than most
  contraband?: boolean; // a patrol that catches you takes it, and fines you as much as it would have paid
};
/** Heel at which the load starts to suffer, degrees. */
export const steady = (c: Contract) => (c.passengers ? 24 : 35);
export const legMiles = (a: Port, b: Port) => Math.hypot(a.x - b.x, a.z - b.z) / 1852;

export class Job {
  c: Contract;
  weather: Weather;
  time = 0;
  cargo = 1; // condition of the goods, or goodwill of the passengers, 1 to 0
  status: 'sailing' | 'delivered' | 'sunk' | 'late' | 'ruined' | 'caught' = 'sailing';
  fines = 0; // crowns owed for what you hit in harbour
  private alongside = 0;

  events?: Events;

  constructor(c: Contract, weather: Weather, events?: Events) {
    this.c = c;
    this.events = events;
    this.weather = weather;
  }

  get earned() { return this.status === 'delivered' ? Math.round(this.c.pay * this.cargo) : 0; }
  get bonus() { return this.status === 'sunk' ? 0 : this.events?.bonus ?? 0; }
  get chased() { return this.events?.traffic.chase ?? false; }
  get limit() { return this.c.limit + (this.events?.grace ?? 0); }
  distance(b: Boat) { return Math.hypot(this.c.to.x - b.pos.x, this.c.to.z - b.pos.z); }

  update(dt: number, b: Boat, env: Env) {
    if (this.status !== 'sailing') return;
    this.time += dt;
    this.weather.apply(env, this.time);
    this.events?.update(dt, this.time, b, env, this.c.to, this.c.contraband);
    // Crates tumble and people suffer when the boat lies over. Nobody likes a flooded hold.
    const over = Math.max(0, Math.abs(b.heel) / DEG - steady(this.c)) / 25;
    this.cargo -= over * (this.c.passengers ? 0.004 : 0.04) * this.c.fragile * dt;
    if (b.flood > 1.5) this.cargo -= 0.01 * dt;
    this.cargo = Math.max(0, this.cargo);

    this.alongside = this.distance(b) < BERTH && b.vel.length() < 2.5 * KN ? this.alongside + dt : 0;
    if (b.sunk) this.status = 'sunk';
    else if (this.events?.traffic.caught) this.status = 'caught';
    // A boat on her side or swamped has bigger problems: let her recover or go down first.
    else if (this.cargo < 0.25 && Math.abs(b.heel) < 60 * DEG && b.flood < 3) this.status = 'ruined';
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
