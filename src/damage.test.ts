import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Boat, DEG, Env } from './sim.ts';
import { run } from './testkit.ts';

const start = (windKn: number, fetchKm = 20) => [new Boat(), new Env({ windKn, fetchKm })] as const;

test('ordinary sailing breaks nothing', () => {
  const [b, e] = start(15, 40);
  run(b, e, 180, 90 * DEG);
  assert.deepEqual(b.log, []);
  assert.ok(Object.values(b.parts).every((p) => p.health === 1));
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
  assert.equal(rig(true), 1);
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
  assert.ok(b.leaked.hull > b.leaked.hatch);
  assert.equal(b.log.at(-1)?.text, 'Sank');
  assert.ok(Number.isFinite(b.pos.length()));
});

test('the pump keeps up with a small leak', () => {
  const [b, e] = start(12);
  b.parts.hull.health = 0.8;
  b.pumping = true;
  run(b, e, 90, 90 * DEG);
  assert.ok(b.leaked.hull > 0.1 && b.flood < 0.01);
});
