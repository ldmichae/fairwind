// Worlds made up from a number. This file runs in its own process, so it can load one in place of the hand-drawn map.
import { test } from 'node:test';
import assert from 'node:assert/strict';

let world = 7;
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => JSON.stringify({ world }) }, configurable: true });
const { PORTS, SEED, SURVEYED } = await import('./world.ts');
const { board, buyChart, chartFor, newCareer, parse } = await import('./career.ts');
const { legMiles } = await import('./job.ts');
const { route } = await import('./testkit.ts');

test('a saved career brings its own world', () => {
  assert.equal(SEED, 7);
  assert.equal(PORTS.length, 12);
});

test('a new career, saved before its world existed, starts with work in it', () => {
  const c = parse(JSON.stringify({ ...newCareer(3), world, known: [] }))!;
  assert.ok(c.known.length >= 2 && c.known.includes(0));
  assert.ok(board(c).contracts.length >= 3);
});

test('charts add two or more ports at a time until you have them all, never one too far to reach', () => {
  const c = { ...newCareer(3), world, money: 1e6 };
  for (let n = 0; chartFor(c).length; n++) {
    const sale = chartFor(c), have = [...c.known];
    assert.ok(n < 6 && sale.length >= 2, `${sale.length} on chart ${n}`);
    buyChart(c);
    for (const i of sale) { assert.ok(have.some((k) => legMiles(PORTS[k], PORTS[i]) < 3.5), PORTS[i].name); have.push(i); }
    c.known = have;
    c.bought = [];
    c.port = sale.at(-1)!; // buy the next one from there
    for (const k of board(c).contracts) assert.ok(k.to !== k.from && legMiles(k.from, k.to) < 3.5);
  }
  assert.equal(new Set(c.known).size, PORTS.length);
});

test('the chart covers nearly every way between ports a trip apart', () => {
  let ways = 0, off = 0;
  for (const a of PORTS) for (const b of PORTS) if (a !== b && legMiles(a, b) < 3.5) {
    const dx = b.x - a.x, dz = b.z - a.z;
    ways++;
    if (route(a, b).some((p) => {
      const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz) > SURVEYED;
    })) off++;
  }
  assert.ok(off <= ways * 0.03, `${off} of ${ways}`);
});

for (const n of [1, 250, 500, 999]) test(`world ${n} is sound`, async () => {
  world = n;
  const { HEIGHT, MARKS, PORTS, WORLD: { nx, nz, cell, x0, z0 }, seabed } = await import(`./world.ts?${n}`) as typeof import('./world.ts');
  const at = (p: { x: number; z: number }) => Math.round((p.z - z0) / cell) * nx + Math.round((p.x - x0) / cell);
  const seen = new Uint8Array(nx * nz), queue = [at(PORTS[0])];
  for (const q of queue) for (const m of [q - 1, q + 1, q - nx, q + nx]) if (!seen[m] && HEIGHT[m] < -4) { seen[m] = 1; queue.push(m); }
  for (const p of PORTS) assert.ok(seen[at(p)], `${p.name} can be reached`);
  for (const m of MARKS) assert.ok(seabed.ground(m.x, m.z) < -2, 'buoys float');
  for (let i = 0; i < nx; i++) assert.ok(HEIGHT[i] < -20 && HEIGHT[(nz - 1) * nx + i] < -20);
  for (let j = 0; j < nz; j++) assert.ok(HEIGHT[j * nx] < -20 && HEIGHT[j * nx + nx - 1] < -20);
});
