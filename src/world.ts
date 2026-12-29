// The map: islands, rocks, five harbours and the buoys that mark them. No rendering.
import type { Seabed } from './sim.ts';

export const WORLD = { x0: -1700, z0: -5900, cell: 10, nx: 920, nz: 1040 };
const { x0, z0, cell, nx, nz } = WORLD;
const DEEP = -38;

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
const rough = (x: number, y: number) => (noise(x, y) * 4 + noise(x * 2.1, y * 2.1) * 2 + noise(x * 4.3, y * 4.3)) / 7;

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
  let h = DEEP;
  for (const i of ISLANDS) {
    const dist = Math.hypot(x - i.x, z - i.z);
    if (dist > i.r * 1.9) continue;
    const d = dist / i.r + (rough(x / 380, z / 380) - 0.5) * 0.9;
    h = Math.max(h, d < 1 ? i.h * (1 - d) ** 0.85 * (0.5 + rough(x / 130, z / 130)) : (1 - d) * i.r * 0.11);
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
const BASIN = 85, CHANNEL = 750;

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
/** Two bytes a cell, shared with the ocean shader: wave shelter, and depth / 25 m. */
export const SEA_MAP = new Uint8Array(nx * nz * 2);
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
    SEA_MAP[2 * n] = Math.round(255 * calm * smooth(0, 9, -h));
    SEA_MAP[2 * n + 1] = Math.round(Math.min(1, Math.max(0, -h / 25)) * 255);
  }

/** Bilinear lookup, clamped at the edges, which are all open water. */
function sample(a: Float32Array | Uint8Array, stride: number, x: number, z: number) {
  const u = Math.min(nx - 1.001, Math.max(0, (x - x0) / cell)), v = Math.min(nz - 1.001, Math.max(0, (z - z0) / cell));
  const i = Math.floor(u), j = Math.floor(v), n = (j * nx + i) * stride, s = u - i, t = v - j;
  return (a[n] * (1 - s) + a[n + stride] * s) * (1 - t) + (a[n + nx * stride] * (1 - s) + a[n + (nx + 1) * stride] * s) * t;
}
export const seabed: Seabed = {
  ground: (x, z) => sample(HEIGHT, 1, x, z),
  shelter: (x, z) => sample(SEA_MAP, 2, x, z) / 255,
};

export type Mark = { x: number; z: number; kind: 'red' | 'green' | 'danger' | 'berth' };
export const MARKS: Mark[] = REEFS.flatMap((f) => f.buoys.map(([x, z]) => ({ x: f.x + x, z: f.z + z, kind: 'danger' as const })));
for (const p of PORTS) {
  // Coming in from sea: red to port, green to starboard.
  for (const d of [250, 500, 750]) {
    MARKS.push({ x: p.x + p.ux * d - p.uz * 75, z: p.z + p.uz * d + p.ux * 75, kind: 'red' });
    MARKS.push({ x: p.x + p.ux * d + p.uz * 75, z: p.z + p.uz * d - p.ux * 75, kind: 'green' });
  }
  for (const s of [-1, 1]) MARKS.push({ x: p.x + p.ux * 35 - p.uz * 48 * s, z: p.z + p.uz * 35 + p.ux * 48 * s, kind: 'berth' });
}
