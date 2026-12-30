import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR, seaFor, stormOn, sunAt, moonAt, moonlight, darkness, dayOf, fogOn, hhmm, murkAt, tideAt, turnOf, weatherFrom, windAt } from './almanac.ts';
import { newCareer, parse, untilMorning, wait } from './career.ts';
import { DEG, Env, newWater, wrap } from './sim.ts';
import { seabed } from './world.ts';

test('the clock reads right', () => {
  assert.deepEqual([hhmm(0), hhmm(7 * HOUR), hhmm(DAY - 1), hhmm(DAY + 13.5 * HOUR)], ['00:00', '07:00', '23:59', '13:30']);
  assert.deepEqual([dayOf(0), dayOf(DAY - 1), dayOf(DAY)], [1, 1, 2]);
  assert.deepEqual([0, 4, 7, 12, 19, 22].map((h) => darkness(h * HOUR)), [1, 1, 0, 0, 0, 1]);
  assert.ok(darkness(20 * HOUR) > 0.1 && darkness(20 * HOUR) < 0.4, 'still light as the sun goes down');
});

test('the sun rises in the east, is highest due south at 13:00 and sets in the west', () => {
  const [rise, noon, set, night] = [6, 13, 20, 1].map((h) => sunAt(h * HOUR));
  assert.ok(Math.abs(rise.y) < 1e-9 && Math.abs(set.y) < 1e-9 && rise.x > 0.9 && set.x < -0.9);
  assert.ok(Math.abs(noon.x) < 1e-9 && noon.z > 0 && noon.y > 0.75 && night.y < -0.4);
  for (let h = 0; h < 24; h++) assert.ok(sunAt(h * HOUR).y <= noon.y + 1e-9);
});

test('the moon runs through its phases, and a full one is up all night', () => {
  for (let seed = 1; seed < 9; seed++) {
    const nights: number[] = [];
    for (let day = 1; day <= 31; day++) nights.push([-3, 0, 3].reduce((s, h) => s + moonlight(seed, day * DAY + h * HOUR) / 3, 0));
    assert.ok(Math.max(...nights) > 0.5 && Math.min(...nights) < 0.02 && nights.filter((n) => n < 0.06).length > 5, nights.map((n) => n.toFixed(2)).join());
    const full = (nights.indexOf(Math.max(...nights)) + 1) * DAY + HOUR, m = moonAt(seed, full), s = sunAt(full);
    assert.ok(m.y > 0.2 && m.z > 0 && m.x * s.x + m.y * s.y + m.z * s.z < -0.9, 'opposite the sun');
    for (let t = 0; t < 2 * DAY; t += 60) { const p = moonAt(seed, t), q = moonAt(seed, t + 60); assert.ok(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 0.15); }
  }
});

test('wind, light and tide run on without a jump, whenever you leave', () => {
  for (let seed = 1; seed < 8; seed++)
    for (let t = 0; t < 12 * DAY; t += 60) {
      const a = windAt(seed, t), b = windAt(seed, t + 60);
      assert.ok(Math.abs(a.kn - b.kn) < 2 && Math.abs(wrap(a.from - b.from)) < 0.25 && a.kn > 10 && a.kn < 46, `seed ${seed} at ${t}`);
      assert.ok(Math.abs(tideAt(seed, t) - tideAt(seed, t + 60)) < 0.3);
    }
  // Three hours into one trip is the same moment as setting out three hours later.
  const now = new Env(), later = new Env();
  weatherFrom(5, 4000).apply(now, 3 * HOUR);
  weatherFrom(5, 4000 + 3 * HOUR).apply(later, 0);
  for (const k of ['windKn', 'windFrom', 'dark', 'murk', 'tideKn'] as const) assert.equal(now[k], later[k], k);
});

test('a south-westerly brings the ocean in, and the islands stop some of it', () => {
  const sw = 225 * DEG;
  assert.ok(seaFor(26, sw) > 2.4 && seaFor(26, sw) < 3.5 && seaFor(17, sw) > 1.6, `${seaFor(26, sw).toFixed(1)} m`);
  for (const from of [0, 45, 90, 135, 315]) assert.ok(seaFor(33, from * DEG) < 2, `${from}`);
  const height = (x: number, z: number, swell: number) => {
    const e = new Env({ windKn: 26, windFrom: sw, fetchKm: 100 }), w = newWater();
    e.seabed = seabed;
    e.swell = swell;
    let sum = 0;
    for (let i = 0; i < 400; i++) sum += Math.abs(e.water(x + (i % 20) * 9, z + Math.floor(i / 20) * 9, w).y);
    return sum;
  };
  // North-east of the big western island, and out in the open
  assert.ok(height(1000, -1100, 1) < 0.65 * height(1000, -1100, 0));
  assert.ok(height(3000, 200, 1) > 0.95 * height(3000, 200, 0));
});

test('storms are rare, come from the ocean, raise a huge sea, and are never a surprise', () => {
  let storms = 0, days = 0;
  for (let seed = 1; seed < 40; seed++) for (let day = 1; day <= 40; day++) {
    const storm = stormOn(seed, day), noon = (day - 1) * DAY + 12 * HOUR, w = windAt(seed, noon), sea = seaFor(w.kn, w.from);
    days++;
    if (!storm) { assert.ok(w.kn < 34 && sea < 3.7, `seed ${seed} day ${day}`); continue; }
    storms++;
    assert.ok(day > 2 && w.kn >= 40 && sea > 4.8 && sea < 6.5, `${sea.toFixed(1)} m`);
    assert.ok(Math.max(...weatherFrom(seed, noon - 18 * HOUR).forecast.map((f) => f.kn)) > 34);
    assert.equal(fogOn(seed, day), null);
  }
  assert.ok(storms / days > 0.06 && storms / days < 0.13, `${storms} in ${days} days`);
});

test('the forecast gets surer as the hour gets nearer', () => {
  const at = 6000, miss = (lead: number) => {
    let sum = 0;
    for (let seed = 1; seed < 50; seed++) sum += Math.abs(weatherFrom(seed, at - lead * 900).forecast[lead].kn - windAt(seed, at).kn);
    return sum;
  };
  assert.ok(miss(3) > miss(1) && miss(1) > miss(0));
});

test('the tide turns when it says it will', () => {
  for (let seed = 1; seed < 20; seed++) {
    const turn = turnOf(seed, 5000);
    assert.ok(turn > 5000 && turn < 5000 + 6.3 * HOUR && Math.abs(tideAt(seed, turn)) < 1e-6);
    assert.ok(tideAt(seed, turn - 60) * tideAt(seed, turn + 60) < 0);
  }
});

test('some mornings are foggy, never the first', () => {
  let foggy = 0;
  for (let day = 1; day <= 100; day++) {
    const f = fogOn(3, day);
    if (day === 1) assert.equal(f, null);
    if (!f) continue;
    foggy++;
    assert.equal(murkAt(3, (f.from + f.to) / 2), 1);
    assert.equal(murkAt(3, f.to + HOUR), 0);
    assert.equal(murkAt(3, f.from - HOUR), 0);
  }
  assert.ok(foggy > 5 && foggy < 40, `${foggy}`);
});

test('waiting moves the clock and costs a crown an hour', () => {
  const c = newCareer(2);
  assert.equal(hhmm(c.clock), '07:00');
  wait(c, 3 * HOUR);
  assert.deepEqual([hhmm(c.clock), c.money], ['10:00', 247]);
  wait(c, untilMorning(c));
  assert.deepEqual([hhmm(c.clock), dayOf(c.clock), c.money], ['07:00', 2, 226]);
  assert.equal(untilMorning(c), DAY);
});

test('a career from before the clock starts its day at seven', () => {
  const { clock: _, trips: __, ...old } = newCareer(2);
  const c = parse(JSON.stringify({ ...old, day: 6 }))!;
  assert.deepEqual([dayOf(c.clock), hhmm(c.clock), c.trips], [6, '07:00', 6]);
  assert.deepEqual(parse(JSON.stringify(c)), c);
  assert.equal(parse(JSON.stringify({ ...c, clock: -5 })), null);
});
