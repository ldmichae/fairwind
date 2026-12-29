// Things that happen on the way: squalls, salvage and distress calls. No rendering.
import { dice } from './almanac.ts';
import { type Boat, DEG, type Env, KN, compass } from './sim.ts';
import { Traffic } from './traffic.ts';
import { PORTS, seabed } from './world.ts';

export type Find = {
  kind: 'salvage' | 'distress';
  name: string;
  x: number; z: number;
  pay: number;
  until: number; // seconds into the trip when it is gone
};
const FLOTSAM = ['a drifting crate', 'a lost dinghy', 'a floating barrel', 'a tangle of good rope', 'a deck cargo of timber'];
const YACHTS = ['Petrel', 'Marigold', 'Blue Jay', 'Second Wind', 'Curlew', 'Halcyon'];
const GRACE = 600; // seconds a customer allows you for a rescue
/** How close and how slow you must be, in metres and knots through the water. */
export const REACH = { salvage: { near: 15, kn: 4, hold: 0 }, distress: { near: 40, kn: 2.5, hold: 3 } };

export class Events {
  finds: Find[] = [];
  traffic: Traffic;
  news = '';
  newsAt = -99;
  bonus = 0; // crowns earned on the way
  deeds = 0; // reputation earned on the way
  grace = 0;
  private rand: () => number;
  private bag: (Find['kind'] | 'squall')[] = [];
  private next: number;
  private beside = 0;

  constructor(rand: () => number) {
    this.rand = rand;
    this.next = 120 + rand() * 60;
    this.traffic = new Traffic(dice(rand() * 1e9)); // its own dice, so a near miss does not change the rest of the trip
  }

  private say(t: number, text: string) {
    this.news = text;
    this.newsAt = t;
  }

  update(dt: number, t: number, b: Boat, env: Env, dest: { x: number; z: number }) {
    this.traffic.update(dt, t, b, env);
    const away = Math.hypot(dest.x - b.pos.x, dest.z - b.pos.z);
    // Leave people in peace for the approach.
    if (t > this.next && away > 900 && !b.sunk) {
      this.next = t + 150 + this.rand() * 100;
      if (!this.bag.length) {
        this.bag = ['squall', 'salvage', 'distress', 'squall', 'salvage'];
        for (let i = this.bag.length - 1; i > 0; i--) {
          const j = Math.floor(this.rand() * (i + 1));
          [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
        }
      }
      const kind = this.bag.pop()!;
      if (kind === 'squall') this.brew(t, b, env);
      else if (!this.place(kind, t, b, dest)) {
        // Hemmed in just here: try again a little further on.
        this.bag.unshift(kind);
        this.next = t + 15;
      }
    }

    const q = env.squall;
    if (q) {
      const v = Math.max(6, env.windKn * KN);
      q.x -= Math.sin(env.windFrom) * v * dt;
      q.z += Math.cos(env.windFrom) * v * dt;
      const past = -(q.x - b.pos.x) * Math.sin(env.windFrom) + (q.z - b.pos.z) * Math.cos(env.windFrom);
      if (past > 2500) env.squall = null;
    }

    const kn = Math.hypot(b.vel.x - env.cx, b.vel.z - env.cz) / KN;
    let beside = false;
    this.finds = this.finds.filter((f) => {
      // It drifts on the same tide as you do.
      f.x += env.cx * dt;
      f.z += env.cz * dt;
      const { near, kn: slow, hold } = REACH[f.kind];
      if (Math.hypot(f.x - b.pos.x, f.z - b.pos.z) < near && kn < slow && !b.sunk) {
        beside ||= f.kind === 'distress';
        if (hold === 0 || this.beside > hold) {
          this.bonus += f.pay;
          if (f.kind === 'distress') {
            this.deeds += 10;
            this.grace += GRACE;
            this.say(t, `The crew of ${f.name} are safe aboard. ${f.pay} crowns reward in port, and ten more minutes to get there.`);
          } else this.say(t, `You haul in ${f.name}, worth ${f.pay} crowns in port.`);
          return false;
        }
      }
      if (t < f.until) return true;
      if (f.kind === 'distress') this.say(t, `The lifeboat got to ${f.name} in the end.`);
      return false;
    });
    this.beside = beside ? this.beside + dt : 0;
  }

  /** A squall starts upwind and comes down the wind, near enough to matter and far enough off to dodge or reef for. */
  private brew(t: number, b: Boat, env: Env) {
    if (env.squall) return;
    const r = 330 + this.rand() * 150, side = (this.rand() * 2 - 1) * 260, sin = Math.sin(env.windFrom), cos = Math.cos(env.windFrom);
    env.squall = {
      x: b.pos.x + sin * 1700 + cos * side, z: b.pos.z - cos * 1700 + sin * side, r,
      kn: Math.min(10 + this.rand() * 10, Math.max(6, 44 - env.windKn)), veer: 25 * DEG,
    };
    this.say(t, `Squall coming from the ${compass(env.windFrom)}. Reef early, or steer across its path to dodge it.`);
  }

  private place(kind: Find['kind'], t: number, b: Boat, dest: { x: number; z: number }) {
    const far = kind === 'distress', course = Math.atan2(dest.x - b.pos.x, b.pos.z - dest.z);
    for (let n = 0; n < 40; n++) {
      const a = course + (this.rand() * 2 - 1) * ((far ? 70 : 40) + 2 * n) * DEG, d = far ? 700 + this.rand() * 500 : 300 + this.rand() * 350;
      const x = b.pos.x + d * Math.sin(a), z = b.pos.z - d * Math.cos(a);
      if (!open(b.pos, x, z, d)) continue;
      const pick = (list: string[]) => list[Math.floor(this.rand() * list.length)];
      const pay = Math.round((far ? 150 + this.rand() * 100 : 25 + this.rand() * 55) / 5) * 5;
      const f: Find = { kind, name: pick(far ? YACHTS : FLOTSAM), x, z, pay, until: t + (far ? 600 + d * 0.4 : 480) };
      this.finds.push(f);
      if (far) this.deeds -= 2; // word gets round if you sail on by; the rescue more than makes it up
      this.say(t, far
        ? `Mayday from the yacht ${f.name}: dismasted and taking on water. Her position is on the chart. Come alongside below 2.5 knots.`
        : `Something in the water, ${Math.round(d / 50) * 50} m ${compass(a)}: ${f.name}. Pass close by below 4 knots to pick it up.`);
      return true;
    }
    return false;
  }
}

/** Deep water all the way there, room to turn when you arrive, and not in anyone's harbour. */
function open(from: { x: number; z: number }, x: number, z: number, d: number) {
  if (PORTS.some((p) => Math.hypot(p.x - x, p.z - z) < 400)) return false;
  for (const [i, j] of [[70, 0], [-70, 0], [0, 70], [0, -70]]) if (seabed.ground(x + i, z + j) > -6) return false;
  for (let s = 0; s <= d; s += 40) if (seabed.ground(from.x + ((x - from.x) * s) / d, from.z + ((z - from.z) * s) / d) > -5) return false;
  return true;
}
