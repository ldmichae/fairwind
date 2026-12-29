import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { Boat, DEG, Env, KN, LIMITS, STOCK, type Spec, build } from './sim.ts';
import { PLANS } from './career.ts';
import { run } from './testkit.ts';

const calm = () => new Env({ windKn: 0, gust: 0 });

const SENSIBLE = { beam: [2.7, 3.9], draft: [1.5, 2.3], ballast: [1500, 2800], sail: [38, 62] };

test('every corner of the sensible range floats level, rights itself and sails', (t) => {
  for (const beam of SENSIBLE.beam) for (const draft of SENSIBLE.draft) for (const ballast of SENSIBLE.ballast) for (const sail of SENSIBLE.sail) {
    const design = build({ ...STOCK, beam, draft, ballast, sail }), label = `${beam} m, ${draft} m, ${ballast} kg, ${sail} m2`;
    const still = new Boat(undefined, design);
    run(still, calm(), 10);
    const sits = still.pos.y - design.cg.y;
    assert.ok(Math.abs(sits) < 0.25 && Math.abs(still.f.y) < 0.05, `${label}: floats ${sits.toFixed(2)} m off its lines`);

    const flat = new Boat(undefined, design);
    flat.q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 95 * DEG));
    run(flat, calm(), 15);
    assert.ok(Math.abs(flat.heel) < 8 * DEG, `${label}: stays at ${(flat.heel / DEG).toFixed(0)} degrees`);

    const b = new Boat(60 * DEG, design), e = new Env({ windKn: 14, gust: 0, fetchKm: 5 });
    run(b, e, 40, 60 * DEG);
    t.diagnostic(`${label}: sits ${sits.toFixed(2)}, ${(b.speed / KN).toFixed(1)} kn, heel ${(b.heel / DEG).toFixed(0)}`);
    assert.ok(b.speed > 4 * KN && b.speed < 9 * KN && b.heel < 40 * DEG, `${label}: ${(b.speed / KN).toFixed(1)} kn at ${(b.heel / DEG).toFixed(0)} degrees`);
  }
});

test('foolish designs fail like boats, not like broken arithmetic', (t) => {
  let lost = 0;
  for (const length of LIMITS.length) for (const beam of LIMITS.beam) for (const ballast of LIMITS.ballast) for (const sail of LIMITS.sail) {
    const draft = LIMITS.draft[(ballast ? 1 : 0) ^ (sail > 50 ? 1 : 0)]; // each once with each, to halve the work
    const b = new Boat(90 * DEG, build({ ...STOCK, length, beam, draft, ballast, sail })), e = new Env({ windKn: 20, fetchKm: 30 });
    b.cargo = 1500;
    let worst = 0, fastest = 0;
    run(b, e, 60, 90 * DEG, () => {
      worst = Math.max(worst, Math.abs(b.heel) / DEG);
      if (!b.sunk) fastest = Math.max(fastest, b.vel.length() / KN);
    });
    t.diagnostic(`${length} m by ${beam} m, ${draft} m, ${ballast} kg, ${sail} m2: worst heel ${worst.toFixed(0)}, top ${fastest.toFixed(0)} kn, ${(b.flood * 1000).toFixed(0)} L${b.sunk ? ', sunk' : ''}`);
    assert.ok(Number.isFinite(b.pos.length() + b.om.length() + b.q.length()) && fastest < 25 && b.om.length() < 10, `${length} ${beam} ${draft} ${ballast} ${sail}: ${fastest}`);
    if (b.sunk || worst > 90) lost++;
  }
  assert.ok(lost >= 2 && lost < 16, `${lost} of 16 lost`);
});

/** Mean speed in knots, heading 120 degrees off a 20 knot wind. */
function reach(spec: Partial<Spec>, cargo = 0, reef = 0) {
  const b = new Boat(120 * DEG, build({ ...STOCK, ...spec })), e = new Env({ windKn: 20, gust: 0, fetchKm: 15 });
  b.cargo = cargo;
  b.main.reef = b.jib.reef = reef;
  let sum = 0, n = 0, planing = 0;
  run(b, e, 25, 120 * DEG);
  run(b, e, 25, 120 * DEG, () => { sum += b.speed; planing += b.planing; n++; });
  return { kn: sum / n / KN, planing: planing / n };
}
test('a longer boat is a faster one', (t) => {
  const [short, stock, long] = [{ length: 7, beam: 2.6, ballast: 900, sail: 28, draft: 1.5 }, {}, { length: 14, beam: 4, draft: 2.5, ballast: 4200, sail: 95 }].map((s) => reach(s).kn);
  t.diagnostic(`7 m ${short.toFixed(1)}, 10 m ${stock.toFixed(1)}, 14 m ${long.toFixed(1)} kn`);
  assert.ok(short < stock - 0.5 && long > stock + 0.5);
});
test('only a light, beamy boat planes, and cargo stops it', (t) => {
  const skimmer = PLANS.find((p) => p.title === 'Skimmer')!.spec;
  const light = reach(skimmer), laden = reach(skimmer, 1500), stock = reach({});
  t.diagnostic(`light ${light.kn.toFixed(1)} kn, laden ${laden.kn.toFixed(1)}, stock ${stock.kn.toFixed(1)}`);
  assert.ok(light.kn > 9.5 && light.planing > 0.7, 'planes');
  assert.ok(laden.kn < light.kn - 1.5 && stock.planing === 0);
});
