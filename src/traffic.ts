// Other vessels. They hold their course and leave the avoiding to you, except a patrol after contraband. No rendering.
import { type Boat, DEG, type Env, KN, wrap } from './sim.ts';
import { PORTS, seabed } from './world.ts';

export type Vessel = { kind: 'ferry' | 'coaster' | 'trawler' | 'patrol'; x: number; z: number; heading: number; kn: number; long: number; wide: number; horn: number; chasing?: boolean };
const KINDS = {
  ferry: { kn: 13, long: 44, wide: 11 },
  coaster: { kn: 9, long: 60, wide: 10 },
  trawler: { kn: 4, long: 18, wide: 6 },
  patrol: { kn: 9, long: 16, wide: 5 },
};
/** The patrol: how far it sees on a clear day (m), its speed in a chase (kn), how close it must get (m), and how many seconds it takes to notice you, lose you, stop you and tire of the chase. */
const PATROL = { sight: 800, kn: 11, near: 80, notice: 20, lose: 45, stop: 5, patience: 240 };
const deep = (x: number, z: number) => seabed.ground(x, z) < -7;

export class Traffic {
  ships: Vessel[] = [];
  horns = 0; // blasts so far, for whoever makes the noise
  caught = false;
  private rand: () => number;
  private next: number;
  private patrolAt: number;
  private seen = 0; // seconds the patrol has had you in view, out of view, and within reach
  private unseen = 0;
  private beside = 0;
  private chased = 0;
  private bruised = 0; // seconds before another touch counts as another collision

  constructor(rand: () => number) {
    this.rand = rand;
    this.next = 60 + rand() * 90;
    this.patrolAt = 150 + rand() * 300;
  }

  get chase() { return this.ships.some((s) => s.chasing); }

  /** `contraband`: whether a patrol has any reason to stop you. */
  update(dt: number, t: number, b: Boat, env: Env, contraband = false) {
    const room = () => this.ships.length < 3 && PORTS.every((p) => Math.hypot(p.x - b.pos.x, p.z - b.pos.z) > 500);
    if (t > this.next && !b.sunk) {
      this.next = t + 130 + this.rand() * 150;
      if (room()) this.send(b, (['ferry', 'coaster', 'trawler'] as const)[Math.floor(this.rand() * 3)]);
    }
    if (this.ships.some((s) => s.kind === 'patrol')) this.patrolAt = t + 200;
    else if (t > this.patrolAt && !b.sunk) {
      this.patrolAt = t + 15; // if there is no room for it here, try again further on
      this.seen = this.unseen = this.chased = 0;
      if (room()) this.send(b, 'patrol');
    }
    this.bruised -= dt;
    this.ships = this.ships.filter((s) => {
      if (s.kind === 'patrol' && contraband) this.hunt(s, dt, b, env);
      const off = Math.hypot(s.x - b.pos.x, s.z - b.pos.z), far = s.chasing ? Math.min(320, off) : 320; // no need to look past you
      // Edge round the shallows
      const ahead = (turn: number) => {
        for (let d = s.chasing ? 20 : 80; d <= far; d += 60) if (!deep(s.x + d * Math.sin(s.heading + turn), s.z - d * Math.cos(s.heading + turn))) return false;
        return true;
      };
      if (!ahead(0)) s.heading += (ahead(40 * DEG) || !ahead(-40 * DEG) ? 1 : -1) * (s.chasing ? 12 : 5) * DEG * dt;
      else if (s.chasing && this.unseen === 0) {
        const turn = wrap(Math.atan2(b.pos.x - s.x, s.z - b.pos.z) - s.heading);
        s.heading += Math.sign(turn) * Math.min(Math.abs(turn), 12 * DEG * dt);
      }
      // It eases off alongside instead of ramming you, and stops short of water it cannot float in.
      if (s.chasing) s.kn = !deep(s.x + 20 * Math.sin(s.heading), s.z - 20 * Math.cos(s.heading)) ? 0 : off < 150 ? Math.min(PATROL.kn, b.vel.length() / KN + 1) : PATROL.kn;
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

  /** See whether the patrol has you in view, and what that leads to. */
  private hunt(s: Vessel, dt: number, b: Boat, env: Env) {
    const dx = b.pos.x - s.x, dz = b.pos.z - s.z, off = Math.hypot(dx, dz);
    let sees = off < PATROL.sight * (1 - 0.75 * env.dark * (1 - 0.6 * env.moonlit)) * (1 - 0.8 * env.murk);
    for (let d = 60; sees && d < off; d += 60) sees = seabed.ground(s.x + (dx * d) / off, s.z + (dz * d) / off) < 3;
    this.unseen = sees ? 0 : this.unseen + dt;
    if (sees) this.seen += dt;
    if (s.chasing) this.chased += dt;
    const tired = this.chased > PATROL.patience;
    if (this.unseen > PATROL.lose || tired) {
      this.seen = 0;
      s.chasing = false;
      s.kn = KINDS.patrol.kn;
    } else if (this.seen > PATROL.notice && !s.chasing) {
      this.chased = 0;
      s.chasing = true;
      this.horns++;
    }
    this.beside = s.chasing && off < PATROL.near ? this.beside + dt : 0;
    this.caught ||= this.beside > PATROL.stop;
  }

  /** One that will pass close to where you are heading, coming out of the distance. */
  private send(b: Boat, kind: Vessel['kind']) {
    const { kn, long, wide } = KINDS[kind];
    for (let n = 0; n < 30; n++) {
      const away = (kind === 'trawler' ? 700 : 1700) + this.rand() * 400, from = this.rand() * 2 * Math.PI, soon = away / (kn * KN);
      const x = b.pos.x + away * Math.sin(from), z = b.pos.z - away * Math.cos(from);
      const miss = (this.rand() * 2 - 1) * (kind === 'patrol' ? 700 : 110);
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
