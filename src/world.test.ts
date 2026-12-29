import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Boat, DEG, Env, KN } from './sim.ts';
import { route, run } from './testkit.ts';
import { HEIGHT, MARKS, PORTS, REEF, WORLD, seabed } from './world.ts';

const { nx, nz, cell, x0, z0 } = WORLD;

test('every edge of the map is open water', () => {
  for (let i = 0; i < nx; i++) assert.ok(HEIGHT[i] < -20 && HEIGHT[(nz - 1) * nx + i] < -20);
  for (let j = 0; j < nz; j++) assert.ok(HEIGHT[j * nx] < -20 && HEIGHT[j * nx + nx - 1] < -20);
});

test('deep water joins every port, but the direct line from Merrow to Skarhaven crosses the reef', () => {
  const at = (p: { x: number; z: number }) => Math.round((p.z - z0) / cell) * nx + Math.round((p.x - x0) / cell);
  const [a, b] = PORTS;
  const seen = new Uint8Array(nx * nz), queue = [at(a)];
  for (const n of queue) for (const m of [n - 1, n + 1, n - nx, n + nx]) if (!seen[m] && HEIGHT[m] < -4) { seen[m] = 1; queue.push(m); }
  for (const p of PORTS) assert.ok(seen[at(p)], p.name);
  let shallowest = -99;
  for (let s = 0; s <= 1; s += 0.001) shallowest = Math.max(shallowest, seabed.ground(a.x + (b.x - a.x) * s, a.z + (b.z - a.z) * s));
  assert.ok(shallowest > -1.5, `least depth on the direct line ${-shallowest}`);
  for (const p of PORTS) {
    const near = Math.min(...PORTS.filter((o) => o !== p).map((o) => Math.hypot(o.x - p.x, o.z - p.z) / 1852));
    assert.ok(near > 1.2 && near < 2.5, `${p.name}: nearest port ${near.toFixed(1)} miles`);
  }
});

test('there is a way from every port to every other', () => {
  for (const a of PORTS) for (const b of PORTS) if (a !== b) assert.ok(route(a, b).length >= 4, `${a.name} to ${b.name}`);
});

test('buoys float', () => { for (const m of MARKS) assert.ok(seabed.ground(m.x, m.z) < -2, JSON.stringify(m)); });

test('hitting a rock at speed wrecks the hull, touching gently does not', () => {
  const hit = (kn: number) => {
    const b = new Boat(), e = new Env({ windKn: 0, gust: 0 }), rock = REEF[2];
    e.seabed = seabed;
    b.main.reef = 3;
    b.jib.reef = 2;
    b.pos.x = rock.x - 70;
    b.pos.z = rock.z;
    b.vel.x = kn * KN;
    run(b, e, 40, undefined);
    assert.ok(Number.isFinite(b.pos.length()) && b.pos.x < rock.x + 20 && Math.abs(b.heel) < 60 * DEG);
    return b.parts.hull.health;
  };
  const fast = hit(8), slow = hit(2.5);
  assert.ok(fast < 0.75, `8 kn leaves ${fast.toFixed(2)}`);
  assert.ok(slow > 0.9, `2.5 kn leaves ${slow.toFixed(2)}`);
});
