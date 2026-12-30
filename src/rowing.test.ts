import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEG } from './sim.ts';
import { rowIn } from './testkit.ts';
import { PORTS } from './world.ts';

test('there is a way through every yard, and a careful rower can take it', (t) => {
  let clean = 0, trips = 0, slowest = 0;
  PORTS.forEach((p, i) => {
    for (const [seed, wind] of [[3, 6], [29, 14]]) {
      const r = rowIn(p, seed, wind, (i * 77 + seed * 40) * DEG);
      trips++;
      if (!r.fines) clean++;
      slowest = Math.max(slowest, r.time);
      t.diagnostic(`${p.name}, ${wind} kn: ${r.time.toFixed(0)} s, ${r.fines} crowns ${r.hits.join()}`);
      assert.ok(r.time < 900, `${p.name} ${seed} never got in`);
    }
  });
  assert.ok(clean >= trips * 0.7, `${clean} of ${trips} without a fine`);
});
