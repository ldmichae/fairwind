import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breaker, nearestShore } from './sound.ts';
import { PORTS, seabed } from './world.ts';

test('surf is heard from the shore behind a port, and not out at sea', () => {
  for (const p of PORTS) {
    const s = nearestShore(seabed, p.x, p.z)!;
    assert.ok(s.off < 200 && Math.cos(s.bearing - p.out) < 0.3, `${p.name} ${s.off} m`);
  }
  assert.equal(nearestShore(seabed, -1500, -5700), null);
});

test('each wave breaks once and dies away without a click', () => {
  assert.ok(breaker(0) === 0 && breaker(3.22) > 0.95 && breaker(0.99) < 0.05);
});
