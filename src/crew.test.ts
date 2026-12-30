import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRIEF, board, bunks, giveUp, newCareer, parse, settle } from './career.ts';
import { COCKPIT, lasts } from './crew.ts';
import { Job } from './job.ts';
import { Boat, DEG, Env, KN, STOCK, wrap } from './sim.ts';
import { furl, run } from './testkit.ts';

const safe = (hands = 1, heading = 60) => { const b = new Boat(heading * DEG); b.hands = hands; b.luck = () => 1; return b; }; // nobody falls in
const jobs = (b: Boat) => b.crew.map((h) => h.job).join();

/** Seconds to get everything down after sailing for a while under a reefed main and jib. */
function strike(wind: number, { ease = false, hands = 1, pump = false } = {}) {
  const b = safe(hands), e = new Env({ windKn: wind, gust: 0 });
  b.main.reef = b.jib.reef = 1;
  run(b, e, 15, 60 * DEG);
  b.main.reef = 3;
  b.jib.reef = 2;
  if (ease) { b.autoTrim = false; b.main.sheet = b.jib.sheet = 80 * DEG; }
  if (pump) { b.flood = 0.6; b.pumping = true; }
  const from = b.time;
  while (b.main.up + b.jib.up > 0 && b.time - from < 300) run(b, e, 0.5, 60 * DEG);
  return b.time - from;
}

test('taking in sail takes time, more in a blow, and less with the sheets out or with help', (t) => {
  const light = strike(8), fresh = strike(18), eased = strike(18, { ease: true }), [one, two, three] = [1, 2, 3].map((n) => strike(18, { hands: n + 1 }));
  t.diagnostic(`alone: 8 kn ${light} s, 18 kn ${fresh} s, sheets out ${eased} s. In 18 kn with 1, 2, 3 deckhands: ${one}, ${two}, ${three} s`);
  assert.ok(light > 15 && fresh > light && fresh < 120 && eased < fresh);
  assert.ok(two < one * 0.85 && three <= two);
});

test('alone, the sails wait until the pumping stops; with a deckhand they do not', (t) => {
  const alone = strike(18, { pump: true }), helped = strike(18, { hands: 2, pump: true });
  t.diagnostic(`${alone} s alone, ${helped} s with a deckhand`);
  assert.ok(alone > helped + 30);
});

test('work on the sails can be stopped part way, and taken up again', () => {
  const b = safe(), e = new Env({ windKn: 10, gust: 0 });
  run(b, e, 10, 60 * DEG);
  b.order(b.main, 3);
  b.order(b.jib, 2);
  run(b, e, 12, 60 * DEG);
  b.stopOrResume();
  const main = b.main.up, jib = b.jib.up;
  assert.ok(main > 0 && main + jib < 2, 'part way');
  run(b, e, 15, 60 * DEG);
  assert.ok(b.main.up === main && b.jib.up === jib && b.helmed && !b.hauling.length, 'left as they were, and back at the tiller');
  b.stopOrResume();
  run(b, e, 120, 60 * DEG);
  assert.ok(b.bare, 'carried on to the end');
  b.order(b.main, 0);
  run(b, e, 8, 60 * DEG);
  b.stopOrResume();
  b.order(b.main, 3);
  run(b, e, 60, 60 * DEG);
  assert.ok(b.bare, 'a new order needs no other key');
});

test('nobody steers while the only one aboard works the sails, until they walk back', () => {
  const b = safe(), e = new Env({ windKn: 10, gust: 0 });
  run(b, e, 10, 60 * DEG);
  assert.ok(b.helmed);
  b.main.reef = 1;
  run(b, e, 0.5, 90 * DEG);
  assert.ok(!b.helmed && !b.main.team, 'on the way: neither steering nor reefing');
  run(b, e, 11, 90 * DEG);
  assert.ok(b.main.team === 1 && Math.abs(b.rudder) < 2 * DEG, 'at the mast, and the tiller trails');
  const got = b.main.up;
  assert.ok(got < 1);
  b.steering = true;
  run(b, e, 14, 90 * DEG);
  assert.ok(b.helmed && Math.abs(wrap(b.heading - 90 * DEG)) < 15 * DEG && b.main.up > 0.7, 'steering again, the reef half done');
  b.steering = false;
  run(b, e, 60, 90 * DEG);
  assert.ok(b.main.up === 0.7 && b.helmed, 'finished, and back at the tiller');
  const crewed = safe(2);
  crewed.main.reef = 0;
  run(crewed, e, 1);
  crewed.main.reef = 1;
  run(crewed, e, 9, 60 * DEG);
  assert.ok(crewed.helmed && crewed.main.team === 1, 'a deckhand reefs while you steer');
});

test('people walk: no faster than a walk, round the cabin, and up the high side', () => {
  const b = safe(2), e = new Env({ windKn: 14, gust: 0 });
  run(b, e, 10, 60 * DEG);
  const h = b.crew[1], from = b.time;
  b.jib.reef = 2;
  let last = { x: h.x, z: h.z }, top = 0;
  while (!b.jib.team && b.time - from < 30) {
    run(b, e, 0.1, 60 * DEG);
    top = Math.max(top, Math.hypot(h.x - last.x, h.z - last.z) / 0.1);
    last = { x: h.x, z: h.z };
    if (h.x > -1.4 && h.x < 1.9) assert.ok(Math.abs(h.z) > 0.8 && h.z * b.heel < 0, `${h.x} ${h.z}`);
  }
  assert.ok(top < 1.4 && b.time - from > 4 && b.time - from < 15, `${top} m/s, ${b.time - from} s`);
});

test('one sail at a time with one to do it, the first asked for first', () => {
  const b = safe(2), e = new Env({ windKn: 8, gust: 0 });
  run(b, e, 5, 60 * DEG);
  b.jib.reef = 2;
  run(b, e, 1, 60 * DEG);
  b.main.reef = 3;
  run(b, e, 9, 60 * DEG);
  assert.ok(b.hauling[0] === b.jib && b.main.eta === null && b.main.up === 1 && b.jib.up < 1 && b.jib.up > 0);
  b.jib.reef = 0;
  run(b, e, 90, 60 * DEG);
  assert.deepEqual([b.jib.up, b.main.up, b.hauling], [1, 0, []]);
});

test('everyone goes where the work is, and you keep the tiller if you can', () => {
  const at = (hands: number, set: (b: Boat) => void) => { const b = safe(hands), e = new Env({ windKn: 10, gust: 0 }); run(b, e, 0.1); set(b); run(b, e, 0.05); return jobs(b); };
  const sails = (b: Boat) => { b.main.reef = 3; b.jib.reef = 2; }, pump = (b: Boat) => { b.flood = 0.5; b.pumping = true; };
  assert.deepEqual([1, 2, 3, 4].map((n) => at(n, sails)), ['main', 'helm,main', 'helm,main,jib', 'helm,main,main,jib']);
  assert.deepEqual([1, 2, 3].map((n) => at(n, (b) => { sails(b); pump(b); })), ['pump', 'main,pump', 'helm,pump,main']);
  assert.deepEqual([1, 2, 3, 4].map((n) => { const b = furl(safe(n)); run(b, new Env({ windKn: 0, gust: 0 }), 0.1); return jobs(b); }), ['aft', 'helm,aft', 'helm,aft,fore', 'helm,aft,fore,rest']);
});

test('a second pair of oars tells most against the wind, and nobody rows while the only one aboard pumps', (t) => {
  const row = (hands: number, wind: number, pump = false) => {
    const b = furl(safe(hands, 0)), e = new Env({ windKn: wind, gust: 0, fetchKm: 1 });
    b.oars.ahead = 1;
    if (pump) { b.flood = 0.9; b.pumping = true; }
    run(b, e, 45);
    return b.speed / KN;
  };
  const calm = [1, 3].map((n) => row(n, 0)), blow = [1, 3].map((n) => row(n, 20));
  t.diagnostic(`calm ${calm.map((v) => v.toFixed(1))} kn, into 20 kn ${blow.map((v) => v.toFixed(1))} kn`);
  assert.ok(calm[1] > calm[0] && blow[1] / blow[0] > calm[1] / calm[0]);
  assert.ok(row(1, 0, true) < 0.4 && row(2, 0, true) > 2);
});

test('leaning too far throws people off the deck, seldom out of the cockpit, and never you', () => {
  const e = new Env({ windKn: 0, gust: 0 }), fallen = (lean: number, out: boolean) => {
    let n = 0, seed = 1;
    for (let k = 0; k < 40; k++) {
      const b = new Boat(0);
      b.hands = 2;
      b.luck = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      run(b, e, 0.05);
      const q = new Boat(0).q.clone();
      q.multiply(b.q.clone().set(Math.sin((lean / 2) * DEG), 0, 0, Math.cos((lean / 2) * DEG)));
      for (let t = 0; t < 20 && !b.swimmers.length; t += 0.1) {
        b.q.copy(q);
        b.om.set(0, 0, 0);
        b.crew[1].x = out ? 3 : -3;
        b.crew[1].path = [];
        b.step(0.1 / 12, e);
        for (let i = 0; i < 11; i++) { b.q.copy(q); b.om.set(0, 0, 0); b.vel.set(0, 0, 0); b.crew[1].x = out ? 3 : -3; b.step(0.1 / 12, e); }
      }
      n += b.swimmers.length;
      assert.ok(!b.crew[0].swim);
    }
    return n;
  };
  const mild = fallen(22, true), deck = fallen(48, true), low = fallen(48, false);
  assert.ok(mild === 0 && deck > 8 && low < deck / 2, `${mild} at 22 degrees, ${deck} on deck and ${low} in the cockpit at 48`);
  assert.ok(COCKPIT > -3);
});

const overboard = () => {
  const b = safe(2, 0), e = new Env({ windKn: 0, gust: 0 });
  furl(b);
  run(b, e, 0.1);
  b.crew[1].swim = { x: b.pos.x + 4, z: b.pos.z, time: 0 };
  return { b, e };
};
test('you pick someone up by stopping beside them, not by rushing past, and not if you take too long', () => {
  const { b, e } = overboard();
  for (let t = 0; t < 4; t += 0.1) { b.vel.set(0, 0, -5 * KN); b.crew[1].swim!.z = b.pos.z; run(b, e, 0.1); }
  assert.equal(b.swimmers.length, 1, 'too fast');
  b.vel.set(0, 0, 0);
  b.crew[1].swim!.x = b.pos.x + 4;
  b.crew[1].swim!.z = b.pos.z;
  run(b, e, 3);
  assert.deepEqual([b.swimmers.length, b.missing, b.crew.length, b.shout.includes('safe')], [0, 0, 2, true]);
  const late = overboard();
  Object.assign(late.b.crew[1].swim!, { x: 500, time: lasts(0) - 1 });
  run(late.b, late.e, 2);
  assert.deepEqual([late.b.hands, late.b.crew.length, late.b.lost, late.b.missing], [1, 1, 1, 1]);
});

test('coming home without someone costs you money, your name and a deckhand, unless all took to the raft', () => {
  const end = (status: 'delivered' | 'sunk') => {
    const c = { ...newCareer(5), crew: 2, rep: 40 }, { weather, contracts } = board(c), job = new Job(contracts[1], weather), { b } = overboard();
    job.status = status;
    b.sunk = status === 'sunk';
    const before = c.money, change = settle(c, job, b);
    assert.equal(c.money - before, change);
    return [change - (status === 'sunk' ? -400 : job.c.pay), c.crew, c.rep];
  };
  assert.deepEqual(end('delivered'), [-GRIEF.pay, 1, 40 + 4 - GRIEF.rep]);
  assert.deepEqual(end('sunk'), [0, 2, 30]);
});

test('wages run by the minute at sea, are owed even for a failure, and an old save has no crew', () => {
  for (const status of ['delivered', 'late', 'sunk'] as const) {
    const change = [0, 2].map((crew) => {
      const c = { ...newCareer(5), crew }, { weather, contracts } = board(c), job = new Job(contracts[1], weather);
      job.status = status;
      job.time = 20 * 60;
      return settle(c, job, new Boat());
    });
    assert.equal(change[0] - change[1], 80, status);
  }
  const c = { ...newCareer(5), crew: 1 }, { weather, contracts } = board(c), job = new Job(contracts[1], weather), money = c.money;
  job.time = 600;
  giveUp(c, new Boat(), job);
  assert.equal(money - c.money, 80 + 20);
  const { crew: _, ...old } = c;
  assert.equal(parse(JSON.stringify(old))?.crew, 0);
  assert.equal(parse(JSON.stringify(c))?.crew, 1);
  assert.equal(parse(JSON.stringify({ ...c, crew: bunks(STOCK) + 1 })), null);
});

test('nobody leaves their seat to pump', () => {
  for (const hands of [1, 2, 3, 4]) {
    const b = safe(hands), e = new Env({ windKn: 10, gust: 0 }), where = () => b.crew.map((h) => [h.x, h.z]);
    run(b, e, 5);
    const before = where();
    b.flood = 0.5;
    b.pumping = true;
    for (let n = 0; n < 5; n++) {
      run(b, e, 0.5);
      assert.deepEqual(where(), before);
      assert.ok(b.at('pump') === 1 && b.helmed === hands > 1, `${hands} aboard`);
    }
    assert.ok(b.flood < 0.5);
  }
});

test('with the tiller locked you lend a hand, and the rudder stays put', () => {
  const at = (hands: number, set: (b: Boat) => void) => { const b = safe(hands), e = new Env({ windKn: 10, gust: 0 }); run(b, e, 0.1); b.lock(4 * DEG); set(b); run(b, e, 0.05); return jobs(b); };
  const main = (b: Boat) => { b.main.reef = 1; }, both = (b: Boat) => { b.main.reef = 3; b.jib.reef = 2; }, pump = (b: Boat) => { b.flood = 0.5; b.pumping = true; };
  assert.deepEqual([1, 2, 3].map((n) => at(n, main)), ['main', 'main,main', 'main,main,main']);
  assert.deepEqual([at(2, both), at(2, (b) => { main(b); pump(b); }), at(2, () => {})], ['jib,main', 'main,pump', 'helm,rest']);

  const b = safe(1), e = new Env({ windKn: 10, gust: 0 });
  run(b, e, 5, 90 * DEG);
  b.lock(4 * DEG);
  b.main.reef = 1;
  run(b, e, 8);
  assert.ok(!b.helmed && b.main.team === 1 && b.rudder === 4 * DEG, 'at the mast with the rudder held');
  b.locked = false;
  run(b, e, 3);
  assert.ok(Math.abs(b.rudder) < 1 * DEG, 'unlocked, it trails');
  b.lock(4 * DEG);
  assert.ok(!b.locked, 'out of reach from the mast');
});
