// Other vessels. They hold their course and leave the avoiding to you. No rendering.
import { type Boat, DEG, type Env, KN, wrap } from './sim.ts';
import { PORTS, seabed } from './world.ts';

export type Vessel = { kind: 'ferry' | 'coaster' | 'trawler'; x: number; z: number; heading: number; kn: number; long: number; wide: number; horn: number };
const KINDS = {
  ferry: { kn: 13, long: 44, wide: 11 },
  coaster: { kn: 9, long: 60, wide: 10 },
  trawler: { kn: 4, long: 18, wide: 6 },
};
const deep = (x: number, z: number) => seabed.ground(x, z) < -7;

export class Traffic {
  ships: Vessel[] = [];
  horns = 0; // blasts so far, for whoever makes the noise
  private rand: () => number;
  private next: number;
  private bruised = 0; // seconds before another touch counts as another collision

  constructor(rand: () => number) {
    this.rand = rand;
    this.next = 60 + rand() * 90;
  }

  update(dt: number, t: number, b: Boat, env: Env) {
    if (t > this.next && !b.sunk) {
      this.next = t + 130 + this.rand() * 150;
      if (this.ships.length < 3 && PORTS.every((p) => Math.hypot(p.x - b.pos.x, p.z - b.pos.z) > 500)) this.send(b);
    }
    this.bruised -= dt;
    this.ships = this.ships.filter((s) => {
      // Edge round the shallows
      const ahead = (turn: number) => {
        for (let d = 80; d <= 320; d += 60) if (!deep(s.x + d * Math.sin(s.heading + turn), s.z - d * Math.cos(s.heading + turn))) return false;
        return true;
      };
      if (!ahead(0)) s.heading += (ahead(40 * DEG) || !ahead(-40 * DEG) ? 1 : -1) * 5 * DEG * dt;
      s.x += (s.kn * KN * Math.sin(s.heading) + env.cx) * dt;
      s.z += (-s.kn * KN * Math.cos(s.heading) + env.cz) * dt;
      s.horn -= dt;
      const r = risk(s, b, env);
      if (r.near < s.long && r.when < 45 && r.when > 0 && s.horn < 0 && !b.sunk) {
        s.horn = 25;
        this.horns++;
      }
      this.touch(s, b, env);
      return Math.hypot(s.x - b.pos.x, s.z - b.pos.z) < 3200 && seabed.ground(s.x, s.z) < -3;
    });
  }

  /** One that will pass close to where you are heading, coming out of the distance. */
  private send(b: Boat) {
    const kinds = Object.keys(KINDS) as Vessel['kind'][];
    for (let n = 0; n < 30; n++) {
      const kind = kinds[Math.floor(this.rand() * 3)], { kn, long, wide } = KINDS[kind];
      const away = (kind === 'trawler' ? 700 : 1700) + this.rand() * 400, from = this.rand() * 2 * Math.PI, soon = away / (kn * KN);
      const x = b.pos.x + away * Math.sin(from), z = b.pos.z - away * Math.cos(from);
      const miss = (this.rand() * 2 - 1) * 110;
      const X = b.pos.x + b.vel.x * soon + miss * Math.cos(from), Z = b.pos.z + b.vel.z * soon + miss * Math.sin(from);
      const heading = Math.atan2(X - x, z - Z), far = Math.hypot(X - x, Z - z);
      let clear = true;
      for (let d = 0; d < far + 300 && clear; d += 60) clear = deep(x + d * Math.sin(heading), z - d * Math.cos(heading));
      if (!clear) continue;
      this.ships.push({ kind, x, z, heading, kn, long, wide, horn: 0 });
      return;
    }
  }

  private touch(s: Vessel, b: Boat, env: Env) {
    const sin = Math.sin(s.heading), cos = Math.cos(s.heading), half = b.design.spec.beam / 2;
    for (const at of [0.46, 0, -0.46]) {
      const dx = b.pos.x + b.f.x * at * b.design.spec.length - s.x, dz = b.pos.z + b.f.z * at * b.design.spec.length - s.z;
      const along = dx * sin - dz * cos, across = dx * cos + dz * sin;
      const inX = s.long / 2 + 0.5 - Math.abs(along), inZ = s.wide / 2 + half - Math.abs(across);
      if (inX <= 0 || inZ <= 0) continue;
      // Out by the nearest way: over the end or off the side.
      const end = inX < inZ, sign = Math.sign(end ? along : across) || 1;
      const nx = (end ? sin : cos) * sign, nz = (end ? -cos : sin) * sign, depth = Math.min(inX, inZ);
      const vx = s.kn * KN * sin + env.cx, vz = -s.kn * KN * cos + env.cz;
      b.shove(nx, nz, depth, vx, vz, this.bruised > 0 ? null : `Hit by a ${s.kind}`);
      this.bruised = 3;
      return;
    }
  }
}

/** How near a ship will pass if nobody alters course, and in how many seconds. */
export function risk(s: Vessel, b: Boat, env: Env) {
  const x = s.x - b.pos.x, z = s.z - b.pos.z;
  const vx = s.kn * KN * Math.sin(s.heading) + env.cx - b.vel.x, vz = -s.kn * KN * Math.cos(s.heading) + env.cz - b.vel.z;
  const when = -(x * vx + z * vz) / Math.max(0.01, vx * vx + vz * vz), t = Math.max(0, when);
  return { when, near: Math.hypot(x + vx * t, z + vz * t), off: Math.hypot(x, z), side: wrap(Math.atan2(x, -z) - b.heading) };
}
