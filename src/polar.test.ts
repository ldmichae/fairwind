import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Boat, DEG, Env, KN, wrap } from './sim.ts';
import { run } from './testkit.ts';

/** Mean speed in knots on a steady course, wind from north. */
function polar(windKn: number, twa: number) {
  const b = new Boat(twa * DEG), e = new Env({ windKn, gust: 0, fetchKm: 5 });
  run(b, e, 60, twa * DEG);
  let sum = 0, heel = 0, n = 0;
  run(b, e, 30, twa * DEG, () => { sum += b.speed; heel += b.heel; n++; });
  return { kn: sum / n / KN, heel: heel / n / DEG, off: Math.abs(wrap(b.heading - twa * DEG)) / DEG };
}

test('speeds by point of sail look like a 10 m cruiser', (t) => {
  const p: Record<number, ReturnType<typeof polar>> = {};
  for (const a of [45, 60, 90, 135, 180]) {
    p[a] = polar(12, a);
    t.diagnostic(`12 kn @ ${a}: ${p[a].kn.toFixed(1)} kn, heel ${p[a].heel.toFixed(0)}, off course ${p[a].off.toFixed(0)}`);
  }
  assert.ok(p[45].kn > 4 && p[45].kn < 7);
  assert.ok(p[90].kn > 5.5 && p[90].kn < 8.5);
  assert.ok(p[90].kn > p[180].kn && p[90].kn > p[45].kn);
  assert.ok(p[45].heel > 0 && p[45].heel < 35, 'wind over the port side heels it to starboard');
});

test('drifts backwards when pointed straight at the wind', () => {
  const b = new Boat(0), e = new Env({ windKn: 12, gust: 0, fetchKm: 0.05 }); // flat water: waves would knock it off the wind
  run(b, e, 60, 0);
  assert.ok(b.pos.z > 5 && b.speed < 0);
});
