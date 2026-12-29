// The map: islands, rocks, two harbours and the buoys that mark them. No rendering.
import type { Seabed } from './sim.ts';

export const WORLD = { x0: -1700, z0: -3900, cell: 10, nx: 810, nz: 630 };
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
  { x: 3000, z: -2700, r: 420, h: 70 },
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
export const BERTH = 60; // m, radius that counts as arrived
const BASIN = 85, CHANNEL = 750;

function port(name: string, island: { x: number; z: number }, out: number): Port {
  const ux = Math.sin(out), uz = -Math.cos(out);
  let d = 0;
  while (land(island.x + ux * d, island.z + uz * d) > 0) d += 5;
  return { name, x: island.x + ux * (d + 25), z: island.z + uz * (d + 25), out, ux, uz };
}
const deg = Math.PI / 180;
export const PORTS = [port('Port Merrow', ISLANDS[0], 95 * deg), port('Skarhaven', ISLANDS[1], 262 * deg)] as const;

/** The Combs: a reef across the direct line between the ports. Two of its rocks never break the surface. */
const MID = { x: (PORTS[0].x + PORTS[1].x) / 2, z: (PORTS[0].z + PORTS[1].z) / 2 };
export const REEF = [
  { x: -200, z: -190, r: 42, h: 5 }, { x: -100, z: -90, r: 34, h: -0.9 }, { x: 0, z: 0, r: 46, h: 7 },
  { x: 90, z: 100, r: 36, h: 3 }, { x: 180, z: -40, r: 34, h: -1.1 }, { x: 60, z: -130, r: 40, h: 4 },
].map((r) => ({ ...r, x: MID.x + r.x, z: MID.z + r.z }));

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
export const MARKS: Mark[] = [[0, -350], [30, 260], [-330, -240], [330, -10]].map(([x, z]) => ({ x: MID.x + x, z: MID.z + z, kind: 'danger' as const }));
for (const p of PORTS) {
  // Coming in from sea: red to port, green to starboard.
  for (const d of [250, 500, 750]) {
    MARKS.push({ x: p.x + p.ux * d - p.uz * 75, z: p.z + p.uz * d + p.ux * 75, kind: 'red' });
    MARKS.push({ x: p.x + p.ux * d + p.uz * 75, z: p.z + p.uz * d - p.ux * 75, kind: 'green' });
  }
  for (const s of [-1, 1]) MARKS.push({ x: p.x + p.ux * 35 - p.uz * 48 * s, z: p.z + p.uz * 35 + p.ux * 48 * s, kind: 'berth' });
}
