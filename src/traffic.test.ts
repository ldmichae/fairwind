import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dice } from './almanac.ts';
import { Boat, DEG, Env, KN } from './sim.ts';
import { run } from './testkit.ts';
import { Traffic, type Vessel, contact, risk } from './traffic.ts';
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

/** A patrol 500 m to the west in open water, and a boat that lies still or is moved by `sail`. */
const hunted = (contraband: boolean, seconds: number, sail?: (b: Boat, tr: Traffic, t: number) => void, dark = 0) => {
  const tr = new Traffic(() => 0.99), b = new Boat(), e = sea();
  e.dark = dark;
  b.pos.set(3000, 0, 300);
  tr.ships.push({ ...vessel(2500, 300, 0), kind: 'patrol', long: 16, wide: 5 });
  let chased = false;
  for (let t = 0; t < seconds && !tr.caught; t += 0.1) {
    sail?.(b, tr, t);
    tr.update(0.1, 0, b, e, contraband);
    chased ||= tr.chase;
  }
  return { chased, tr, hull: b.parts.hull.health };
};

test('a patrol stops contraband without ramming you, and ignores honest cargo', () => {
  const smuggler = hunted(true, 300);
  assert.deepEqual([smuggler.chased, smuggler.tr.caught, smuggler.hull], [true, true, 1]);
  const honest = hunted(false, 300);
  assert.deepEqual([honest.chased, honest.tr.caught], [false, false]);
  assert.equal(hunted(true, 15, undefined, 1).chased, false, 'too dark to see you from there');
});

test('a patrol gives up when it loses sight of you, and when the chase goes on too long', () => {
  const hidden = hunted(true, 90, (b, tr) => { if (tr.chase) b.pos.x = 5000; });
  assert.deepEqual([hidden.chased, hidden.tr.chase, hidden.tr.caught], [true, false, false]);
  let since = 0;
  const outrun = hunted(true, 265, (b, tr) => {
    const p = tr.ships.find((s) => s.kind === 'patrol')!;
    if (tr.chase) { since += 0.1; p.x = b.pos.x - 400; p.z = b.pos.z; } // held at a distance
  });
  assert.ok(outrun.chased && !outrun.tr.chase && !outrun.tr.caught && since > 235 && since < 245, `${since} s`);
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

test('hulls touch where you see them touch, not at the corners of a box', () => {
  const ship = { ...vessel(0, 0, 0), long: 36, wide: 9 }; // bow to the north, like the boat
  const at = (x: number, z: number, heading = 0) => { const b = new Boat(heading * DEG); b.pos.x = x; b.pos.z = z; return contact(ship, b, 0, 0, null) !== null; };
  assert.deepEqual([at(4.5 + 1.65 + 0.3, 0), at(4.5 + 1.65 - 0.3, 0)], [false, true], 'alongside');
  assert.deepEqual([at(0, -18 - 5 - 0.5), at(0, -18 - 5 + 0.6)], [false, true], 'nose to stern');
  assert.equal(at(4, -18 - 3), false, 'past the corner of her bow');
  assert.equal(at(4.5 + 5.5, 0, 270), false, 'pointing at her side, half a metre off');
  assert.equal(at(4.5 + 4.6, 0, 270), true);
  assert.equal(at(0, 0), true, 'right on top');
});
