// The map: islands, rocks, five harbours and the buoys that mark them. No rendering.
import type { Seabed } from './sim.ts';

export const WORLD = { x0: -1700, z0: -5900, cell: 10, nx: 920, nz: 1040 };
const { x0, z0, cell, nx, nz } = WORLD;
const DEEP = -38;

/** Sandbanks. `top` is the height of the crest and `uneven` how much it varies, which is what leaves the gaps. */
export const BANKS = [
  { name: 'Merrow Sand', x: 2250, z: 1150, long: 1000, wide: 190, lies: 35, top: -1.6, uneven: 7 },
  { name: 'The Long Sand', x: 3250, z: 850, long: 1700, wide: 210, lies: 20, top: -1.4, uneven: 8 },
  { name: 'Gannet Flats', x: 2650, z: -2950, long: 1100, wide: 330, lies: 75, top: -2.4, uneven: 6 },
  { name: 'Skar Ridge', x: 2350, z: -1650, long: 1300, wide: 170, lies: 60, top: -1.8, uneven: 8 },
  { name: 'Eastry Knolls', x: 4150, z: 1450, long: 900, wide: 240, lies: 340, top: -1.8, uneven: 9 },
  { name: 'Aldric Spit', x: 2850, z: 2150, long: 1000, wide: 180, lies: 60, top: -1.2, uneven: 6 },
];

const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y);
  let u = x - i, v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
export const rough = (x: number, y: number) => (noise(x, y) * 4 + noise(x * 2.1, y * 2.1) * 2 + noise(x * 4.3, y * 4.3)) / 7;

const ISLANDS = [
  { x: 0, z: 0, r: 900, h: 110 },
  { x: 4600, z: -1500, r: 1050, h: 190 },
  { x: 1500, z: 950, r: 300, h: 40 },
  { x: 1500, z: -2300, r: 300, h: 45 },
  { x: 1800, z: 2900, r: 520, h: 80 },
  { x: 2300, z: -4300, r: 560, h: 120 },
  { x: 5600, z: 2000, r: 650, h: 90 },
];
function land(x: number, z: number) {
  // Hills and hollows on the sea floor, flattening out to deep water at the edges of the map
  const edge = Math.min(x - x0, z - z0, x0 + nx * cell - x, z0 + nz * cell - z);
  let h = DEEP + 30 * noise(x / 330 + 40, z / 330) * Math.min(1, Math.max(0, edge / 900));
  for (const i of ISLANDS) {
    const dist = Math.hypot(x - i.x, z - i.z);
    if (dist > i.r * 2.6) continue;
    const d = dist / i.r + (rough(x / 380, z / 380) - 0.5) * 0.9;
    h = Math.max(h, d < 1 ? i.h * (1 - d) ** 0.85 * (0.5 + rough(x / 130, z / 130)) : (1 - d) * i.r * (0.04 + 0.11 * noise(x / 420 + 7, z / 420))); // some shores fall away, others shelve
  }
  for (const b of BANKS) {
    const a = (b.lies * Math.PI) / 180, dx = x - b.x, dz = z - b.z;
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
export const PORTS: readonly Port[] = [
  port('Port Merrow', ISLANDS[0], 95 * deg), port('Skarhaven', ISLANDS[1], 262 * deg), port('St. Aldric', ISLANDS[4], 20 * deg),
  port('Gannet Sound', ISLANDS[5], 150 * deg), port('Eastry', ISLANDS[6], 285 * deg),
];

/** Rocks between the ports. Those with a negative height never break the surface. Offsets are from the reef's centre. */
export const REEFS = [
  {
    name: 'The Combs', // across the direct line from Port Merrow to Skarhaven
    x: (PORTS[0].x + PORTS[1].x) / 2, z: (PORTS[0].z + PORTS[1].z) / 2,
    rocks: [[-200, -190, 42, 5], [-100, -90, 34, -0.9], [0, 0, 46, 7], [90, 100, 36, 3], [180, -40, 34, -1.1], [60, -130, 40, 4]],
    buoys: [[0, -350], [30, 260], [-330, -240], [330, -10]],
  },
  {
    name: 'The Sow', // and from Skarhaven to Eastry
    x: (PORTS[1].x + PORTS[4].x) / 2, z: (PORTS[1].z + PORTS[4].z) / 2,
    rocks: [[0, 0, 60, 9], [110, 60, 34, -0.8], [-90, 70, 36, 2]],
    buoys: [[0, -200], [-230, 80], [250, 80], [10, 230]],
  },
  // Lone rocks that nobody has marked. Only the chart will tell you.
  { name: 'The Widow', x: 1450, z: -1150, rocks: [[0, 0, 40, -0.6]], buoys: [] },
  { name: 'Old Harry', x: 2150, z: 250, rocks: [[0, 0, 38, -0.8]], buoys: [] },
  { name: 'The Teeth', x: 3650, z: -2700, rocks: [[0, 0, 36, -0.5], [120, 60, 30, 1.5]], buoys: [] },
  { name: 'Preacher', x: 3500, z: 1900, rocks: [[0, 0, 40, -0.7]], buoys: [] },
];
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
function lee(x: number, z: number) {
  let most = 0;
  for (const i of ISLANDS) {
    const dx = x - i.x, dz = z - i.z;
    const behind = -dx * Math.sin(OCEAN) + dz * Math.cos(OCEAN), aside = Math.abs(dx * Math.cos(OCEAN) + dz * Math.sin(OCEAN));
    if (behind > 0) most = Math.max(most, (1 - smooth(0.6 * i.r, 1.2 * i.r, aside)) * (1 - smooth(2 * i.r, 6 * i.r, behind)));
  }
  return most;
}
/** Four bytes a cell, shared with the ocean shader: wave shelter, depth / 25 m, and shelter from the ocean swell. The last is spare. */
export const SEA_MAP = new Uint8Array(nx * nz * 4);
for (let j = 0; j < nz; j++)
  for (let i = 0; i < nx; i++) {
    const x = x0 + i * cell, z = z0 + j * cell, n = j * nx + i;
    let h = land(x, z), calm = 1;
    for (const r of REEF) h = Math.max(h, r.h - ((r.h + 14) * Math.hypot(x - r.x, z - r.z)) / (r.r * 1.6));
    for (const p of PORTS) {
      h = Math.min(h, -7 + Math.max(0, offChannel(p, x, z) - BASIN) * 0.35);
      calm = Math.min(calm, 0.25 + 0.75 * smooth(150, 700, Math.hypot(x - p.x, z - p.z)));
    }
    HEIGHT[n] = h;
    SEA_MAP[4 * n] = Math.round(255 * calm * smooth(0, 9, -h));
    SEA_MAP[4 * n + 1] = Math.round(Math.min(1, Math.max(0, -h / 25)) * 255);
    SEA_MAP[4 * n + 2] = Math.round(255 * lee(x, z));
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

const SIGHT = 1.5 * 1852; // m, as far as you can make out a harbour well enough to chart it
/** Whether the lighthouse at `b` shows over the land from just off the berth at `a`, on a clear day. */
export function inSight(a: Port, b: Port) {
  const x = a.x + a.ux * 300, z = a.z + a.uz * 300, dx = b.x - x, dz = b.z - z, d = Math.hypot(dx, dz);
  if (d > SIGHT) return false;
  for (let s = 20; s < d - 150; s += 20) if (seabed.ground(x + (dx * s) / d, z + (dz * s) / d) > 3 + (27 * s) / d) return false; // from your eye up to the lamp
  return true;
}
/** How far to each side of the line between two ports you know the chart is drawn, m. Enough to go round what lies in the way. */
export const SURVEYED = 1200;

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
