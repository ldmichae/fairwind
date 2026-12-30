// Other vessels. They hold their course and leave the avoiding to you, except a patrol after contraband. No rendering.
import { Vector3 } from 'three';
import { type Boat, DEG, type Env, KN, wrap } from './sim.ts';
import { PORTS, seabed } from './world.ts';

export type Vessel = { kind: 'ferry' | 'coaster' | 'trawler' | 'patrol' | 'barge' | 'yacht'; x: number; z: number; heading: number; kn: number; long: number; wide: number; horn: number; chasing?: boolean; paint?: number };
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
      const hit = contact(s, b, s.kn * KN * Math.sin(s.heading) + env.cx, -s.kn * KN * Math.cos(s.heading) + env.cz, this.bruised > 0 ? null : `Hit by a ${s.kind}`);
      if (hit !== null) this.bruised = 3;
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
  private send(b: Boat, kind: keyof typeof KINDS) {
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

}

/** Half the deck plan of a ship, from stern to stem, as fractions of her half length and half width: much what `ships.ts` draws. */
const PLAN = [-1, -0.5, 0, 0.25, 0.5, 0.7, 0.85, 0.95, 1].map((t) => [t, t < 0 ? 1 - 0.22 * t * t : 1 - t ** 3.2]);
const SHIP = [...PLAN, ...PLAN.toReversed().map(([t, w]) => [t, -w])], BLOCK = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
/** Where along your own boat to look, in her 10 m lines. */
const STATIONS = [-4.8, -3.2, -1.6, 0, 1.6, 3.2, 4.8];
const spot = new Vector3();

/** Push the boat clear of a hull moving at (vx, vz), or of a plain block if it has no `kind`. Returns how fast they met, m/s, or null if they are not touching. */
export function contact(s: Pick<Vessel, 'x' | 'z' | 'heading' | 'long' | 'wide'> & { kind?: Vessel['kind'] }, b: Boat, vx: number, vz: number, what: string | null) {
  const sin = Math.sin(s.heading), cos = Math.cos(s.heading), L = s.long / 2, W = s.wide / 2, plan = s.kind ? SHIP : BLOCK;
  let deepest = 0, na = 0, nc = 0;
  for (const x of STATIONS) {
    const r = b.design.halfBeam(x), end = b.design.spec.length / 2 - r; // no further than the hull goes
    b.arm(Math.min(end, Math.max(-end, x * b.design.long)), 0, 0, spot).add(b.pos);
    const dx = spot.x - s.x, dz = spot.z - s.z, along = dx * sin - dz * cos, across = dx * cos + dz * sin;
    if (Math.abs(along) > L + r || Math.abs(across) > W + r) continue;
    // The nearest point of her side, and whether we are already inside it
    let least = Infinity, pa = 0, pc = 0, inside = false;
    plan.forEach(([t, w], i) => {
      const [t2, w2] = plan[(i + 1) % plan.length], a1 = t * L, c1 = w * W, ea = t2 * L - a1, ec = w2 * W - c1;
      const k = Math.min(1, Math.max(0, ((along - a1) * ea + (across - c1) * ec) / (ea * ea + ec * ec || 1)));
      const a = along - a1 - k * ea, c = across - c1 - k * ec, d = Math.hypot(a, c);
      if (d < least) { least = d; pa = a; pc = c; }
      if (c1 > across !== c1 + ec > across && along < a1 + (ea * (across - c1)) / ec) inside = !inside;
    });
    const depth = inside ? r + least : r - least;
    if (depth <= deepest) continue;
    deepest = depth;
    const out = (inside ? -1 : 1) / (least || 1);
    na = least ? pa * out : 0;
    nc = least ? pc * out : 1;
  }
  return deepest ? b.shove(na * sin + nc * cos, nc * sin - na * cos, deepest, vx, vz, what) : null;
}

/** How near a ship will pass if nobody alters course, and in how many seconds. */
export function risk(s: Vessel, b: Boat, env: Env) {
  const x = s.x - b.pos.x, z = s.z - b.pos.z;
  const vx = s.kn * KN * Math.sin(s.heading) + env.cx - b.vel.x, vz = -s.kn * KN * Math.cos(s.heading) + env.cz - b.vel.z;
  const when = -(x * vx + z * vz) / Math.max(0.01, vx * vx + vz * vz), t = Math.max(0, when);
  return { when, near: Math.hypot(x + vx * t, z + vz * t), off: Math.hypot(x, z), side: wrap(Math.atan2(x, -z) - b.heading) };
}
