import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dice } from './career.ts';
import { type Contract, Job, Weather } from './job.ts';
import { Boat, DEG, DT, Env, KN } from './sim.ts';
import { embark, skipper } from './testkit.ts';
import { PORTS } from './world.ts';

const glass: Contract = { from: PORTS[0], to: PORTS[1], goods: 'Glass', kg: 1200, fragile: 1, passengers: false, pay: 480, limit: 45 * 60 };

for (const [name, from] of [['north', 0], ['south', 180]] as const)
  test(`a sensible skipper delivers in time with a ${name} wind`, (t) => {
    const { env, job, boat } = embark(glass, new Weather(dice(7)), from * DEG);
    skipper(job, boat, env);
    t.diagnostic(`${job.status} in ${(job.time / 60).toFixed(0)} min, paid ${job.earned}`);
    assert.equal(job.status, 'delivered');
    assert.ok(job.time > 12 * 60 && job.earned > 400);
  });

test('contracts fail for the right reasons', () => {
  const env = new Env(), boat = new Boat();
  const end = (tweak: (j: Job, b: Boat) => void) => {
    const j = new Job(glass, new Weather(dice(1))), b = new Boat();
    tweak(j, b);
    j.update(DT, b, env);
    return [j.status, j.earned];
  };
  assert.deepEqual(end((j) => { j.time = j.c.limit; }), ['late', 0]);
  assert.deepEqual(end((_, b) => { b.sunk = true; }), ['sunk', 0]);
  assert.deepEqual(end((j) => { j.cargo = 0.2; }), ['ruined', 0]);
  assert.deepEqual(end((j, b) => { j.cargo = 0.2; b.q.set(1, 0, 0, 0); b.step(0, env); }), ['sailing', 0], 'upside down, still sinking');
  assert.deepEqual(end((j, b) => { j.cargo = 0.2; b.flood = 5; }), ['sailing', 0], 'upright but swamped');

  const j = new Job(glass, new Weather(dice(1)));
  boat.pos.x = j.c.to.x;
  boat.pos.z = j.c.to.z;
  boat.vel.x = 5 * KN;
  for (let t = 0; t < 5; t += DT) j.update(DT, boat, env);
  assert.equal(j.status, 'sailing', 'too fast to berth');
  boat.vel.x = KN;
  j.cargo = 0.5;
  for (let t = 0; t < 5; t += DT) j.update(DT, boat, env);
  assert.deepEqual([j.status, j.earned], ['delivered', 240]);
});

test('passengers mind a lean that crates shrug off', () => {
  const after = (c: Contract) => {
    const j = new Job(c, new Weather(dice(1))), b = new Boat(), env = new Env();
    b.q.set(Math.sin(15 * DEG), 0, 0, Math.cos(15 * DEG)); // 30 degrees of heel
    b.step(0, env);
    for (let t = 0; t < 60; t += DT) j.update(DT, b, env);
    return j.cargo;
  };
  assert.equal(after(glass), 1);
  const mood = after({ ...glass, passengers: true });
  assert.ok(mood < 0.97 && mood > 0.8, `${mood}`);
});

test('the weather stays inside what the forecast allowed', () => {
  for (let s = 1; s < 60; s++) {
    const w = new Weather(dice(s)), env = new Env();
    for (const f of w.forecast) {
      w.apply(env, f.t);
      assert.ok(Math.abs(env.windKn - f.kn) <= f.sure + 1e-9);
    }
  }
});
