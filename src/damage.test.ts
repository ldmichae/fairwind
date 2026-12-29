import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { Boat, DEG, Env, STOCK, build } from './sim.ts';
import { run } from './testkit.ts';

const start = (windKn: number, fetchKm = 20) => [new Boat(), new Env({ windKn, fetchKm })] as const;

test('ordinary sailing breaks nothing', () => {
  const [b, e] = start(15, 40);
  run(b, e, 180, 90 * DEG);
  assert.deepEqual(b.log, []);
  assert.ok(Object.values(b.parts).every((p) => p.health > 0.98));
});

test('full sail in a gale tears, reefed sail holds', () => {
  const [full, e1] = start(42, 100), [reefed, e2] = start(42, 100);
  reefed.main.reef = 2;
  reefed.jib.reef = 1;
  run(full, e1, 120, 90 * DEG);
  run(reefed, e2, 120, 90 * DEG);
  assert.equal(full.parts.main.health, 0);
  assert.ok(reefed.parts.main.health > 0.9 && reefed.parts.jib.health > 0.7);
});

test('a crash gybe hurts the rig and hauling in first does not', () => {
  const rig = (sheetIn: boolean) => {
    const [b, e] = start(25);
    run(b, e, 25, 150 * DEG);
    if (sheetIn) { b.autoTrim = false; b.main.sheet = 0; }
    run(b, e, 25, 230 * DEG);
    return b.parts.rig.health;
  };
  assert.ok(rig(false) < 0.95);
  assert.ok(rig(true) > 0.99);
});

test('losing the mast stops the sails driving', () => {
  const [b, e] = start(15);
  run(b, e, 20, 90 * DEG);
  b.parts.rig.health = 0;
  run(b, e, 90, 90 * DEG); // five tonnes takes a while to lose way
  const x = b.pos.x;
  run(b, e, 30, 90 * DEG);
  const made = b.pos.x - x; // about 100 m under sail; wind on the bare hull still moves it a little
  assert.ok(Math.abs(made) < 35, `made ${made.toFixed(0)} m`);
});

test('a wrecked hull sinks the boat and the log says why', () => {
  const [b, e] = start(12);
  b.parts.hull.health = 0;
  run(b, e, 300, 90 * DEG);
  assert.ok(b.sunk);
  assert.equal(b.filledBy, 'hull');
  assert.equal(b.log.at(-1)?.text, 'Sank');
  assert.ok(Number.isFinite(b.pos.length()));
});

test('a boat that cannot right herself fills and sinks within a few minutes', () => {
  const b = new Boat(undefined, build({ ...STOCK, beam: 5, draft: 0.7, ballast: 0 })), e = new Env({ windKn: 10, fetchKm: 20 });
  b.q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI));
  run(b, e, 300);
  assert.ok(b.sunk, `${b.flood.toFixed(0)} m3 aboard at ${(b.heel / DEG).toFixed(0)} degrees`);
});

test('a crash gybe rolls the boat, and hauling the sheet in first takes most of the kick out', () => {
  const kick = (sheet: number) => {
    const b = new Boat(165 * DEG), e = new Env({ windKn: 20, gust: 0, fetchKm: 0.05 });
    b.autoTrim = false;
    b.main.sheet = b.jib.sheet = 80 * DEG;
    run(b, e, 22, 165 * DEG);
    b.main.sheet = sheet * DEG;
    run(b, e, 4, 165 * DEG);
    let was = b.om.x, side = b.main.angle, jolt = 0;
    run(b, e, 15, 205 * DEG, () => {
      if (side * b.main.angle < 0 && !jolt) jolt = ((b.om.x - was) / DEG) * Math.sign(b.main.angle);
      was = b.om.x;
      side = b.main.angle;
    });
    return jolt;
  };
  const loose = kick(80), tight = kick(15);
  assert.ok(loose > 7 && loose < 30 && tight > 0 && tight < loose / 3, `${loose.toFixed(1)} and ${tight.toFixed(1)} degrees a second`);
});

test('the pump keeps up with a small leak', () => {
  const [b, e] = start(12);
  b.parts.hull.health = 0.8;
  b.pumping = true;
  run(b, e, 90, 90 * DEG);
  assert.ok(b.leaked.hull > 0.1 && b.flood < 0.01);
});

test('worn gear fails first', () => {
  const left = (health: number) => {
    const [b, e] = start(32, 60);
    b.parts.main.health = health;
    run(b, e, 60, 90 * DEG);
    return health - b.parts.main.health;
  };
  assert.ok(left(0.4) > 1.5 * left(1), `${left(0.4)} against ${left(1)}`);
});

test('pumping wears the pump, and a dead pump moves nothing', () => {
  const [b, e] = start(5);
  b.flood = 2;
  b.pumping = true;
  run(b, e, 60);
  assert.ok(b.parts.pump.health < 0.98 && b.flood < 1.7);
  b.parts.pump.health = 0;
  const was = b.flood;
  run(b, e, 20);
  assert.ok(b.flood >= was);
});
