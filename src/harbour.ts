// The shipping yard off each quay: moored craft scattered from shore to shore, a winding way in, and working boats that cross it. No rendering.
import { dice } from './almanac.ts';
import { type Boat, DEG, KN } from './sim.ts';
import { type Vessel, contact } from './traffic.ts';
import { MARKS, PORTS, type Port, seabed } from './world.ts';

const INNER = 92, OUTER = 225; // m from the berth, all the way round, so there is no slipping in along the shore
export const CLEAR = 15; // m kept free to each side of the way in
const SWING = 6; // m, half the width of a working boat's long thin loop
/** Biggest first, so the small ones fill in round them and lie closest to the shore. */
const MOORED = [
  { kind: 'coaster', long: 36, wide: 9, tries: 60, depth: 3 },
  { kind: 'barge', long: 24, wide: 7, tries: 120, depth: 2 },
  { kind: 'trawler', long: 18, wide: 6, tries: 250, depth: 2 },
  { kind: 'yacht', long: 10, wide: 3.2, tries: 1500, depth: 1 },
] as const;

/** What you hit, and what it costs. */
export type Bump = { what: string; fine: number };
type Spot = { x: number; z: number };
type Lane = { out: number; tilt: number; reach: number; phase: number };

export class Harbour {
  craft: Vessel[] = []; // at the nearest port only. shortcut: they appear when you pass halfway, draw every port if that shows
  way: Spot[] = []; // the clear way, from the berth out
  private lanes: Lane[] = [];
  private seed: number;
  private port?: Port;
  private time = 0;
  private bruised = 0; // seconds before another touch counts as another collision

  constructor(seed: number) { this.seed = seed; }

  update(dt: number, b: Boat): Bump | null {
    const off = (p: Port) => Math.hypot(p.x - b.pos.x, p.z - b.pos.z);
    const p = PORTS.reduce((a, q) => (off(q) < off(a) ? q : a));
    if (p !== this.port) {
      this.port = p;
      this.lay(p, dice(this.seed + PORTS.indexOf(p)));
    }
    this.time += dt;
    this.bruised -= dt;
    this.lanes.forEach((lane, i) => {
      const a = lane.phase + (this.time * 3 * KN) / lane.reach, at = loop(p, lane, a), next = loop(p, lane, a + 0.01);
      const vx = (next.x - at.x) / 0.01, vz = (next.z - at.z) / 0.01; // a radian
      Object.assign(this.craft[i], at, { heading: Math.atan2(vx, -vz), kn: (Math.hypot(vx, vz) * 3) / lane.reach });
    });
    if (b.sunk || off(p) > 500) return null;

    const quay: Pick<Vessel, 'x' | 'z' | 'heading' | 'long' | 'wide'> & Partial<Vessel> = { ...place(p, -80, 0), heading: p.out + 90 * DEG, long: 60, wide: 10 };
    let bump: Bump | null = null;
    for (const s of [...this.craft, quay]) {
      if (Math.abs(s.x - b.pos.x) > 45 || Math.abs(s.z - b.pos.z) > 45) continue;
      const kn = s.kn ?? 0, name = s.kind ? `a ${kn ? 'working' : 'moored'} ${s.kind}` : 'the quay';
      const speed = contact(s, b, kn * KN * Math.sin(s.heading), -kn * KN * Math.cos(s.heading), this.bruised > 0 ? null : kn ? `Hit by ${name}` : `Ran into ${name}`);
      if (speed === null) continue;
      if (this.bruised <= 0) bump = { what: name, fine: 20 + 5 * Math.round((2 * speed) / KN) };
      this.bruised = 3;
    }
    return bump;
  }

  private lay(p: Port, rand: () => number) {
    const spread = () => rand() * 2 - 1;
    // The way in wanders, but stays in the dredged channel.
    let side = spread() * 50;
    this.way = [place(p, 0, 0)];
    for (let out = INNER - 7; out <= OUTER + 30; out += 34) {
      this.way.push(place(p, out, side));
      side = Math.max(-60, Math.min(60, side + spread() * 45));
    }
    this.lanes = [135, 200].map((out) => ({ out: out + spread() * 8, tilt: spread() * 12 * DEG, reach: 45 + rand() * 25, phase: rand() * 6 }));
    this.craft = this.lanes.map(() => ({ kind: 'trawler', x: 0, z: 0, heading: 0, kn: 3, long: 14, wide: 5, horn: 0, paint: Math.floor(rand() * 4) }));

    // Everything to keep clear of, as circles: the way in, the working boats, the buoys, then each ship as it is laid.
    const taken: (Spot & { r: number })[] = [];
    this.way.slice(1).forEach((q, i) => { for (let s = 0; s < 1; s += 0.1) taken.push({ x: this.way[i].x + (q.x - this.way[i].x) * s, z: this.way[i].z + (q.z - this.way[i].z) * s, r: CLEAR }); });
    for (const lane of this.lanes) for (let a = 0; a < 2 * Math.PI; a += 0.1) taken.push({ ...loop(p, lane, a), r: 5 });
    for (const m of MARKS) if (Math.hypot(m.x - p.x, m.z - p.z) < 400) taken.push({ x: m.x, z: m.z, r: 3 });
    const lie = rand() * 2 * Math.PI; // most of them lie to the same wind
    for (const { kind, long: L, wide: W, tries, depth } of MOORED) for (let n = 0; n < tries; n++) {
      const size = 0.85 + rand() * 0.3, long = L * size, wide = W * size, gap = 3 + rand() * 5;
      const r = Math.sqrt(INNER ** 2 + rand() * (OUTER ** 2 - INNER ** 2)) + long / 2, a = rand() * 2 * Math.PI;
      const out = r * Math.cos(a), across = r * Math.sin(a), { x, z } = place(p, out, across);
      const heading = rand() < 0.3 ? rand() * 2 * Math.PI : lie + spread() * 30 * DEG;
      if (out < -60 && Math.abs(across) < 34 + long / 2) continue; // the quay
      const hull: typeof taken = [], half = (long - wide) / 2, beads = Math.ceil(long / wide);
      for (let i = 0; i <= beads; i++) {
        const d = -half + (2 * half * i) / beads;
        hull.push({ x: x + d * Math.sin(heading), z: z - d * Math.cos(heading), r: wide / 2 });
      }
      if (hull.some((h) => seabed.ground(h.x, h.z) > -depth || taken.some((t) => Math.hypot(t.x - h.x, t.z - h.z) < t.r + h.r + (t.r === CLEAR ? 0 : gap)))) continue;
      taken.push(...hull);
      this.craft.push({ kind, x, z, heading, kn: 0, long, wide, horn: 0, paint: Math.floor(rand() * 4) });
    }
  }
}

/** A point so far out from the berth and so far to the side. */
const place = (p: Port, out: number, side: number) => ({ x: p.x + p.ux * out - p.uz * side, z: p.z + p.uz * out + p.ux * side });
const loop = (p: Port, l: Lane, a: number) => {
  const along = l.reach * Math.cos(a), over = SWING * Math.sin(a), sin = Math.sin(l.tilt), cos = Math.cos(l.tilt);
  return place(p, l.out + over * cos + along * sin, along * cos - over * sin);
};
