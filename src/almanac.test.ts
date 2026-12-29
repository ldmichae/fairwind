import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR, darkness, dayOf, fogOn, hhmm, murkAt, tideAt, turnOf, weatherFrom, windAt } from './almanac.ts';
import { newCareer, parse, untilMorning, wait } from './career.ts';
import { Env, wrap } from './sim.ts';

test('the clock reads right', () => {
  assert.deepEqual([hhmm(0), hhmm(7 * HOUR), hhmm(DAY - 1), hhmm(DAY + 13.5 * HOUR)], ['00:00', '07:00', '23:59', '13:30']);
  assert.deepEqual([dayOf(0), dayOf(DAY - 1), dayOf(DAY)], [1, 1, 2]);
  assert.deepEqual([0, 5, 6, 7, 12, 19, 20, 21].map((h) => darkness(h * HOUR)), [1, 1, 0.5, 0, 0, 0, 0.5, 1]);
});

test('wind, light and tide run on without a jump, whenever you leave', () => {
  for (let seed = 1; seed < 8; seed++)
    for (let t = 0; t < 12 * DAY; t += 60) {
      const a = windAt(seed, t), b = windAt(seed, t + 60);
      assert.ok(Math.abs(a.kn - b.kn) < 2 && Math.abs(wrap(a.from - b.from)) < 0.25 && a.kn > 10 && a.kn < 34, `seed ${seed} at ${t}`);
      assert.ok(Math.abs(tideAt(seed, t) - tideAt(seed, t + 60)) < 0.3);
    }
  // Three hours into one trip is the same moment as setting out three hours later.
  const now = new Env(), later = new Env();
  weatherFrom(5, 4000).apply(now, 3 * HOUR);
  weatherFrom(5, 4000 + 3 * HOUR).apply(later, 0);
  for (const k of ['windKn', 'windFrom', 'dark', 'murk', 'tideKn'] as const) assert.equal(now[k], later[k], k);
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
