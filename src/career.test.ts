import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR, MORNING, hhmm } from './almanac.ts';
import { EXCESS, PARTS, PATCH, CHART, PLANS, SAVINGS, TOW, board, buyChart, chartFor, giveUp, newCareer, parse, price, quote, repair, settle, wait } from './career.ts';
import { Job } from './job.ts';
import { Boat, LIMITS, STOCK } from './sim.ts';
import { embark, route, skipper } from './testkit.ts';
import { PORTS, SURVEYED } from './world.ts';

const finished = (status: Job['status'], cargo = 1) => {
  const c = newCareer(5), { weather, contracts } = board(c), job = new Job(contracts[1], weather);
  job.status = status;
  job.cargo = cargo;
  return { c, job, boat: new Boat() };
};

const morning = (day: number) => (day - 1) * DAY + MORNING;

test('every port, every day, offers three sane contracts and an easy one first, and sometimes contraband', () => {
  let shady = 0, days = 0;
  for (let port = 0; port < PORTS.length; port++)
    for (let day = 1; day < 40; day++) {
      const all = board({ ...newCareer(day * 7), clock: morning(day) + (day % 5) * 700, port, known: PORTS.map((_, i) => i) }).contracts, contracts = all.filter((k) => !k.contraband);
      days++;
      shady += all.length - contracts.length;
      for (const k of all) if (k.contraband) assert.ok(k.to !== k.from && k.pay > contracts[0].pay && k.pay < 3500, JSON.stringify(k));
      assert.equal(contracts.length, 3);
      for (const k of contracts) {
        assert.ok(k.from === PORTS[port] && k.to !== k.from && k.pay > 80 && k.pay < 1800 && k.limit >= 30 * 60, JSON.stringify(k));
        assert.ok(contracts[0].pay < k.pay || k === contracts[0]);
      }
      assert.notEqual(contracts[1].to, contracts[2].to);
    }
  assert.ok(shady > days / 5 && shady < days / 2, `${shady} in ${days}`);
});

test('reloading does not change the offers, a new day does, a few hours change only the pay', () => {
  const c = newCareer(9), offers = () => JSON.stringify(board(parse(JSON.stringify(c))!));
  const today = offers();
  assert.equal(offers(), today);
  const names = () => board(c).contracts.map((k) => k.goods + k.to.name).join();
  const before = names();
  wait(c, 3 * HOUR);
  assert.equal(names(), before);
  wait(c, DAY);
  assert.notEqual(names(), before);
});

test('delivering pays, moves you and wears the boat', () => {
  const { c, job, boat } = finished('delivered', 0.5);
  boat.parts.main.health = 0.6;
  job.time = 1200;
  assert.equal(settle(c, job, boat), Math.round(job.c.pay / 2));
  assert.deepEqual([c.money, c.port, c.trips, c.parts.main], [250 + job.earned, PORTS.indexOf(job.c.to), 1, 0.6]);
  assert.equal(hhmm(c.clock), '16:00', 'eight hours at sea and one to unload');
});

test('sinking costs the excess, even into debt, and you keep a usable boat', () => {
  const { c, job, boat } = finished('sunk');
  for (const n of PARTS) boat.parts[n].health = 0;
  c.parts.rig = 0.4;
  settle(c, job, boat);
  assert.deepEqual([c.money, c.port], [250 - EXCESS, 0]);
  assert.deepEqual([c.parts.main, c.parts.rig, c.parts.hull], [0.7, 0.4, PATCH.hull], 'sinking never improves worn gear');
  const before = { ...c.parts };
  repair(c, 'hull'); // no credit
  assert.deepEqual([c.parts, c.money], [before, 250 - EXCESS]);
  assert.equal(hhmm(c.clock), '07:00', 'the morning after');
  wait(c, HOUR);
  assert.equal(c.money, 250 - EXCESS, 'waiting is free when broke');
  assert.ok(parse(JSON.stringify(c)), 'a debt can be saved');
});

test('being caught costs the cargo, a fine as big as the pay, and your name', () => {
  const { c, job, boat } = finished('caught');
  job.c = { ...job.c, contraband: true };
  c.rep = 20;
  assert.equal(settle(c, job, boat), -job.c.pay);
  assert.deepEqual([c.money, c.rep, c.port], [250 - job.c.pay, 5, PORTS.indexOf(job.c.to)]);
  assert.ok(parse(JSON.stringify(c)), 'a fine you cannot pay can be saved');
  job.status = 'delivered';
  assert.equal(settle(c, job, boat), job.c.pay);
  assert.equal(c.rep, 5, 'nobody hears about it');
});

test('broken gear comes home patched, never missing', () => {
  const { c, boat, job } = finished('sailing');
  boat.parts.rig.health = 0;
  giveUp(c, boat, job);
  assert.deepEqual([c.money, c.port], [250 - TOW, 0]);
  assert.ok(c.parts.rig > 0 && c.parts.rig < 0.2);
});

test('repairs charge what they quote, go as far as the money, and cost more once broken', () => {
  const c = newCareer(1);
  c.money = 5000;
  c.parts.main = 0.5;
  const { bill } = quote(c, 'main');
  repair(c, 'main');
  assert.deepEqual([c.parts.main, c.money], [1, 5000 - bill]);
  assert.equal(quote(c, 'main').bill, 0);

  c.money = 100;
  c.parts.hull = 0.5;
  repair(c, 'hull');
  assert.ok(c.parts.hull > 0.6 && c.parts.hull < 1 && c.money >= 0 && Number.isInteger(c.money));

  const cost = (h: number) => { c.parts.rig = h; return quote(c, 'rig').bill; };
  assert.ok(cost(0.15) - cost(0.3) > 2 * (cost(0.3) - cost(0.45)));
});

test('broke, with every part patched, you can still finish the easy job', (t) => {
  const { weather, contracts } = board(newCareer(11)), { env, job, boat } = embark(contracts[0], weather);
  for (const n of PARTS) boat.parts[n].health = PATCH[n];
  skipper(job, boat, env);
  t.diagnostic(`${job.status}, peak ${Math.max(...weather.forecast.map((f) => f.kn)).toFixed(0)} kn, ${(boat.flood * 1000).toFixed(0)} L aboard, ${boat.log.map((l) => l.text).join('; ')}`);
  assert.equal(job.status, 'delivered');
});

test('the boat you design is paid for out of your savings, even into debt', () => {
  assert.equal(newCareer(1).money, 250);
  const top = { ...STOCK, beam: LIMITS.beam[1], draft: LIMITS.draft[1], ballast: LIMITS.ballast[1], sail: LIMITS.sail[1] };
  assert.ok(price(top) > SAVINGS);
  const owing = newCareer(1, top);
  assert.deepEqual([owing.money, parse(JSON.stringify(owing))], [SAVINGS - price(top), owing]);
  for (const { spec } of PLANS) assert.deepEqual(parse(JSON.stringify(newCareer(1, spec)))?.boat, spec);
});

test('a career saved before boats could be designed still loads', () => {
  const { boat: _, ...old } = newCareer(4);
  assert.deepEqual(parse(JSON.stringify(old))?.boat, STOCK);
  const { length: __, ...short } = PLANS[1].spec;
  assert.deepEqual(parse(JSON.stringify({ ...old, boat: short }))?.boat, PLANS[1].spec, 'and before you could choose a length');
});

test('nonsense saves are refused', () => {
  const good = newCareer(3);
  assert.deepEqual(parse(JSON.stringify(good)), good);
  for (const bad of [null, '', '{', 'null', '{}', JSON.stringify({ ...good, port: 9 }), JSON.stringify({ ...good, known: [0] }), JSON.stringify({ ...good, known: [0, 9] }), JSON.stringify({ ...good, bought: 2 }), JSON.stringify({ ...good, money: '1e9' }), JSON.stringify({ ...good, version: 2 }), JSON.stringify({ ...good, boat: { ...STOCK, beam: 40 } }), JSON.stringify({ ...good, boat: { ...STOCK, paint: 'red' } }), JSON.stringify({ ...good, boat: null, port: -1 }), JSON.stringify({ ...good, parts: { main: 1 } })])
    assert.equal(parse(bad), null, String(bad));
});

test('work goes only to ports you have charts of, and a new chart waits for the next contracts', () => {
  const c = newCareer(9), named = (n: string) => PORTS.findIndex((p) => p.name === n), skar = named('Skarhaven');
  const to = () => new Set(board(c).contracts.map((k) => PORTS.indexOf(k.to)));
  assert.deepEqual(c.known, [0, named('St. Aldric')]);
  for (let day = 0; day < 30; day++, wait(c, DAY)) assert.deepEqual([...to()], [named('St. Aldric')]);
  c.money = CHART - 1;
  buyChart(c);
  assert.deepEqual([c.money, c.bought], [CHART - 1, []], 'no credit');
  c.money = 2 * CHART;
  const before = JSON.stringify(board(c)), sold = chartFor(c);
  assert.deepEqual(sold, [skar, named('Gannet Sound'), named('Eastry')], 'nearest first');
  buyChart(c);
  buyChart(c);
  assert.deepEqual([c.money, c.bought], [CHART, sold], 'charged once');
  assert.equal(JSON.stringify(board(c)), before);
  assert.deepEqual(parse(JSON.stringify(c)), c);
  wait(c, DAY);
  assert.deepEqual([c.known.length, c.bought, chartFor(c)], [PORTS.length, [], []]);
  assert.ok([...to()].some((i) => sold.includes(i)));
});

test('ports in view when you tie up are added free', () => {
  const c = newCareer(9), named = (n: string) => PORTS.findIndex((p) => p.name === n), skar = named('Skarhaven');
  c.known.push(skar);
  const { weather, contracts } = board(c), job = new Job({ ...contracts[0], to: PORTS[skar] }, weather);
  job.status = 'delivered';
  settle(c, job, new Boat());
  assert.ok(c.known.includes(named('Gannet Sound')), 'in view from Skarhaven');
  assert.ok(!c.known.includes(named('Eastry')));
});

test('a career from before charts were sold keeps them all', () => {
  const { known: _, bought: __, ...old } = newCareer(4);
  assert.deepEqual(parse(JSON.stringify(old))?.known, PORTS.map((_, i) => i));
});

test('the chart covers the way between any two ports you know', () => {
  for (const a of PORTS) for (const b of PORTS) if (a !== b) {
    const dx = b.x - a.x, dz = b.z - a.z;
    for (const p of route(a, b)) {
      const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
      assert.ok(Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz) < SURVEYED, `${a.name} to ${b.name}`);
    }
  }
});
