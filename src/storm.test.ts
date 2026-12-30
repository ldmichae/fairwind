import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Boat, DEG, DT, Env, KN, STOCK, build, newWater } from './sim.ts';
import { run } from './testkit.ts';

for (const [name, reef] of [['full sail', false], ['storm canvas', true]] as const)
  test(`stays numerically sane beam-on in 45 kn, ${name}`, (t) => {
    const b = new Boat(), e = new Env({ windKn: 45, fetchKm: 200, gust: 0.4 });
    if (reef) { b.main.reef = 2; b.jib.reef = 2; }
    let heel = 0, brk = 0, speed = 0;
    run(b, e, 180, Math.PI / 2, () => {
      heel = Math.max(heel, Math.abs(b.heel) / DEG);
      speed = Math.max(speed, b.vel.length() / KN);
      if (e.water(b.pos.x, b.pos.z, newWater()).brk > 0.5) brk += DT;
    });
    t.diagnostic(`Hs ${e.hs.toFixed(1)} m, worst heel ${heel.toFixed(0)}, top speed ${speed.toFixed(0)} kn, ${brk.toFixed(0)} s in breakers`);
    assert.ok(Number.isFinite(b.pos.length()) && Math.abs(b.pos.y) < 30 && speed < 40);
    assert.ok(brk > 0, 'a 45 kn sea should break');
  });

test('weight makes a hull stronger, and nothing makes it weaker than stock', () => {
  const stout = (o: Partial<typeof STOCK>) => build({ ...STOCK, ...o }).stout;
  assert.equal(stout({}), 1);
  assert.equal(stout({ ballast: 0 }), 1);
  assert.ok(stout({ beam: 3.4, draft: 3.2, ballast: 4500 }) > 1.4);
  assert.ok(stout({ length: 14 }) < 1.1, 'length alone is not strength');
});

test('breaking waves can roll a boat caught beam-on; running before them is safer', (t) => {
  const worst = (heading: number) => {
    let rolled = 0;
    for (const s of [1, 2, 3]) {
      const b = new Boat(heading * DEG), e = new Env({ windKn: 50, fetchKm: 60 });
      b.pos.set(s * 1300, b.pos.y, s * -700);
      b.main.reef = 3;
      b.jib.reef = heading === 90 ? 2 : 1;
      let max = 0;
      run(b, e, 150, heading * DEG, () => { if (b.time > 10) max = Math.max(max, Math.abs(b.heel) / DEG); });
      if (max > 110) rolled++;
    }
    return rolled;
  };
  const beam = worst(90), off = worst(175);
  t.diagnostic(`rolled ${beam}/3 beam-on, ${off}/3 running off`);
  assert.ok(beam > 0 && off < beam);
});
