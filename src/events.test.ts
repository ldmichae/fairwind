import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dice } from './almanac.ts';
import { board, giveUp, newCareer, parse, rank, settle } from './career.ts';
import { Events } from './events.ts';
import { Job } from './job.ts';
import { Boat, DEG, DT, Env, KN } from './sim.ts';
import { run } from './testkit.ts';
import { PORTS, seabed } from './world.ts';

const trip = (seed = 3) => {
  const c = newCareer(seed), { weather, contracts } = board(c), env = new Env();
  env.seabed = seabed;
  const job = new Job(contracts[1], weather, new Events(dice(seed))), boat = new Boat();
  weather.apply(env, 0);
  // Hove to in open water, a long way from anywhere
  boat.pos.set(3000, 0, 700);
  return { c, env, job, boat, events: job.events! };
};

test('something happens every few minutes, in water you can reach', () => {
  const seen = new Set<string>();
  for (let seed = 1; seed < 12; seed++) {
    const { env, job, boat, events } = trip(seed);
    let news = 0, quiet = 0, longest = 0;
    const met = new Set<object>();
    for (let t = 0; t < 1200; t += 0.5) {
      job.update(0.5, boat, env);
      const fresh = [env.squall, ...events.finds].filter((o) => o && !met.has(o));
      for (const o of fresh) met.add(o!);
      if (fresh.length) { news++; longest = Math.max(longest, quiet); quiet = 0; } else quiet += 0.5;
      assert.equal(events.news, '', 'nobody tells you');
      if (env.squall) seen.add('squall');
      for (const f of events.finds) if (!seen.has(f.kind + seed)) {
        seen.add(f.kind).add(f.kind + seed);
        assert.ok(seabed.ground(f.x, f.z) < -4, `${f.name} aground`);
      }
    }
    assert.ok(news >= 3 && longest < 520, `seed ${seed}: ${news} events, ${longest} s of nothing`);
  }
  for (const k of ['squall', 'salvage', 'distress']) assert.ok(seen.has(k), k);
});

test('salvage pays, a rescue pays, buys time and earns respect, and rushing past gets neither', () => {
  const { c, env, job, boat, events } = trip();
  const at = { x: boat.pos.x + 5, z: boat.pos.z, pay: 50, until: 1e9 };
  events.finds = [{ ...at, kind: 'salvage', name: 'a crate' }, { ...at, kind: 'distress', name: 'Petrel', pay: 200 }];
  boat.vel.x = env.cx + 6 * KN;
  for (let t = 0; t < 5; t += DT) events.update(DT, 1, boat, env, PORTS[0]);
  assert.equal(events.bonus, 0);
  boat.vel.x = env.cx + KN;
  boat.vel.z = env.cz;
  for (let t = 0; t < 5; t += DT) events.update(DT, 1, boat, env, PORTS[0]);
  assert.deepEqual([events.bonus, events.deeds, job.limit - job.c.limit, events.finds.length], [250, 10, 600, 0]);
  job.status = 'delivered';
  const money = c.money;
  assert.equal(settle(c, job, boat), job.c.pay + 250);
  assert.deepEqual([c.money - money, c.rep], [job.c.pay + 250, 14]);
  job.status = 'sunk';
  settle(c, job, boat);
  assert.equal(c.money - money, job.c.pay + 250 - 400, 'what you picked up goes down with you');
});

test('a squall hits hard, stays local and moves on', () => {
  const e = new Env({ windKn: 14, gust: 0 });
  e.squall = { x: 1000, z: 0, r: 400, kn: 18, veer: 25 * DEG };
  assert.deepEqual([e.knAt(1000, 0), e.knAt(0, 0)], [32, 14]);
  const heel = (reef: number) => {
    const b = new Boat(60 * DEG), sea = new Env({ windKn: 14, gust: 0 });
    b.main.reef = reef;
    b.jib.reef = Math.min(1, reef);
    let worst = 0;
    run(b, sea, 30, 60 * DEG);
    sea.squall = { x: b.pos.x, z: b.pos.z, r: 1000, kn: 18, veer: 0 };
    run(b, sea, 30, 60 * DEG, () => { worst = Math.max(worst, Math.abs(b.heel) / DEG); });
    return worst;
  };
  const full = heel(0), reefed = heel(2);
  assert.ok(full > reefed + 4 && reefed < 42, `${full.toFixed(0)} degrees under full sail, ${reefed.toFixed(0)} reefed`);
});

test('the tide carries a drifting boat, runs harder off headlands and is slack ashore', () => {
  const out = { x: 0, z: 0 };
  let top = 0;
  for (let x = -1500; x < 7000; x += 50) for (let z = -5500; z < 4000; z += 50) {
    seabed.stream(x, z, out);
    const v = Math.hypot(out.x, out.z);
    top = Math.max(top, v);
    if (seabed.ground(x, z) > 0) assert.equal(v, 0);
  }
  assert.ok(top > 1.4 && top < 2.6, `up to ${top.toFixed(1)} times the open stream`);
  const b = new Boat(), e = new Env({ windKn: 0, gust: 0 });
  e.seabed = seabed;
  e.tideKn = 2;
  b.pos.set(3000, 0, 700);
  run(b, e, 90);
  const over = Math.hypot(b.vel.x, b.vel.z) / KN;
  assert.ok(over > 1 && over < 3 && Math.abs(b.speed) < 0.3, `${over.toFixed(1)} kn over the ground, ${(b.speed / KN).toFixed(1)} through the water`);
});

test('reputation opens better work, and is lost faster than it is won', () => {
  const c = newCareer(6);
  const honest = () => board(c).contracts.filter((k) => !k.contraband);
  assert.equal(honest().length, 3);
  c.rep = 70;
  assert.deepEqual(honest().slice(3).map((k) => k.special), ['Urgent', 'Delicate', 'Important']);
  assert.equal(rank(34).name, 'Known');
  const { job, boat } = trip();
  giveUp(c, boat, job);
  assert.equal(c.rep, 66);
  const { rep: _, ...old } = c;
  assert.equal(parse(JSON.stringify(old))?.rep, 0, 'a save from before reputation');
  assert.equal(parse(JSON.stringify({ ...c, rep: 400 })), null);
  const { gps: __, ...older } = c;
  assert.equal(parse(JSON.stringify(older))?.gps, false, 'compass only unless you chose otherwise');
  assert.equal(parse(JSON.stringify(newCareer(1, c.boat, true)))?.gps, true);
});

