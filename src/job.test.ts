import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Boat, DEG, DT, Env, KN, helm, wrap } from './sim.ts';
import { Job, depart } from './job.ts';
import { PORTS, REEF, seabed } from './world.ts';

/** Repeatable random numbers. */
const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function setUp(seed: number, windFrom: number) {
  const env = new Env(), job = new Job(dice(seed)), boat = new Boat();
  env.seabed = seabed;
  const shift = windFrom - job.weather.forecast[0].from;
  const real = job.weather.apply.bind(job.weather);
  job.weather.apply = (e, t) => { real(e, t); e.windFrom += shift; };
  job.weather.apply(env, 0);
  boat.cargo = job.kg;
  depart(boat, job.from, env);
  return { env, job, boat };
}

for (const [name, from] of [['north', 0], ['south', 180]] as const)
  test(`a sensible skipper delivers in time with a ${name} wind`, (t) => {
    const { env, job, boat } = setUp(7, from * DEG);
    const [a, b] = PORTS;
    const route = [
      { x: a.x + a.ux * 750, z: a.z + a.uz * 750 }, { x: REEF[2].x, z: REEF[2].z + 420 },
      { x: b.x + b.ux * 750, z: b.z + b.uz * 750 }, { x: b.x + b.ux * 200, z: b.z + b.uz * 200 }, { x: b.x, z: b.z },
    ];
    let tack = 1;
    while (job.status === 'sailing' && job.time < 36 * 60) {
      const to = route[0], dx = to.x - boat.pos.x, dz = to.z - boat.pos.z;
      if (Math.hypot(dx, dz) < 40 && route.length > 1) route.shift();
      if (env.windKn > 22) { boat.main.reef = Math.max(1, boat.main.reef); boat.jib.reef = Math.max(1, boat.jib.reef); }
      // Creep in on a scrap of jib, then coast the last boat lengths.
      if (route.length <= 2 && Math.hypot(PORTS[1].x - boat.pos.x, PORTS[1].z - boat.pos.z) < 330) {
        boat.main.reef = 3;
        boat.jib.reef = job.distance(boat) < 110 ? 2 : 1;
      }
      let course = Math.atan2(dx, -dz);
      const off = wrap(course - env.windFrom); // beat when the mark lies too close to the wind
      if (Math.abs(off) < 48 * DEG && boat.main.reef < 3) {
        if (off * tack < -25 * DEG) tack = -tack;
        course = env.windFrom + tack * 50 * DEG;
      } else tack = Math.sign(off);
      boat.rudder = helm(boat, course);
      env.update(DT, boat.pos.x, boat.pos.z);
      boat.step(DT, env);
      job.update(DT, boat, env);
    }
    t.diagnostic(`${job.status} in ${(job.time / 60).toFixed(0)} min, cargo ${(job.cargo * 100).toFixed(0)}%, paid ${job.earned}, wind reached ${env.windKn.toFixed(0)} kn, hull ${boat.parts.hull.health.toFixed(2)}, ${boat.log.map((l) => l.text).join('; ')}`);
    assert.equal(job.status, 'delivered');
    assert.ok(job.time > 12 * 60 && job.time < 35 * 60);
    assert.ok(job.earned > 400);
  });

test('contracts fail for the right reasons', () => {
  const env = new Env(), boat = new Boat();
  const end = (tweak: (j: Job, b: Boat) => void) => {
    const j = new Job(dice(1)), b = new Boat();
    tweak(j, b);
    j.update(DT, b, env);
    return [j.status, j.earned];
  };
  assert.deepEqual(end((j) => { j.time = j.limit; }), ['late', 0]);
  assert.deepEqual(end((_, b) => { b.sunk = true; }), ['sunk', 0]);
  assert.deepEqual(end((j) => { j.cargo = 0.2; }), ['ruined', 0]);

  const j = new Job(dice(1));
  boat.pos.x = j.to.x;
  boat.pos.z = j.to.z;
  boat.vel.x = 5 * KN;
  for (let t = 0; t < 5; t += DT) j.update(DT, boat, env);
  assert.equal(j.status, 'sailing', 'too fast to berth');
  boat.vel.x = KN;
  j.cargo = 0.5;
  for (let t = 0; t < 5; t += DT) j.update(DT, boat, env);
  assert.deepEqual([j.status, j.earned], ['delivered', 240]);
});

test('the weather stays inside what the forecast allowed', () => {
  for (let s = 1; s < 60; s++) {
    const j = new Job(dice(s * 991)), env = new Env();
    for (const f of j.weather.forecast) {
      j.weather.apply(env, f.t);
      assert.ok(Math.abs(env.windKn - f.kn) <= f.sure + 1e-9);
    }
  }
});
