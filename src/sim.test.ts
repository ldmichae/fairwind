import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { Boat, DEG, DT, Env, KN, newWater, wrap } from './sim.ts';
import { run } from './testkit.ts';

const calm = () => new Env({ windKn: 0, gust: 0 });

test('floats level near its designed waterline', () => {
  const b = new Boat();
  run(b, calm(), 20);
  assert.ok(Math.abs(b.pos.y - b.design.cg.y) < 0.12, `sits ${(b.pos.y - b.design.cg.y).toFixed(3)} m off its lines`);
  assert.ok(Math.abs(b.heel) < DEG);
  assert.ok(Math.abs(b.f.y) < 0.035, `trim ${(Math.asin(b.f.y) / DEG).toFixed(1)} deg`);
});

test('rights itself from a 100 degree knockdown', () => {
  const b = new Boat();
  b.q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 100 * DEG));
  run(b, calm(), 20);
  assert.ok(Math.abs(b.heel) < 5 * DEG, `heel ${(b.heel / DEG).toFixed(0)}`);
});

test('makes ground to windward close hauled', () => {
  const b = new Boat(50 * DEG), e = new Env({ gust: 0, fetchKm: 5 });
  run(b, e, 120, 50 * DEG);
  assert.ok(b.pos.z < -120, `made ${(-b.pos.z).toFixed(0)} m north in 2 min`);
});

test('tacks through the wind', () => {
  const b = new Boat(50 * DEG), e = new Env({ gust: 0, fetchKm: 5 });
  run(b, e, 40, 50 * DEG);
  run(b, e, 40, -50 * DEG);
  assert.ok(Math.abs(wrap(b.heading + 50 * DEG)) < 10 * DEG, `heading ${(b.heading / DEG).toFixed(0)}`);
  assert.ok(b.speed > 3 * KN && b.main.angle < 0 === b.heel < 0);
});

test('wave lookup lands on the surface the renderer draws', () => {
  const e = new Env({ windKn: 30, fetchKm: 100 });
  for (let n = 0; n < 200; n++) {
    const x0 = n * 7.3, z0 = n * -4.1;
    let x = x0, y = 0, z = z0;
    for (let i = 0; i < e.a.length; i++) {
      const th = e.kx[i] * x0 + e.kz[i] * z0 - e.phase[i], k = Math.hypot(e.kx[i], e.kz[i]);
      x -= (e.chop * e.a[i] * Math.sin(th) * e.kx[i]) / k;
      z -= (e.chop * e.a[i] * Math.sin(th) * e.kz[i]) / k;
      y += e.a[i] * Math.cos(th);
    }
    const got = e.water(x, z, newWater()).y;
    assert.ok(Math.abs(got - y) < 0.15, `off by ${got - y}`);
  }
});

test('swinging the wind does not make the sea jump under the boat', () => {
  const e = new Env({ windKn: 20 }), w = newWater();
  const y0 = e.water(3000, 3000, w).y;
  e.windFrom = 2;
  e.update(DT, 3000, 3000);
  assert.ok(Math.abs(e.water(3000, 3000, w).y - y0) < 0.1);
});
