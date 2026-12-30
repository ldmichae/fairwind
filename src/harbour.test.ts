import { test } from 'node:test';
import assert from 'node:assert/strict';
import { board, giveUp, newCareer, settle } from './career.ts';
import { CLEAR, Harbour } from './harbour.ts';
import { Job } from './job.ts';
import { Boat, DEG, DT, Env, KN, wrap } from './sim.ts';
import { type Vessel } from './traffic.ts';
import { furl, run } from './testkit.ts';
import { PORTS, seabed } from './world.ts';

const rowed = (wind: number, ahead: number, turn = 0) => {
  const b = furl(new Boat(0)), e = new Env({ windKn: wind, gust: 0, fetchKm: 1 });
  b.oars = { ahead, turn };
  run(b, e, 60);
  return b;
};

test('oars move her at a couple of knots, less into the wind, and only with the sails down', (t) => {
  const calm = rowed(0, 1).speed / KN, breeze = rowed(15, 1).speed / KN, back = rowed(0, -1).speed / KN;
  t.diagnostic(`${calm.toFixed(1)} kn in a calm, ${breeze.toFixed(1)} into 15 kn, ${back.toFixed(1)} astern`);
  assert.ok(calm > 3 && calm < 4 && breeze > 0.8 && breeze < calm && back < -1.5);
  const push = (sail: boolean, mast = 1) => {
    const b = new Boat(0), e = new Env({ windKn: 0, gust: 0 });
    if (!sail) furl(b);
    b.parts.rig.health = mast;
    b.oars.ahead = 1;
    run(b, e, 20);
    return b.speed;
  };
  assert.ok(Math.abs(push(true)) < 0.1 && push(false) > 0.5 && push(true, 0) > 0.5, 'sail up, sail down, mast gone');
});

test('oars turn her on the spot, to starboard for +', () => {
  const b = furl(new Boat(0)), e = new Env({ windKn: 0, gust: 0 });
  b.oars.turn = 1;
  run(b, e, 20);
  const turned = wrap(b.heading) / DEG;
  assert.ok(turned > 30 && turned < 175 && b.pos.length() < 6, `${turned.toFixed(0)} degrees`);
});

test('ships are moored in deep water, clear of the berth, and the same seed gives the same yard', () => {
  for (const p of PORTS) for (let seed = 0; seed < 40; seed++) {
    const make = () => { const h = new Harbour(seed), b = new Boat(); b.pos.set(p.x, 0, p.z); assert.equal(h.update(0, b), null); return h.craft; };
    const craft = make();
    assert.deepEqual(craft, make());
    assert.ok(craft.length > 40 && craft.length < 240, `${p.name}: ${craft.length}`);
    for (const c of craft) assert.ok(seabed.ground(c.x, c.z) < -1 && Math.hypot(c.x - p.x, c.z - p.z) - c.long / 2 > 80, JSON.stringify(c));
  }
});

/** Metres from a point to the nearest hull. */
const room = (craft: Vessel[], x: number, z: number) => craft.reduce((least, c) => {
  const dx = x - c.x, dz = z - c.z, sin = Math.sin(c.heading), cos = Math.cos(c.heading);
  return Math.min(least, Math.hypot(Math.max(0, Math.abs(dx * sin - dz * cos) - c.long / 2), Math.max(0, Math.abs(dx * cos + dz * sin) - c.wide / 2)));
}, 99);

test('the way in is clear, and the only easy one: nothing else is wide open, even along the shore', (t) => {
  const STEP = 4, N = 150;
  for (const p of PORTS) for (const seed of [1, 2, 3, 4]) {
    const h = new Harbour(seed), b = new Boat();
    b.pos.set(p.x, 0, p.z);
    h.update(0, b);
    const moored = h.craft.filter((c) => !c.kn);
    for (let i = 1; i < h.way.length; i++) for (let s = 0; s <= 1; s += 0.1) {
      const x = h.way[i - 1].x + (h.way[i].x - h.way[i - 1].x) * s, z = h.way[i - 1].z + (h.way[i].z - h.way[i - 1].z) * s;
      assert.ok(room(moored, x, z) > CLEAR - 3 && seabed.ground(x, z) < -4, `${p.name} ${seed}`);
    }
    // Fill the water from the berth outwards, keeping 8 m off every hull and off the way in: it must not reach the sea.
    const seen = new Set<number>([(N / 2) * N + N / 2]);
    let far = 0;
    for (const n of seen) {
      const dx = ((n % N) - N / 2) * STEP, dz = (Math.floor(n / N) - N / 2) * STEP, d = Math.hypot(dx, dz);
      far = Math.max(far, d);
      if (d > 270) break;
      for (const m of [n - 1, n + 1, n - N, n + N]) {
        const x = p.x + ((m % N) - N / 2) * STEP, z = p.z + (Math.floor(m / N) - N / 2) * STEP, r = Math.hypot(x - p.x, z - p.z);
        const inWay = r > 85 && h.way.some((q, i) => i > 0 && [0, 0.25, 0.5, 0.75].some((s) => Math.hypot(q.x + (h.way[i - 1].x - q.x) * s - x, q.z + (h.way[i - 1].z - q.z) * s - z) < CLEAR + 4));
        if (!seen.has(m) && seabed.ground(x, z) < -1.9 && !inWay && room(moored, x, z) > 8) seen.add(m);
      }
    }
    t.diagnostic(`${p.name} ${seed}: ${moored.length} moored, a way round reaches ${far.toFixed(0)} m`);
    assert.ok(far < 240, `${p.name} ${seed} can be got round`);
  }
});

test('one bump is one fine, a harder one costs more, and it comes out of the pay', () => {
  const hit = (kn: number) => {
    const p = PORTS[0], h = new Harbour(5), b = furl(new Boat());
    b.pos.set(p.x, 0, p.z);
    h.update(0, b);
    const c = h.craft.find((s) => !s.kn)!;
    const cos = Math.cos(c.heading), sin = Math.sin(c.heading);
    b.pos.set(c.x + (cos * c.wide) / 2, 0, c.z + (sin * c.wide) / 2); // against her side, moving into it
    b.vel.set(-cos * kn * KN, 0, -sin * kn * KN);
    const first = h.update(DT, b);
    b.pos.set(c.x, 0, c.z);
    assert.equal(h.update(DT, b), null, 'still the same bump');
    return first!.fine;
  };
  assert.ok(hit(0.1) >= 20 && hit(8) > hit(0.1), `${hit(0.1)} ${hit(8)}`);
  const c = newCareer(5), { weather, contracts } = board(c), job = new Job(contracts[1], weather);
  job.status = 'delivered';
  job.fines = 45;
  assert.equal(settle(c, job, new Boat()), job.c.pay - 45);
  const money = c.money;
  giveUp(c, new Boat(), job);
  assert.equal(c.money, money - 80 - 45);
});
