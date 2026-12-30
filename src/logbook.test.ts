import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Logbook } from './logbook.ts';
import { Boat, DEG, DT, Env } from './sim.ts';

test('the log adds up distance and plots only what you record', () => {
  const log = new Logbook({ x: 100, z: 200 }, '07:00', 0);
  for (const heading of [0, 90, 180]) {
    for (let t = 0; t < 100; t++) log.update(1, heading * DEG, 3);
    if (heading) log.record('08:00', heading * DEG);
  }
  assert.deepEqual(log.entries.map((e) => [Math.round(e.x), Math.round(e.z), e.run]), [[100, 200, 0], [400, -100, 600], [400, 200, 900]]);
  for (let t = 0; t < 100; t++) log.update(1, 180 * DEG, -1); // backing north
  log.record('09:00', 180 * DEG);
  assert.deepEqual([Math.round(log.entries[3].z), log.run], [100, 1000]);
});

test('the reckoning does not know about the tide', () => {
  const end = (tideKn: number) => {
    const b = new Boat(90 * DEG), e = new Env({ windKn: 12, gust: 0 }), log = new Logbook(b.pos, '', b.heading);
    e.seabed = { rocky: () => false, ground: () => -30, shelter: () => 1, stream: (_x, _z, out) => Object.assign(out, { x: 0, z: 1 }) };
    e.tideKn = tideKn;
    for (let t = 0; t < 120; t += DT) { e.update(DT, b.pos.x, b.pos.z); b.step(DT, e); log.update(DT, b.heading, b.speed); }
    log.record('', b.heading);
    return { off: Math.hypot(log.entries[1].x - b.pos.x, log.entries[1].z - b.pos.z), run: log.run };
  };
  const slack = end(0), tide = end(2);
  assert.ok(slack.run > 150, `${slack.run}`);
  assert.ok(tide.off > slack.off + 60, `off by ${slack.off.toFixed(0)} m in slack water and ${tide.off.toFixed(0)} m in the tide`);
});
