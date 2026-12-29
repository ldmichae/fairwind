import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dice } from './almanac.ts';
import { Boat, DEG, Env, KN } from './sim.ts';
import { run } from './testkit.ts';
import { Traffic, type Vessel, risk } from './traffic.ts';
import { PORTS, seabed } from './world.ts';

const sea = () => { const e = new Env({ windKn: 0, gust: 0 }); e.seabed = seabed; return e; };
const vessel = (x: number, z: number, heading: number, kn = 9): Vessel => ({ kind: 'coaster', x, z, heading: heading * DEG, kn, long: 60, wide: 10, horn: 0 });

test('ships turn up now and then, with room to dodge, and keep off the shallows', (t) => {
  let seen = 0, close = 0;
  for (let seed = 1; seed < 9; seed++) {
    const tr = new Traffic(dice(seed)), b = new Boat(), e = sea(), known = new Set<Vessel>();
    b.pos.set(3000, 0, 300);
    for (let s = 0; s < 1500; s += 0.25) {
      b.vel.set(0, 0, 0);
      tr.update(0.25, s, b, e);
      for (const v of tr.ships) {
        if (!known.has(v)) {
          known.add(v);
          assert.ok(risk(v, b, e).off > 600, 'comes out of the distance');
          if (risk(v, b, e).near < 150) close++;
        }
        assert.ok(seabed.ground(v.x, v.z) < -3, `${v.kind} aground`);
      }
    }
    seen += known.size;
  }
  t.diagnostic(`${seen} ships in 8 trips of 25 minutes, ${close} on a close course`);
  assert.ok(seen > 16 && seen < 90 && close > seen / 2);
});

test('she sounds her horn, and a collision wrecks what a touch only bruises', () => {
  const meet = (kn: number) => {
    const tr = new Traffic(() => 0.99), b = new Boat(0), e = sea();
    b.main.reef = 3;
    b.jib.reef = 2;
    b.pos.x = 3000;
    b.pos.z = 300;
    tr.ships.push(vessel(3000 - 32 - kn * KN * 20, 300, 90, kn));
    let t = 0;
    run(b, e, 40, undefined, () => tr.update(1 / 120, t += 1 / 120, b, e));
    assert.ok(Number.isFinite(b.pos.length()) && b.om.length() < 5 && b.vel.length() < 12);
    return { hull: b.parts.hull.health, horns: tr.horns, log: b.log.map((l) => l.text).join() };
  };
  const fast = meet(12), slow = meet(2.5);
  assert.ok(fast.hull < 0.4 && fast.horns >= 1 && fast.log.includes('Hit by a coaster'), JSON.stringify(fast));
  assert.ok(slow.hull > 0.9, JSON.stringify(slow));
});

test('risk tells a near miss from a hit, and what has passed from what is coming', () => {
  const b = new Boat(0), e = sea();
  assert.ok(risk(vessel(-500, 0, 90), b, e).near < 1 && risk(vessel(-500, 200, 90), b, e).near > 190);
  assert.ok(risk(vessel(-500, 0, 90), b, e).when > 0 && risk(vessel(500, 0, 90), b, e).when < 0);
  assert.ok(Math.abs(risk(vessel(500, 0, 270), b, e).side - Math.PI / 2) < 0.01, 'to starboard');
});

test('most straight lines between ports cross water too shallow to trust', () => {
  let bad = 0;
  for (const a of PORTS) for (const b of PORTS) if (a.name < b.name) {
    let least = 99;
    for (let s = 0; s <= 1; s += 0.002) least = Math.min(least, -seabed.ground(a.x + (b.x - a.x) * s, a.z + (b.z - a.z) * s));
    if (least < 3) bad++;
  }
  assert.ok(bad >= 5, `${bad} of 10`);
});
