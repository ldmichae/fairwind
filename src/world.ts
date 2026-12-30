// The map: islands, rocks, harbours and the buoys that mark them. No rendering.
import { dice } from './almanac.ts';
import type { Seabed } from './sim.ts';

/** Where the career is kept. Read here too, because the map has to exist before anything else does. */
export const SAVE = 'fairwind-career';
export const WORLDS = 999; // all of these have been checked: every port can be reached
/** Which world this is: 0 is the one drawn by hand, and the rest are made up from their number. Changing how they are made changes the map under saved careers. */
export const SEED: number = (() => {
  try {
    const { world } = JSON.parse(localStorage.getItem(SAVE)!);
    return Number.isInteger(world) && world > 0 && world <= WORLDS ? world : 0;
  } catch { return 0; }
})();
export const WORLD = SEED ? { x0: -2000, z0: -2000, cell: 10, nx: 1360, nz: 1600 } : { x0: -1700, z0: -5900, cell: 10, nx: 920, nz: 1040 };
const { x0, z0, cell, nx, nz } = WORLD;
const DEEP = -38;

/** Sandbanks. `top` is the height of the crest and `uneven` how much it varies, which is what leaves the gaps. */
export let BANKS = [
  { name: 'Merrow Sand', x: 2250, z: 1150, long: 1000, wide: 190, lies: 35, top: -1.6, uneven: 7 },
  { name: 'The Long Sand', x: 3250, z: 850, long: 1700, wide: 210, lies: 20, top: -1.4, uneven: 8 },
  { name: 'Gannet Flats', x: 2650, z: -2950, long: 1100, wide: 330, lies: 75, top: -2.4, uneven: 6 },
  { name: 'Skar Ridge', x: 2350, z: -1650, long: 1300, wide: 170, lies: 60, top: -1.8, uneven: 8 },
  { name: 'Eastry Knolls', x: 4150, z: 1450, long: 900, wide: 240, lies: 340, top: -1.8, uneven: 9 },
  { name: 'Aldric Spit', x: 2850, z: 2150, long: 1000, wide: 180, lies: 60, top: -1.2, uneven: 6 },
];

// Neighbouring cells ask for the same few numbers over and over, and sines are slow. Keeping them halves the time to load.
const kept = new Float64Array(3 << 14).fill(NaN);
/** 0..1 for a pair of whole numbers. */
function hash(x: number, y: number) {
  const k = 3 * ((x * 131 + y) & 16383);
  if (kept[k] !== x || kept[k + 1] !== y) {
    const s = Math.sin((x + SEED * 17) * 127.1 + y * 311.7) * 43758.5453;
    kept[k] = x;
    kept[k + 1] = y;
    kept[k + 2] = s - Math.floor(s);
  }
  return kept[k + 2];
}
function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y);
  let u = x - i, v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
export const rough = (x: number, y: number) => (noise(x, y) * 4 + noise(x * 2.1, y * 2.1) * 2 + noise(x * 4.3, y * 4.3)) / 7;

let ISLANDS = [
  { x: 0, z: 0, r: 900, h: 110 },
  { x: 4600, z: -1500, r: 1050, h: 190 },
  { x: 1500, z: 950, r: 300, h: 40 },
  { x: 1500, z: -2300, r: 300, h: 45 },
  { x: 1800, z: 2900, r: 520, h: 80 },
  { x: 2300, z: -4300, r: 560, h: 120 },
  { x: 5600, z: 2000, r: 650, h: 90 },
];
/** Arms of land, tapering from inside an island out to a cape. `dx`, `dz` is how far the tip is from the root. */
let CAPES: { x: number; z: number; dx: number; dz: number; r: number; h: number }[] = [];
/** Height at `d` radii from the middle of some land: hills inside the shore, and outside it a beach that falls away or shelves. */
const shape = (d: number, r: number, h: number, x: number, z: number) =>
  d < 1 ? h * (1 - d) ** 0.85 * (0.5 + rough(x / 130, z / 130)) : (1 - d) * r * (0.04 + 0.11 * noise(x / 420 + 7, z / 420));
function land(x: number, z: number) {
  // Hills and hollows on the sea floor, flattening out to deep water at the edges of the map
  const edge = Math.min(x - x0, z - z0, x0 + nx * cell - x, z0 + nz * cell - z);
  let h = DEEP + 30 * noise(x / 330 + 40, z / 330) * Math.min(1, Math.max(0, edge / 900));
  for (const i of ISLANDS) {
    const dx = x - i.x, dz = z - i.z;
    if (dx * dx + dz * dz > (i.r * 2.6) ** 2) continue;
    const dist = Math.hypot(dx, dz);
    const d = dist / i.r + (rough(x / 380, z / 380) - 0.5) * 0.9;
    h = Math.max(h, shape(d, i.r, i.h, x, z));
  }
  for (const c of CAPES) {
    const t = Math.min(1, Math.max(0, ((x - c.x) * c.dx + (z - c.z) * c.dz) / (c.dx * c.dx + c.dz * c.dz)));
    const ox = x - c.x - c.dx * t, oz = z - c.z - c.dz * t, r = c.r * (1 - 0.6 * t);
    if (ox * ox + oz * oz > (r * 2.6) ** 2) continue;
    h = Math.max(h, shape(Math.hypot(ox, oz) / r + (rough(x / 380, z / 380) - 0.5) * 0.9, r, c.h * (1 - 0.6 * t), x, z));
  }
  for (const b of BANKS) {
    const dx = x - b.x, dz = z - b.z;
    if (dx * dx + dz * dz > b.long * b.long + b.wide * b.wide) continue;
    const a = (b.lies * Math.PI) / 180;
    const u = dx * Math.sin(a) - dz * Math.cos(a), v = dx * Math.cos(a) + dz * Math.sin(a);
    const q = (2 * u / b.long) ** 2 + (2 * v / b.wide) ** 2;
    if (q < 4) h = Math.max(h, Math.min(0.5, b.top + (noise(u / 170 + b.x, b.z) - 0.5) * b.uneven) - 10 * q);
  }
  return h;
}

export type Port = {
  name: string;
  x: number; z: number; // centre of the berth
  out: number; // compass heading from the berth to open water
  ux: number; uz: number; // the same as a unit vector
};
export const BERTH = 80; // m, radius that counts as arrived
const BASIN = 85, CHANNEL = 330;

function port(name: string, island: { x: number; z: number }, out: number): Port {
  const ux = Math.sin(out), uz = -Math.cos(out);
  let d = 0;
  while (land(island.x + ux * d, island.z + uz * d) > 0) d += 5;
  return { name, x: island.x + ux * (d + 25), z: island.z + uz * (d + 25), out, ux, uz };
}
const deg = Math.PI / 180;
export let PORTS: readonly Port[] = SEED ? [] : [
  port('Port Merrow', ISLANDS[0], 95 * deg), port('Skarhaven', ISLANDS[1], 262 * deg), port('St. Aldric', ISLANDS[4], 20 * deg),
  port('Gannet Sound', ISLANDS[5], 150 * deg), port('Eastry', ISLANDS[6], 285 * deg),
];

const REEF_KINDS = [
  {
    rocks: [[-200, -190, 42, 5], [-100, -90, 34, -0.9], [0, 0, 46, 7], [90, 100, 36, 3], [180, -40, 34, -1.1], [60, -130, 40, 4]],
    buoys: [[0, -350], [30, 260], [-330, -240], [330, -10]],
  },
  {
    rocks: [[0, 0, 60, 9], [110, 60, 34, -0.8], [-90, 70, 36, 2]],
    buoys: [[0, -200], [-230, 80], [250, 80], [10, 230]],
  },
];
/** Rocks between the ports. Those with a negative height never break the surface. Offsets are from the reef's centre. */
export let REEFS: { name: string; x: number; z: number; rocks: number[][]; buoys: number[][] }[] = SEED ? [] : [
  {
    name: 'The Combs', // across the direct line from Port Merrow to Skarhaven
    x: (PORTS[0].x + PORTS[1].x) / 2, z: (PORTS[0].z + PORTS[1].z) / 2,
    ...REEF_KINDS[0],
  },
  {
    name: 'The Sow', // and from Skarhaven to Eastry
    x: (PORTS[1].x + PORTS[4].x) / 2, z: (PORTS[1].z + PORTS[4].z) / 2,
    ...REEF_KINDS[1],
  },
  // Lone rocks that nobody has marked. Only the chart will tell you.
  { name: 'The Widow', x: 1450, z: -1150, rocks: [[0, 0, 40, -0.6]], buoys: [] },
  { name: 'Old Harry', x: 2150, z: 250, rocks: [[0, 0, 38, -0.8]], buoys: [] },
  { name: 'The Teeth', x: 3650, z: -2700, rocks: [[0, 0, 36, -0.5], [120, 60, 30, 1.5]], buoys: [] },
  { name: 'Preacher', x: 3500, z: 1900, rocks: [[0, 0, 40, -0.7]], buoys: [] },
];

const PORT_NAMES = ['Port Merrow', 'Skarhaven', 'St. Aldric', 'Gannet Sound', 'Eastry', 'Whinmouth', 'Tern Quay', 'Holmwick', 'St. Brannoc', 'Port Ansel', 'Curlew Bay', 'Ravensey', 'Thornholm', 'Oxwich', 'Marram', 'Dunlin Harbour', 'Selkie Point', 'Port Isolde'];
const REEF_NAMES = ['The Combs', 'The Sow', 'The Harrow', 'The Sisters', 'The Anvils', 'Hob and Son', 'The Drovers', 'The Pews'];
const ROCK_NAMES = ['The Widow', 'Old Harry', 'The Tooth', 'Preacher', 'The Bailiff', 'Black Meg', 'The Nun', 'Tinker', 'The Miller', 'Long Tom', 'The Clerk', 'Cold Annie'];
const BANK_NAMES = ['Merrow Sand', 'The Long Sand', 'Gannet Flats', 'Skar Ridge', 'Eastry Knolls', 'Aldric Spit', 'The Shingles', 'Cockle Bank', 'The Saddle', 'Plover Sand', 'Middle Ground', 'The Rib', 'Whiting Bank', 'Outer Flats', 'The Swale'];
const TOWNS = 12;
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** The capes as circles, near enough for keeping clear of them and for sheltering behind them. */
const capeRounds = () => CAPES.flatMap((c) => [0.6, 1].map((t) => ({ x: c.x + c.dx * t, z: c.z + c.dz * t, r: c.r * (1 - 0.6 * t) })));

/** Make up a world, or return false if these dice will not give a good one. */
function invent(rand: () => number) {
  const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
  const shuffled = (names: string[]) => names.map((n) => [rand(), n] as const).sort((a, b) => a[0] - b[0]).map((n) => n[1]);
  const wide = nx * cell + 2 * x0, tall = nz * cell + 2 * z0; // land keeps this far from the edges as the corner is from 0, 0
  const spot = () => ({ x: between(0, wide), z: between(0, tall) });
  const gap = (p: { x: number; z: number }, r: number, but?: object) => Math.min(...[...ISLANDS, ...capeRounds()].filter((i) => i !== but).map((i) => apart(i, p) - 1.25 * (i.r + r)));
  /** Up to `n` random spots that will do. */
  const scatter = (n: number, ok: (p: { x: number; z: number }) => boolean) => {
    const found: { x: number; z: number }[] = [];
    for (let t = 0; t < 600 && found.length < n; t++) { const p = spot(); if (ok(p) && found.every((q) => apart(p, q) > 900)) found.push(p); }
    return found;
  };

  ISLANDS = [];
  CAPES = [];
  for (let t = 0; ISLANDS.length < TOWNS; t++) {
    if (t > 600) return false;
    const r = between(480, 950), p = spot();
    if (gap(p, r) > 700) ISLANDS.push({ ...p, r, h: r * between(0.12, 0.2) });
  }
  const towns = [...ISLANDS];
  // About half have a peninsula, and half of those bend round at the end into a hook.
  for (const i of towns) if (rand() < 0.5) for (let t = 0; t < 20; t++) {
    const way = between(0, 360) * deg, long = i.r * between(1.4, 2), r = i.r * between(0.38, 0.65), hook = rand() < 0.5 ? (rand() < 0.5 ? -1 : 1) * between(45, 80) * deg : 0;
    const arm = { x: i.x, z: i.z, dx: long * Math.sin(way), dz: long * Math.cos(way), r, h: i.h * between(0.35, 0.65) }, arms = [arm];
    if (hook) arms.push({ x: i.x + arm.dx, z: i.z + arm.dz, dx: 0.45 * long * Math.sin(way + hook), dz: 0.45 * long * Math.cos(way + hook), r: r * 0.45, h: arm.h * 0.45 });
    // Keep it off the edges of the map, and leave a wide way past to the next island.
    if (arms.every((a) => { const x = a.x + a.dx, z = a.z + a.dz; return x > 0 && z > 0 && x < wide && z < tall && gap({ x, z }, a.r, i) > 500; })) { CAPES.push(...arms); break; }
  }
  for (const p of scatter(5, (p) => gap(p, 300) > 300)) ISLANDS.push({ ...p, r: 300, h: 42 });
  const banks = shuffled(BANK_NAMES);
  BANKS = scatter(14, (p) => gap(p, 100) > 350).map((p, i) => ({
    name: banks[i], ...p, long: between(900, 1700), wide: between(170, 330), lies: between(0, 360), top: between(-2.4, -1.2), uneven: between(6, 9),
  }));

  const names = shuffled(PORT_NAMES), ports: Port[] = [];
  for (const [n, island] of towns.entries()) {
    // Face each town a way that is clear out to sea, and neither too near nor too far from the others.
    for (let t = 0; t < 60 && !ports[n]; t++) {
      const p = port(names[n], island, between(0, 360) * deg);
      let clear = ports.every((q) => apart(p, q) > 1.2 * 1852);
      for (let d = 250; clear && d <= 900; d += 25) for (const s of [-80, 0, 80]) clear &&= land(p.x + p.ux * d - p.uz * s, p.z + p.uz * d + p.ux * s) < -6;
      if (clear) ports.push(p);
    }
    if (!ports[n]) return false;
  }
  const joined = new Set([ports[0]]);
  for (const p of joined) for (const q of ports) if (apart(p, q) < 2.5 * 1852) joined.add(q);
  if (joined.size < TOWNS) return false;
  PORTS = ports;

  // Reefs across the way from one port to the next, then lone rocks that nobody has marked.
  const reefs = shuffled(REEF_NAMES), rocks = shuffled(ROCK_NAMES), away = (p: { x: number; z: number }) => ports.every((q) => apart(p, q) > 900);
  REEFS = [];
  for (const p of ports) {
    const q = ports.filter((o) => o !== p).reduce((a, o) => (apart(o, p) < apart(a, p) ? o : a)), mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }, { rocks: set, buoys } = REEF_KINDS[REEFS.length % 2];
    if (REEFS.length < 6 && away(mid) && REEFS.every((f) => apart(f, mid) > 900) && buoys.every(([x, z]) => land(mid.x + x, mid.z + z) < -5)) REEFS.push({ name: reefs[REEFS.length], ...mid, rocks: set, buoys });
  }
  const marked = [...REEFS];
  for (const [i, p] of scatter(9, (p) => away(p) && land(p.x, p.z) < -10 && marked.every((f) => apart(f, p) > 700)).entries()) REEFS.push({ name: rocks[i], ...p, rocks: [[0, 0, 40, -0.7]], buoys: [] });
  return true;
}
if (SEED) for (let t = 0; !invent(dice(SEED * 1009 + t)); t++) if (t > 500) throw new Error(`No world ${SEED}`);

export const REEF = REEFS.flatMap((f) => f.rocks.map(([x, z, r, h]) => ({ x: f.x + x, z: f.z + z, r, h })));

/** Distance from the dredged line that runs from the berth out to sea. */
function offChannel(p: Port, x: number, z: number) {
  const along = Math.min(CHANNEL, Math.max(0, (x - p.x) * p.ux + (z - p.z) * p.uz));
  return Math.hypot(x - p.x - p.ux * along, z - p.z - p.uz * along);
}

const smooth = (lo: number, hi: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

export const HEIGHT = new Float32Array(nx * nz);
/** The way to the open ocean, where the swell comes from. The islands stop some of it. */
export const OCEAN = 225 * deg;
/** How much smaller the swell is right behind an island, which leaves about what the same wind raises between the islands. */
export const LEE = 0.5;
const SHELTER = [...ISLANDS, ...capeRounds()];
const OX = Math.sin(OCEAN), OZ = Math.cos(OCEAN);
function lee(x: number, z: number) {
  let most = 0;
  for (const i of SHELTER) {
    const dx = x - i.x, dz = z - i.z;
    const behind = -dx * OX + dz * OZ, aside = Math.abs(dx * OZ + dz * OX);
    if (behind > 0 && behind < 6 * i.r && aside < 1.2 * i.r) most = Math.max(most, (1 - smooth(0.6 * i.r, 1.2 * i.r, aside)) * (1 - smooth(2 * i.r, 6 * i.r, behind)));
  }
  return most;
}
/** Four bytes a cell, shared with the ocean shader: wave shelter, depth / 25 m, and shelter from the ocean swell. The last is spare. */
export const SEA_MAP = new Uint8Array(nx * nz * 4);
/** Every cell within `r` metres each way. */
function near(p: { x: number; z: number }, r: number, each: (n: number, x: number, z: number) => void) {
  const lo = (v: number) => Math.max(0, Math.ceil((v - r) / cell)), hi = (v: number, n: number) => Math.min(n - 1, Math.floor((v + r) / cell));
  for (let j = lo(p.z - z0); j <= hi(p.z - z0, nz); j++) for (let i = lo(p.x - x0); i <= hi(p.x - x0, nx); i++) each(j * nx + i, x0 + i * cell, z0 + j * cell);
}
for (let j = 0, n = 0; j < nz; j++) for (let i = 0; i < nx; i++, n++) HEIGHT[n] = land(x0 + i * cell, z0 + j * cell);
// Rocks reach out to where they are as low as the sea floor can be, and dredging to where it would be above the highest hill.
for (const r of REEF) near(r, ((r.h - DEEP) * r.r * 1.6) / (r.h + 14), (n, x, z) => { HEIGHT[n] = Math.max(HEIGHT[n], r.h - ((r.h + 14) * Math.hypot(x - r.x, z - r.z)) / (r.r * 1.6)); });
const calm = new Float64Array(nx * nz).fill(1);
for (const p of PORTS) near(p, 1200, (n, x, z) => {
  HEIGHT[n] = Math.min(HEIGHT[n], -7 + Math.max(0, offChannel(p, x, z) - BASIN) * 0.35);
  calm[n] = Math.min(calm[n], 0.25 + 0.75 * smooth(150, 700, Math.hypot(x - p.x, z - p.z)));
});
for (let j = 0, n = 0; j < nz; j++) for (let i = 0; i < nx; i++, n++) {
  const h = HEIGHT[n];
  SEA_MAP[4 * n] = Math.round(255 * calm[n] * smooth(0, 9, -h));
  SEA_MAP[4 * n + 1] = Math.round(Math.min(1, Math.max(0, -h / 25)) * 255);
  SEA_MAP[4 * n + 2] = Math.round(255 * lee(x0 + i * cell, z0 + j * cell));
}

/** Bilinear lookup, clamped at the edges, which are all open water. */
function sample(a: Float32Array | Uint8Array, stride: number, x: number, z: number, at = 0) {
  const u = Math.min(nx - 1.001, Math.max(0, (x - x0) / cell)), v = Math.min(nz - 1.001, Math.max(0, (z - z0) / cell));
  const i = Math.floor(u), j = Math.floor(v), n = (j * nx + i) * stride + at, s = u - i, t = v - j;
  return (a[n] * (1 - s) + a[n + stride] * s) * (1 - t) + (a[n + nx * stride] * (1 - s) + a[n + (nx + 1) * stride] * s) * t;
}
const SET = { x: Math.sin(70 * deg), z: -Math.cos(70 * deg) }; // which way the flood runs
export const seabed: Seabed = {
  rocky: (x, z) => REEF.some((r) => Math.hypot(x - r.x, z - r.z) < r.r * 2),
  ground: (x, z) => sample(HEIGHT, 1, x, z),
  shelter: (x, z, swell = 0) => (sample(SEA_MAP, 4, x, z) / 255) * (swell ? 1 - (LEE * swell * sample(SEA_MAP, 4, x, z, 2)) / 255 : 1),
  // Ideal flow past round islands: slack at each end, up to twice as fast round the headlands.
  stream(x, z, out) {
    let sx = SET.x, sz = SET.z;
    for (const i of ISLANDS) {
      const dx = x - i.x, dz = z - i.z, d2 = Math.max(i.r * i.r, dx * dx + dz * dz), k = (i.r * i.r) / d2;
      const along = (2 * (SET.x * dx + SET.z * dz)) / d2;
      sx -= k * (along * dx - SET.x);
      sz -= k * (along * dz - SET.z);
    }
    const calm = this.shelter(x, z);
    out.x = sx * calm;
    out.z = sz * calm;
    return out;
  },
};

/** What the lighthouse at port `i` shows. More than five flashes are too many to count. */
export const lightOf = (i: number) => ({ flashes: (i % 5) + 1, colour: (['white', 'red', 'green'] as const)[Math.floor(i / 5)] });

const SIGHT = 1.5 * 1852; // m, as far as you can make out a harbour well enough to chart it
/** Whether the lighthouse at `b` shows over the land from just off the berth at `a`, on a clear day. */
export function inSight(a: Port, b: Port) {
  const x = a.x + a.ux * 300, z = a.z + a.uz * 300, dx = b.x - x, dz = b.z - z, d = Math.hypot(dx, dz);
  if (d > SIGHT) return false;
  for (let s = 20; s < d - 150; s += 20) if (seabed.ground(x + (dx * s) / d, z + (dz * s) / d) > 3 + (27 * s) / d) return false; // from your eye up to the lamp
  return true;
}
/** How far to each side of the line between two ports you know the chart is drawn, m. Enough to go round what lies in the way, but for a rare long detour in a made-up world. */
export const SURVEYED = 1500;

export type Mark = { x: number; z: number; kind: 'red' | 'green' | 'danger' | 'berth' };
export const MARKS: Mark[] = REEFS.flatMap((f) => f.buoys.map(([x, z]) => ({ x: f.x + x, z: f.z + z, kind: 'danger' as const })));
for (const p of PORTS) {
  // Coming in from sea: red to port, green to starboard.
  for (const d of [160, 330]) {
    MARKS.push({ x: p.x + p.ux * d - p.uz * 75, z: p.z + p.uz * d + p.ux * 75, kind: 'red' });
    MARKS.push({ x: p.x + p.ux * d + p.uz * 75, z: p.z + p.uz * d - p.ux * 75, kind: 'green' });
  }
  for (const s of [-1, 1]) MARKS.push({ x: p.x + p.ux * 35 - p.uz * 48 * s, z: p.z + p.uz * 35 + p.ux * 48 * s, kind: 'berth' });
}
