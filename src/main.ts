import * as THREE from 'three';
import { DAY, HOUR, SUNRISE, SUNSET, type Weather, dayOf, dice, fogOn, hhmm, seaFor, stormOn, sunAt, moonlight, tideAt, turnOf } from './almanac.ts';
import { CHART, EXCESS, GRIEF, HAND, PARTS, PLANS, SAVINGS, RANKS, TOW, WAGE, board, bunks, buyChart, chartFor, dues, giveUp, load, newCareer, price, quote, rank, repair, save, settle, untilMorning, wages, wait } from './career.ts';
import { Chart } from './chart.ts';
import { jobOf } from './crew.ts';
import { Events } from './events.ts';
import { type Contract, Job, depart, legMiles, steady } from './job.ts';
import { Harbour } from './harbour.ts';
import { Land, fog } from './land.ts';
import { Logbook } from './logbook.ts';
import { BoatModel } from './model.ts';
import { Ocean, Wake, skylight } from './ocean.ts';
import { Boat, DEG, DT, type Design, Env, KN, LIMITS, MAX_RUDDER, PART_LABEL, type PartName, type Spec, build, compass, helm, newWater, reefName, wrap } from './sim.ts';
import { Sights } from './sights.ts';
import { Sound } from './sound.ts';
import { PORTS, WORLDS, seabed } from './world.ts';

const $ = (id: string) => document.getElementById(id)!;
const clamp = THREE.MathUtils.clamp;
const crowns = (n: number) => `${n.toLocaleString('en')} crowns`;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, content = '', ...children: Node[]) => {
  const e = document.createElement(tag);
  if (content) e.textContent = content;
  e.append(...children);
  return e;
};

const env = new Env({ windKn: 14 });
env.seabed = seabed;
const saved = load();
let career = saved ?? newCareer(Math.floor(Math.random() * 1e9));
let design = build(career.boat);
let boat = new Boat(undefined, design);
let job: Job | null = null; // null when sailing for fun
let harbour = new Harbour(0);
let logbook = new Logbook(PORTS[career.port], '', 0);
let logged = -9; // when you last wrote in it, by the boat's clock
let hold: number | null = null; // heading being held
let balance = 0; // the rudder angle that has kept that heading, on average over some seconds
let refused = -9; // when you last tried to lock a tiller you were not at, by the boat's clock
let steered = -9; // when you last steered, by the boat's clock

// --- Scene ---
const renderer = new THREE.WebGLRenderer({ antialias: true });
let sharpness = Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(sharpness);
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.environment = skylight(renderer);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 9000);
const ocean = new Ocean();
const wake = new Wake();
let model = new BoatModel(design);
const land = new Land();
const sights = new Sights(land.towers);
const sound = new Sound();
sights.squall.onStrike = (x, z) => sound.thunder(Math.hypot(x - boat.pos.x, z - boat.pos.z), Math.sin(Math.atan2(x - boat.pos.x, boat.pos.z - z) - facing()) * 0.8);
const chart = new Chart(document.querySelector('#chart canvas')!);
scene.fog = fog;
const sun = new THREE.DirectionalLight(), moon = new THREE.DirectionalLight(0xb9cdf0);
const NOON = new THREE.Color(0xfff0d8), SUNDOWN = new THREE.Color(0xff8a3c);
const hemi = new THREE.HemisphereLight(0xc4dbe6, 0x2c4a52, 1.6);
// Shadows for the boat and whatever lies near her
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.06;
sun.shadow.bias = -0.0008; // or curved decks come out speckled
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 400 });
scene.add(land.group, sights.group, ocean.group, wake.mesh, model.group, sun, sun.target, moon, hemi);

const resize = () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

// --- Input ---
const held = new Set<string>();
const lost = $('lost') as HTMLDialogElement;
lost.addEventListener('cancel', (e) => e.preventDefault());
const menu = $('menu') as HTMLDialogElement; // Esc closes it too, which the browser does for us
$('resume').addEventListener('click', () => menu.close());
$('quit').addEventListener('click', () => {
  menu.close();
  if (job?.chased) job.status = 'caught'; // no slipping away through the menu
  else if (job) {
    const found = job.bonus, { fines } = job, paid = wages(career, job), gone = boat.missing;
    giveUp(career, boat, job);
    enterPort(`You gave up the contract and paid ${TOW} crowns for a tow back to ${PORTS[career.port].name}.${found ? ` What you did on the way still earned ${crowns(found)}.` : ''}${fines ? ` The harbour master took ${crowns(fines)} in fines.` : ''}${paid ? ` Your crew's wages came to ${crowns(paid)}.` : ''}${mourning(gone)}`);
  } else enterPort();
});
$('restart').addEventListener('click', () => {
  menu.close();
  if (job) begin(job.c, job.weather);
  else launch();
});
const mourning = (n: number) => (n ? ` ${n > 1 ? `${n} deckhands` : 'A deckhand'} never came home. You paid the family ${crowns(GRIEF.pay * n)}, and it will be remembered.` : '');
/** Cast off on a contract. The career only changes when the trip is over, so this also restarts one. */
function begin(c: Contract, weather: Weather) {
  // The same dice for the same contract, so a restart meets the same trip.
  job = new Job(c, weather, new Events(dice(career.seed * 7919 + career.clock + c.pay)));
  heard = -99;
  horns = 0;
  fairSky();
  weather.apply(env, 0);
  // The sea has had all night to settle to this wind.
  env.seaKn = env.windKn;
  env.seaFrom = env.windFrom;
  launch();
  boat.cargo = c.kg + HAND * career.crew;
  boat.main.reef = 1;
  boat.jib.reef = boat.jib.reefs.length - 1; // down
  for (const name of PARTS) boat.parts[name].health = career.parts[name];
}
/** Daylight, clear air, no tide and no squalls. */
function fairSky() {
  env.squall = null;
  env.swell = 0;
  env.dark = env.murk = env.tideKn = env.moonlit = 0;
  env.sun = sunAt(10 * HOUR);
  env.moon = { x: 0, y: -1, z: 0 };
}
function launch() {
  boat = new Boat(undefined, design);
  boat.hands = 1 + career.crew;
  depart(boat, PORTS[career.port], env);
  harbour = new Harbour(career.seed + career.clock); // the same yard for a restart
  harbour.update(0, boat);
  logbook = new Logbook(boat.pos, hhmm(career.clock), boat.heading);
  logged = refused = -9;
  showLog();
  hold = null;
  bigChart(false);
  wake.clear();
  if (!plan.open) camYaw = boat.heading;
}
$('free').addEventListener('click', () => {
  fairSky();
  for (const s of document.querySelectorAll('#conditions input')) s.dispatchEvent(new Event('input'));
  launch();
  brief.close();
});
$('wait').addEventListener('click', () => { wait(career, HOUR); enterPort(); });
$('sleep').addEventListener('click', () => { wait(career, untilMorning(career)); enterPort(); });
for (const [id, more] of [['hire', 1], ['dismiss', -1]] as const) $(id).addEventListener('click', () => { career.crew += more; enterPort(); });
$('buy-chart').addEventListener('click', () => { buyChart(career); enterPort(); $('port').focus(); });
$('anew').addEventListener('click', () => { brief.close(); draw(); });

// --- Designing a boat ---
const plan = $('plan') as HTMLDialogElement;
const field = (id: string) => $(`p-${id}`) as HTMLInputElement;
const SIZES = Object.keys(LIMITS) as (keyof typeof LIMITS)[];
const UNIT = { length: 'm', beam: 'm', draft: 'm', ballast: 'kg', sail: 'm²' };
for (const k of SIZES) [field(k).min, field(k).max] = LIMITS[k].map(String);
function refit(spec: Spec) {
  design = build(spec);
  scene.remove(model.group);
  model.dispose();
  model = new BoatModel(design);
  scene.add(model.group);
  launch();
}
const drawn = (): Spec => ({
  name: field('name').value.trim() || 'Unnamed', paint: field('paint').value, canvas: field('canvas').value, length: +field('length').value,
  beam: +field('beam').value, draft: +field('draft').value, ballast: +field('ballast').value, sail: +field('sail').value,
});
/** Show the design as it stands, and send it out on trial. */
function redraw() {
  const spec = drawn();
  for (const k of SIZES) $(`p-${k}-o`).textContent = `${spec[k].toLocaleString('en')} ${UNIT[k]}`;
  $('t-price').textContent = crowns(price(spec));
  const left = SAVINGS - price(spec);
  $('t-left').textContent = left < 0 ? 'You start in debt' : 'Left in your purse';
  $('t-purse').textContent = crowns(Math.abs(left));
  $('t-purse').className = left < 0 ? 'bad' : '';
  refit(spec);
  // A breeze for the picture
  boat.main.angle = boat.jib.angle = boat.main.aoa = boat.jib.aoa = 0.35;
  boat.aw.speed = 6;
  for (const id of ['t-up', 't-across', 't-fast', 't-lean', 't-right']) verdict(id, '…');
  trial = seaTrial(design);
}
const planButtons = PLANS.map(({ title, about, spec }) => {
  const b = el('button', title);
  b.className = 'plain';
  b.addEventListener('click', () => start(spec, about, b));
  return b;
});
$('plans').append(...planButtons);
function start(spec: Spec, about: string, button: HTMLElement) {
  for (const b of planButtons) b.setAttribute('aria-pressed', String(b === button));
  $('about').textContent = about;
  for (const k of ['name', 'paint', 'canvas', ...SIZES] as const) field(k).value = String(spec[k]);
  redraw();
}
for (const k of ['paint', 'canvas', ...SIZES]) field(k).addEventListener('input', redraw);
const verdict = (id: string, words: string, bad = false) => { $(id).textContent = words; $(id).className = bad ? 'bad' : ''; };
/** Sail the design for real, a little each frame, and report what it did. */
function* seaTrial(d: Design) {
  for (const [id, wind, off] of [['t-up', 12, 48], ['t-across', 12, 90], ['t-fast', 20, 120], ['t-lean', 20, 60]] as const) {
    const sea = new Env({ windKn: wind, gust: 0, fetchKm: 5 }), b = new Boat(off * DEG, d);
    b.vel.copy(b.f).multiplyScalar(5.5 * KN); // already under way, to save time
    let speed = 0, heel = 0, n = 0;
    while (b.time < 22 && !b.sunk && Math.abs(b.heel) < 100 * DEG) {
      b.rudder = helm(b, off * DEG);
      sea.update(DT, b.pos.x, b.pos.z);
      if (id === 't-lean') b.autoTrim = b.time < 6; // then hold the sheets, so the trim does not hide the lean
      b.step(DT, sea);
      if (b.time > 14) { speed += b.speed; heel += Math.abs(b.heel); n++; }
      yield;
    }
    if (b.time < 22) verdict(id, b.sunk ? 'Sinks' : 'Rolls over', true);
    else if (id === 't-lean') verdict(id, `${Math.round(heel / n / DEG)}°`, heel / n > 45 * DEG);
    else verdict(id, `${(speed / n / KN).toFixed(1)} kn`, speed / n < 2 * KN);
    if (id === 't-fast' && b.planing > 0.5) $(id).textContent += ', planing';
  }
  // Push her past flat in still water, sails down, and see whether she gets up again.
  const pond = new Env({ windKn: 0, gust: 0 }), b = new Boat(0, d);
  b.main.reef = 3;
  b.jib.reef = 2;
  b.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 120 * DEG));
  while (b.time < 14) { b.step(DT, pond); yield; }
  const up = Math.abs(b.heel) < 20 * DEG;
  verdict('t-right', up ? 'Gets up again' : 'Stays down', !up);
}
let trial: Generator<void> | null = null;
function draw() {
  fairSky();
  document.body.classList.add('designing');
  $('keep').hidden = !started;
  ($('p-gps') as HTMLInputElement).checked = false;
  start(PLANS[0].spec, PLANS[0].about, planButtons[0]);
  plan.showModal();
}
function endDrawing() {
  trial = null;
  plan.close();
  document.body.classList.remove('designing');
  refit(career.boat);
  enterPort();
}
let started = !!saved; // whether there is a career to go back to
$('commission').addEventListener('click', () => {
  career = newCareer(Math.floor(Math.random() * 1e9), drawn(), ($('p-gps') as HTMLInputElement).checked);
  // A new world, which is made as the page loads. Its ports are not known until then.
  if (save({ ...career, world: 1 + Math.floor(Math.random() * WORLDS), known: [] })) return location.reload();
  started = true; // nowhere to store it, so sail the world that is already here
  endDrawing();
});
$('keep').addEventListener('click', endDrawing);
plan.addEventListener('cancel', (e) => { e.preventDefault(); if (started) endDrawing(); });
$('again').addEventListener('click', () => { lost.close(); enterPort(); });
const brief = $('brief') as HTMLDialogElement;
brief.addEventListener('cancel', (e) => e.preventDefault());
/** Tie up in the current port and look at what is on offer. */
function enterPort(news = '') {
  job = null;
  if (!save(career)) news += ' This browser will not store your progress, so it lasts until you close the page.';
  $('news').textContent = news;
  fairSky();
  board(career).weather.apply(env, 0); // the weather you would leave in
  launch();
  showPort();
  if (!brief.open) brief.showModal();
}
const dropped = () => boat.main.reef === boat.main.reefs.length - 1 && boat.jib.reef === boat.jib.reefs.length - 1;
// Pick a sail, then how much of it. The choice lapses, so that a later 1 or 2 picks a sail again.
let picked: { sail: 'main' | 'jib'; until: number } | null = null;
const choosing = () => (picked && performance.now() < picked.until ? picked.sail : null);
function reefKey(code: string) {
  const name = choosing();
  if (!name) {
    if (code === 'Digit1' || code === 'Digit2') picked = { sail: code === 'Digit1' ? 'main' : 'jib', until: performance.now() + 5000 };
    return;
  }
  const sail = boat[name], down = sail.reefs.length - 1, reef = code === 'KeyF' ? 0 : code === 'Digit0' ? down : +code.slice(-1);
  if (code !== 'Digit0' && reef >= down) return; // the jib has only one reef
  boat.order(sail, reef);
  picked = null;
}
/** The log lies open beside the large chart. */
function bigChart(on: boolean) {
  $('chart').classList.toggle('big', on);
  $('log-book').hidden = !on;
}
const degrees = (a: number) => `${String(Math.round(a / DEG) % 360).padStart(3, '0')}°`;
const ran = (m: number) => `${(m / 1852).toFixed(2)} mi`;
function showLog() {
  $('log-rows').replaceChildren(...logbook.entries.toReversed().map((e) => el('tr', '', el('td', e.at), el('td', degrees(e.heading)), el('td', ran(e.run)))));
}
const press: Record<string, () => void> = {
  KeyH: () => {
    hold = hold === null ? boat.heading : null;
    balance = boat.rudder;
    boat.locked = false;
  },
  KeyK: () => {
    if (boat.locked) { boat.locked = false; return; }
    boat.lock(hold === null ? boat.rudder : balance); // holding a heading, the rudder swings with every wave
    if (boat.locked) { hold = null; steered = -9; } // and off to work at once
    else refused = boat.time;
  },
  KeyT: () => { boat.autoTrim = !boat.autoTrim; },
  ...Object.fromEntries(['KeyF', 'Digit0', 'Digit1', 'Digit2'].map((code) => [code, () => reefKey(code)])),
  Space: () => {
    const up = dropped();
    for (const s of [boat.main, boat.jib]) boat.order(s, up ? 0 : s.reefs.length - 1);
  },
  KeyX: () => boat.stopOrResume(),
  KeyC: () => { view = (view + 1) % 3; },
  KeyN: () => { sound.toggle(); },
  KeyM: () => bigChart(!$('chart').classList.contains('big')),
  KeyR: () => {
    if (boat.sunk) return;
    logbook.record(hhmm(career.clock + boat.time), boat.heading);
    logged = boat.time;
    showLog();
  },
  KeyL: () => { chart.names = !chart.names; },
  Escape: () => {
    if ($('chart').classList.contains('big')) return press.KeyM();
    held.clear();
    ($('restart') as HTMLButtonElement).disabled = !!job?.chased;
    $('menu-text').textContent = job?.chased
      ? `The patrol is after you, so you cannot restart. Giving up means being caught: they take the cargo and fine you ${crowns(job.c.pay)}.`
      : job
      ? `Restart sails this contract again from port, undoing any damage. Giving up costs ${TOW} crowns for a tow${career.crew ? ', the wages so far' : ''} and some of your reputation, and the damage stays.`
      : 'Restart puts you back at the quay. Nothing you break while just sailing counts.';
    $('quit').textContent = job ? 'Give up' : 'Back to port';
    menu.showModal();
  },
};
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if ((e.target as HTMLElement).tagName === 'SUMMARY' && e.code === 'Space') return;
  if (e.target instanceof HTMLInputElement && e.code.startsWith('Arrow')) return;
  // Without this the browser would close the pause menu with the same press, or a held key, that opened it,
  // and would close screens that need an answer.
  if (e.code === 'Escape' && (!(menu.open || (plan.open && started)) || e.repeat)) e.preventDefault();
  if (lost.open || brief.open || menu.open || plan.open) return;
  if (e.code === 'Space') e.preventDefault();
  if (!e.repeat) press[e.code]?.();
  held.add(e.code);
});
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());

let view = 0; // 0 chase, 1 cockpit, 2 overhead
let yaw = 0.5, pitch = 0.28, zoom = 19;
renderer.domElement.addEventListener('pointerdown', (e) => renderer.domElement.setPointerCapture(e.pointerId));
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!e.buttons) return;
  yaw -= e.movementX * 0.005;
  pitch = clamp(pitch + e.movementY * 0.004, view === 1 ? -1.6 : 0.03, 1.4); // from the cockpit you can look up
});
renderer.domElement.addEventListener('wheel', (e) => { zoom = clamp(zoom * Math.exp(e.deltaY * 0.001), 9, 90); }, { passive: true });

const slider = (id: string, show: (v: number) => string, set: (v: number) => void) => {
  const el = $(id) as HTMLInputElement;
  const apply = () => { set(+el.value); $(id + '-o').textContent = show(+el.value); };
  el.addEventListener('input', apply);
  apply();
};
slider('wind', (v) => `${v} kn`, (v) => { env.windKn = v; });
slider('from', (v) => `${compass(v * DEG)} ${v}°`, (v) => { env.windFrom = v * DEG; });
slider('gust', (v) => `±${v}%`, (v) => { env.gust = v / 100; });
slider('fetch', (v) => `${v} km`, (v) => { env.fetchKm = v; });

function control(dt: number) {
  const steer = (held.has('KeyD') || held.has('ArrowRight') ? 1 : 0) - (held.has('KeyA') || held.has('ArrowLeft') ? 1 : 0);
  if (steer) hold = null;
  if (steer) boat.locked = false;
  if (steer) steered = boat.time;
  boat.steering = Math.abs(boat.time - steered) < 3; // stay a moment, or each tap would send you to and fro
  const want = steer ? steer * MAX_RUDDER : hold === null ? 0 : helm(boat, hold);
  boat.rudder += clamp(want - boat.rudder, -1.2 * dt, 1.2 * dt);
  balance += (boat.rudder - balance) * Math.min(1, dt / 5);

  boat.pumping = held.has('KeyP');

  const down = (...keys: string[]) => +keys.some((k) => held.has(k));
  boat.oars.ahead = boat.bare ? down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown') : 0;
  boat.oars.turn = boat.bare ? want / MAX_RUDDER : 0;
  if (boat.bare) return; // no sheets to haul

  const haul = (sail: typeof boat.main, inKeys: string[], outKeys: string[]) => {
    const d = down(...outKeys) - down(...inKeys);
    if (!d) return;
    boat.autoTrim = false; // touching a sheet means you want it
    sail.sheet += d * 0.6 * dt;
  };
  haul(boat.main, ['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
  haul(boat.jib, ['KeyE'], ['KeyQ']);
}

// --- Condition of the boat ---
const NAMES = Object.keys(PART_LABEL) as PartName[];
const rows: Record<string, { row: HTMLElement; state: HTMLElement; meter: HTMLMeterElement }> = Object.fromEntries([...NAMES, 'flood' as const].map((name) => {
  const row = document.createElement('div'), label = document.createElement('span'), state = document.createElement('span'), meter = document.createElement('meter');
  row.className = 'part';
  label.textContent = name === 'flood' ? 'Water aboard' : PART_LABEL[name];
  meter.setAttribute('aria-label', label.textContent);
  if (name === 'flood') Object.assign(meter, { low: 0.1, high: 0.4, optimum: 0 });
  else Object.assign(meter, { low: 0.3, high: 0.7, optimum: 1 });
  row.append(label, state, meter);
  $('boat').append(row);
  return [name, { row, state, meter }];
}));
const BROKEN: Record<PartName, string> = { main: 'Torn', jib: 'Torn', rig: 'Down', rudder: 'Jammed', hull: 'Stove in', pump: 'Dead' };
// Loads come in short peaks, so hold each one long enough to read.
const strain: Record<PartName, number> = { main: 0, jib: 0, rig: 0, rudder: 0, hull: 0, pump: 0 };
function condition(dt: number) {
  const show = (name: PartName | 'flood', value: number, s: string, bad: boolean) => {
    const r = rows[name];
    r.meter.value = value;
    if (r.state.textContent !== s) r.state.textContent = s;
    r.row.classList.toggle('bad', bad);
  };
  for (const name of NAMES) {
    const p = boat.parts[name];
    strain[name] = Math.max(p.load, strain[name] - 0.4 * dt);
    const over = strain[name] > 1 && p.health > 0;
    show(name, p.health, p.health === 0 ? BROKEN[name] : over ? 'Straining' : `${Math.ceil(p.health * 100)}%`, over || p.health === 0);
  }
  show('flood', boat.flood / (design.volume * 0.85), `${boat.wantsPump && boat.at('pump') ? 'Pumping, ' : ''}${Math.round(boat.flood * 1000)} L`, boat.flood > 1);
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const miles = (mi: number) => `${mi.toFixed(1)} mi`;
function showPort() {
  const { weather, contracts } = board(career);
  document.body.classList.toggle('compass', !career.gps);
  $('port').textContent = PORTS[career.port].name;
  $('boat-name').textContent = `${career.boat.name}, draws ${career.boat.draft.toFixed(1)} m`;
  $('purse').textContent = `Day ${dayOf(career.clock)}, ${hhmm(career.clock)}, ${career.money < 0 ? `${crowns(-career.money)} in debt` : crowns(career.money)}`;
  const { name } = rank(career.rep), next = RANKS.find((r) => r.at > career.rep);
  $('rank').textContent = `${name} captain, reputation ${career.rep}.${next ? ` At ${next.at} you will be offered ${next.work} work, which pays better.` : ''}`;
  $('outlook').textContent = outlook();
  for (const [id, words, time] of [['wait', 'Wait an hour', HOUR], ['sleep', 'Wait until 07:00', untilMorning(career)]] as const) {
    const cost = dues(career, time);
    $(id).textContent = cost ? `${words} (${cost} crown${cost > 1 ? 's' : ''})` : words;
  }
  $('offers').replaceChildren(...contracts.map((c) => {
    const take = el('button', 'Take it');
    take.setAttribute('aria-label', `Take ${c.goods} to ${c.to.name}`);
    take.addEventListener('click', () => { begin(c, weather); brief.close(); });
    const care = c.contraband ? `If a patrol catches you, you lose the cargo and pay a fine of ${crowns(c.pay)}.` : c.passengers ? `Keep the boat under ${steady(c)}° of heel.` : c.fragile > 1 ? 'Fragile.' : '';
    return el('li', '', el('div', '',
      el('strong', `${c.special ? `${c.special}: ` : ''}${c.goods} to ${c.to.name}`),
      el('span', `${crowns(c.pay)}, ${miles(legMiles(c.from, c.to))}, within ${c.limit / 60} min, by ${when(career.clock + c.limit)}. ${care}`)), take);
  }));
  $('forecast').querySelector('tbody')!.replaceChildren(...weather.forecast.map((f) => {
    const when = el('th', f.t ? hhmm(career.clock + f.t) : 'Now');
    when.scope = 'row';
    return el('tr', '', when, el('td', `${Math.round(f.kn - f.sure)} to ${Math.round(f.kn + f.sure)} kn`), el('td', compass(f.from)), el('td', `${seaFor(f.kn, f.from).toFixed(1)} m`));
  }));
  const held = [...career.known, ...career.bought], list = (ports: number[]) => new Intl.ListFormat('en').format(ports.map((i) => PORTS[i].name));
  const waiting = career.bought.length ? ` Work to ${list(career.bought)} comes tomorrow, or after your next trip.` : '';
  $('charts').textContent = held.length < PORTS.length
    ? `You have charts of ${list(held)}, and get work only between ports you have charts of.${waiting} Any port in view when you tie up is added free.`
    : `You have charts of every port.${waiting}`;
  const sale = chartFor(career), buy = $('buy-chart') as HTMLButtonElement;
  buy.hidden = !sale.length;
  buy.disabled = career.money < CHART;
  buy.textContent = `Buy a chart of ${list(sale)}, ${crowns(CHART)}`;
  const room = bunks(career.boat);
  $('hands').textContent = `${career.crew ? `${career.crew} deckhand${career.crew > 1 ? 's' : ''}` : 'Nobody but you'}, with bunks for ${room}. Each earns ${WAGE} crowns a minute at sea, however the trip ends, and nothing in port.`;
  ($('hire') as HTMLButtonElement).disabled = career.crew >= room;
  ($('dismiss') as HTMLButtonElement).disabled = career.crew === 0;
  $('yard').replaceChildren(...PARTS.map((name) => {
    const health = career.parts[name], meter = el('meter');
    Object.assign(meter, { low: 0.3, high: 0.7, optimum: 1, value: health });
    meter.setAttribute('aria-label', `${PART_LABEL[name]} ${Math.round(health * 100)}%`);
    const full = quote(career, name), now = quote(career, name, Math.max(0, career.money));
    let action: HTMLElement;
    if (health === 1) action = el('span', 'As new');
    else if (now.health === health) action = el('span', `Costs ${full.bill}`);
    else {
      action = el('button', now.health === 1 ? `Repair, ${now.bill}` : `To ${Math.floor(now.health * 100)}%, ${now.bill}`);
      action.setAttribute('aria-label', `Repair ${PART_LABEL[name]} to ${Math.floor(now.health * 100)}% for ${now.bill} crowns`);
      action.addEventListener('click', () => {
        repair(career, name);
        enterPort();
        $('port').focus();
      });
    }
    return el('li', '', el('span', PART_LABEL[name]), meter, action);
  }));
}
/** The rest of the forecast, in words. */
const when = (t: number) => `${hhmm(t)}${['', ' tomorrow'][dayOf(t) - dayOf(career.clock)] ?? ` on day ${dayOf(t)}`}`;
function outlook() {
  const { seed, clock: now } = career, h = (now % DAY) / HOUR, words = [];
  words.push(h >= SUNRISE && h < SUNSET ? `Sunset is at ${hhmm(SUNSET * HOUR)}.` : `It is dark until sunrise at ${hhmm(SUNRISE * HOUR)}.`);
  // How dark the coming night will be, or what is left of this one
  const midnight = (dayOf(now) - (h < SUNRISE ? 1 : 0)) * DAY, light = [-3, -1, 1, 3, 5].reduce((sum, i) => sum + moonlight(seed, midnight + i * HOUR) / 5, 0);
  words.push(light < 0.06 ? 'No moon to speak of tonight, so it will be very dark.' : light < 0.25 ? 'A little moonlight tonight.' : 'Good moonlight tonight.');
  for (const day of [dayOf(now), dayOf(now) + 1]) {
    const f = fogOn(seed, day), noon = (day - 1) * DAY + 12 * HOUR;
    if (stormOn(seed, day) && now < noon + 12 * HOUR) words.unshift(`Storm warning: south-westerly 40 knots and more, with seas over 4 metres, ${now < noon ? `building to its worst around ${when(noon)}` : 'blowing now'} and easing by midnight. Most boats stay in port.`);
    if (f && f.to > now && f.from < now + 18 * HOUR) words.push(f.from > now ? `Fog expected from ${hhmm(f.from)} to about ${hhmm(f.to)}.` : `Fog until about ${hhmm(f.to)}.`);
  }
  const turn = turnOf(seed, now), [run, then] = tideAt(seed, now) > 0 ? ['east', 'west'] : ['west', 'east'];
  words.push(`The tide runs ${run} until ${hhmm(turn)}, then ${then} until ${hhmm(turnOf(seed, turn + 1))}.`);
  words.push('The ocean lies to the south-west. Wind from there brings big seas, smaller on the north-east side of the islands.');
  return words.join(' ');
}
const bearing = (x: number, z: number) => `${String(Math.round(Math.atan2(x - boat.pos.x, boat.pos.z - z) / DEG + 360) % 360).padStart(3, '0')}°`;
let horns = 0;
/** Compass bearing the camera looks along. From overhead, north is up. */
const facing = () => (view === 2 ? 0 : camera.getWorldDirection(look) && Math.atan2(look.x, -look.z));
let heard = -99; // when the last news we announced came in
function contract() {
  $('job').hidden = !job;
  $('conditions').hidden = !!job;
  const e = job?.events;
  const fresh = e && job!.status === 'sailing' && job!.time - e.newsAt < 14;
  text('radio', fresh && !brief.open ? e.news : '');
  if (fresh && e.newsAt !== heard) { heard = e.newsAt; sound.call(); }
  if (e && e.traffic.horns > horns) {
    horns = e.traffic.horns;
    sound.warn(e.traffic.ships, boat, facing());
  }
  if (!job) return;
  const { c } = job, left = job.distance(boat);
  text('job-to', `${c.goods} to ${c.to.name}`);
  text('job-clock', hhmm(career.clock + job.time));
  text('job-time', clock(Math.max(0, job.limit - job.time)));
  text('job-dist', left > 900 ? miles(left / 1852) : `${left.toFixed(0)} m`);
  text('job-brg', bearing(c.to.x, c.to.z));
  text('job-tide', Math.hypot(env.cx, env.cz) < 0.1 * KN ? 'Slack' : `${(Math.hypot(env.cx, env.cz) / KN).toFixed(1)} kn to ${compass(Math.atan2(env.cx, -env.cz))}`);
  text('job-load', c.passengers ? 'Goodwill' : 'Cargo');
  text('job-cargo', `${Math.round(job.cargo * 100)}%`);
  for (const id of ['job-wages', 'job-wages-label']) $(id).hidden = !career.crew;
  text('job-wages', String(wages(career, job)));
  text('job-wind', `${env.knAt(boat.pos.x, boat.pos.z).toFixed(0)} kn ${compass(env.windFrom)}`);
  text('job-sea', `${(env.hs * seabed.shelter(boat.pos.x, boat.pos.z, env.swell)).toFixed(1)} m`);
  text('job-pay', `${Math.round(c.pay * job.cargo)}${e!.bonus ? ` + ${e!.bonus}` : ''}${job.fines ? ` − ${job.fines}` : ''}`);
}
/** How it ended, and why. */
function showEnd() {
  const rocks = boat.log.some((l) => l.text.startsWith('Struck')), hit = boat.log.some((l) => l.text.startsWith('Hit by')), ran = boat.log.some((l) => l.text.startsWith('Ran into'));
  const why = boat.filledBy === 'hull'
    ? hit
      ? 'She was run down, and filled through the broken hull. Ships hold their course, so keep a lookout and turn away early.'
      : ran
      ? 'She ran into something in harbour and filled through the broken hull. Drop sail before the moored ships and row in.'
      : rocks
      ? 'She struck the bottom and filled through the broken hull. The chart gives the depths, and the sounder tells you what you are over.'
      : 'She filled through a damaged hull. Slower, gentler sailing in steep seas saves the hull, and pumping early buys time.'
    : env.knAt(boat.pos.x, boat.pos.z) < 22
      ? `She went over in only ${env.knAt(boat.pos.x, boat.pos.z).toFixed(0)} kn of wind and filled through the hatch. Less sail might have saved her, but so would a better design.`
      : 'She was laid on her side and filled through the hatch. Less sail, and keeping steep waves off the beam, keeps her upright.';
  let title = 'The boat has sunk', body = why;
  if (job) {
    const { c } = job, state = Math.round(job.cargo * 100);
    const before = career.rep, paid = wages(career, job), gone = boat.missing;
    settle(career, job, boat);
    const upkeep = 'The boat is tied up there for you to see to.';
    [title, body] = {
      sailing: ['', ''],
      sunk: [c.passengers ? 'Lost at sea' : 'Lost with all cargo', `${why} ${c.passengers ? 'Everyone got off in the raft. ' : ''}The insurer finds you another boat, no better than the last, and leaves you ${EXCESS} crowns to pay.`],
      delivered: [`${c.goods}, delivered`, `${crowns(job.earned)} for ${c.passengers ? `passengers at ${state}% goodwill` : `cargo in ${state}% condition`}, with ${clock(job.limit - job.time)} to spare.`],
      caught: ['Caught by the patrol', `They found the contraband, took it, and fined you ${crowns(c.pay)}. They brought you in to ${c.to.name}. ${upkeep}`],
      late: ['Too late', `Nobody was still waiting in ${c.to.name}, so there is no pay. ${upkeep}`],
      ruined: c.passengers
        ? ['They want to get off', `Your passengers had enough and will not pay. They mind leaning past ${steady(c)}°, so reef early and ease the sheets. You put in at ${c.to.name}. ${upkeep}`]
        : ['Cargo ruined', `Too much was smashed or soaked to sell. Leaning past ${steady(c)}° throws it about, and water in the hold spoils it. You put in at ${c.to.name}. ${upkeep}`],
    }[job.status];
    if (job.bonus) body += ` You also made ${crowns(job.bonus)} on the way.`;
    if (job.fines) body += ` The harbour master took ${crowns(job.fines)} in fines.`;
    if (paid) body += ` Your crew's wages came to ${crowns(paid)}.`;
    body += mourning(gone);
    if (career.rep !== before) body += ` Your reputation ${career.rep > before ? 'rises' : 'falls'} to ${career.rep}.`;
    if (!save(career)) body += ' This browser will not store your progress.';
  }
  $('lost-title').textContent = title;
  $('cause').textContent = body;
  $('log').replaceChildren(...boat.log.slice(-9).map(({ t, text }) => {
    const li = document.createElement('li'), at = document.createElement('time');
    at.textContent = clock(t);
    li.append(at, text);
    return li;
  }));
  lost.showModal();
}

// --- Instruments ---
function hint(): string {
  if (boat.sunk || brief.open || lost.open || menu.open || plan.open) return '';
  const sail = choosing();
  if (sail) return `${PART_LABEL[sail]}: F for full, 1 for ${sail === 'main' ? 'one reef, 2 for two reefs' : 'one reef'}, 0 for down.`;
  const heel = Math.abs(boat.heel) / DEG, off = Math.abs(boat.aw.angle) / DEG;
  if (heel > 70) return 'Knocked down. Hang on.';
  if (boat.time - refused < 3) return 'You have to be at the tiller to lock it. Hold A or D to go back to it, then press K.';
  if (boat.time - logged < 3) { const e = logbook.entries.at(-1)!; return `Logged at ${e.at}: heading ${degrees(e.heading)}, ${ran(e.run)} run.`; }
  const wet = boat.swimmers[0]?.swim;
  if (wet) {
    const dx = wet.x - boat.pos.x, dz = wet.z - boat.pos.z, off = wrap(Math.atan2(dx, -dz) - boat.heading) / DEG, side = off < 0 ? 'port' : 'starboard', a = Math.abs(off), far = Math.hypot(dx, dz);
    const where = a < 15 ? 'ahead' : a > 165 ? 'astern' : a < 65 ? `off the ${side} bow` : a < 115 ? `to ${side}` : `off the ${side} quarter`;
    return `Deckhand in the water, ${far < 20 ? 'close by' : `${Math.round(far / 10) * 10} m`} ${where}. Stop beside them, below 2.5 knots.${wet.time > 150 ? ' They are getting weak.' : ''}`;
  }
  if (boat.aground > 0 && boat.vel.length() < 0.5) return 'Aground. Try turning the sails to the wind to pull off, or press Esc to give up.';
  if (boat.flood > 0.15 && !boat.pumping) return `${(boat.flood * 1000).toFixed(0)} litres aboard. Hold P to pump.`;
  if (boat.wantsPump && boat.crew[0].job === 'pump' && (boat.hauling.length || boat.oars.ahead)) return `You cannot pump and ${boat.hauling.length ? 'work the sails' : 'row'} at once. Let go of P first.`;
  if (boat.steering && boat.hauling.length && boat.hauling.every((s) => !s.team) && boat.crew[0].job === 'helm') return 'The sails wait while you steer. Let go of the tiller to get on with them.';
  if (boat.hauling.some((s) => s.eta! > 6 && s.up > s.reefs[s.reef] && s.aoa > 10 * DEG)) return 'The sail is full of wind and hard to get in. Let the sheets out with S and Q until it flaps.';
  if (job?.chased) return 'The patrol is after you. Get out of sight, cross water too shallow for it, or outlast it.';
  if (boat.parts.rig.health === 0) return 'The mast is gone. Row with W and S, or press Esc to give up.';
  for (const name of ['main', 'jib', 'rig'] as const)
    if (strain[name] > 1 && boat.parts[name].health > 0) return `${PART_LABEL[name]} is overloaded. Reef, or ease the sheets.`;
  if (strain.rudder > 1 && boat.parts.rudder.health > 0) return 'Rudder is straining. Steer gently or slow down.';
  if (boat.parts.rudder.health === 0) return 'Rudder jammed. Steer with the sails: ease the main to bear away, ease the jib to turn upwind.';
  if (dropped() && !boat.bare) return '';
  if (boat.bare) return env.windKn > 30 || (job && job.distance(boat) < 450) ? '' : 'No sail up. Row with W and S, or press Space to set sail.';
  if (env.windKn < 3) return 'Hardly any wind.' + (job ? '' : ' Raise it with the slider.');
  if (heel > 33) return 'Overpowered. Reef (1 then 1 or 2 for the mainsail, 2 then 1 for the jib), or ease the sheets.';
  if (off < 24 && boat.speed < 1.2) return 'In irons. Hold A or D until the wind is off to one side.';
  if (off < 24) return 'Too close to the wind. Bear away.';
  if (boat.autoTrim) return '';
  for (const [s, name, haul, ease] of [[boat.main, 'Mainsail', 'W', 'S'], [boat.jib, 'Jib', 'E', 'Q']] as const) {
    if (s.up === 0) continue;
    if (s.aoa < 8 * DEG && s.sheet > s.min + 0.02) return `${name} is flapping. Haul in with ${haul}.`;
    if (s.aoa > 38 * DEG && s.sheet < s.max - 0.02) return `${name} is stalled. Ease it with ${ease}.`;
  }
  return '';
}
const text = (id: string, s: string) => { const el = $(id); if (el.textContent !== s) el.textContent = s; };
const turn = (id: string, y: number, a: number) => $(id).setAttribute('transform', `translate(0 ${y}) rotate(${a / DEG})`);
/** What a sail is set to, and how long until it is. */
const canvas = (s: typeof boat.main) => reefName(s) + (s.up === s.reefs[s.reef] ? '' : s.stopped ? ', stopped' : s.eta === null ? ', next' : s.eta === Infinity ? (boat.crew.some((h) => h.job === jobOf(boat, s) && !h.there) ? ', on the way' : ', stopped') : `, ${Math.ceil(s.eta)} s`);
function instruments() {
  const heel = Math.round(boat.heel / DEG);
  text('kn', (boat.speed / KN).toFixed(1));
  text('plane', boat.planing > 0.5 ? ' planing' : '');
  const water = Math.max(0, -seabed.ground(boat.pos.x, boat.pos.z));
  text('depth', `${water.toFixed(water < 10 ? 1 : 0)} m`);
  $('depth').classList.toggle('bad', water < design.spec.draft + 1.5);
  text('sog', `${(Math.hypot(boat.vel.x, boat.vel.z) / KN).toFixed(1)} kn`);
  text('sound', sound.muted ? 'Off' : 'On');
  text('hdg', degrees(boat.heading));
  text('run', ran(logbook.run));
  turn('g-card', 0, -boat.heading);
  text('heel', heel ? `${Math.abs(heel)}° ${heel < 0 ? 'port' : 'stbd'}` : '0°');
  text('aws', `${(boat.aw.speed / KN).toFixed(0)} kn`);
  const gone = boat.parts.rig.health === 0;
  text('main', gone ? 'Gone' : boat.parts.main.health === 0 ? 'Torn' : canvas(boat.main));
  text('jib', gone ? 'Gone' : boat.parts.jib.health === 0 ? 'Torn' : canvas(boat.jib));
  text('trim', boat.autoTrim ? 'Auto' : 'Manual');
  const angle = Math.round(boat.rudder / DEG);
  text('helm', boat.locked ? `Locked${angle ? ` ${Math.abs(angle)}° ${angle < 0 ? 'port' : 'stbd'}` : ''}` : !boat.helmed ? 'Nobody' : hold === null ? 'By hand' : `Hold ${String(Math.round(hold / DEG) % 360).padStart(3, '0')}°`);
  text('sea', `Waves ${env.hs.toFixed(1)} m, ${((2 * Math.PI) / env.peak).toFixed(1)} s apart. The sea takes about half a minute to answer the wind.`);
  text('hint', hint());
  turn('g-wind', 0, boat.aw.angle);
  turn('g-main', -10, -boat.main.angle);
  turn('g-jib', -56, -boat.jib.angle);
  turn('g-rudder', 48, -boat.rudder);
}

// --- Frame ---
const w = newWater();
const look = new THREE.Vector3(), eye = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
let camYaw = boat.heading;
function placeCamera(dt: number) {
  if (plan.open) {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) camYaw += dt * 0.15;
    camera.setViewOffset(innerWidth, innerHeight, Math.min(190, innerWidth * 0.15), 0, innerWidth, innerHeight); // clear of the drawing board
  } else {
    camYaw += wrap(boat.heading - camYaw) * Math.min(1, dt * 1.5);
    camera.clearViewOffset();
  }
  if (view === 1 && !boat.sunk) {
    boat.arm(-4.4 * design.long, 1.75, 0, eye).add(boat.pos);
    camera.up.copy(up).lerp(boat.u, 0.6).normalize(); // follow some of the roll: all of it is sickening
    const a = boat.heading + (yaw - 0.5);
    look.set(eye.x + 20 * Math.sin(a), eye.y - 20 * (pitch - 0.28) - 1, eye.z - 20 * Math.cos(a));
  } else {
    camera.up.copy(up);
    const a = (view === 2 ? 0 : camYaw) + (view === 2 ? 0 : yaw), p = view === 2 ? 1.5 : Math.max(0.03, pitch), d = (view === 2 ? zoom * 3 : zoom) * Math.max(1, design.long);
    look.copy(boat.pos).y = Math.max(boat.pos.y, -3); // watch from the surface as it goes down
    look.y += view === 2 ? 0 : 3.2;
    eye.set(look.x - Math.sin(a) * Math.cos(p) * d, look.y + Math.sin(p) * d, look.z + Math.cos(a) * Math.cos(p) * d);
    eye.y = Math.max(eye.y, env.water(eye.x, eye.z, w).y + 0.8, seabed.ground(eye.x, eye.z) + 2);
  }
  camera.position.copy(eye);
  camera.lookAt(look);
}

/** Trade sharpness for speed on slow graphics. shortcut: never sharpens again until reload, add that if a brief stall blurs the game. */
let frames = 0, spent = 0;
function keepUp(ms: number) {
  if (ms > 500) return; // the tab was in the background
  frames++;
  spent += ms;
  if (frames < 40) return;
  if (spent / frames > 24 && sharpness > 0.5) renderer.setPixelRatio((sharpness = Math.max(0.5, sharpness * 0.75)));
  frames = spent = 0;
}

let last = performance.now(), owed = 0, time = 0;
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  if (!plan.open) keepUp(now - last); // sea trials slow the frames, which says nothing about the graphics
  last = now;
  time += dt;
  for (const until = performance.now() + 10; trial && performance.now() < until;) if (trial.next().done) trial = null;
  const paused = plan.open || brief.open || menu.open || (lost.open && !boat.sunk);
  for (owed = paused ? 0 : owed + dt; owed >= DT; owed -= DT) {
    control(DT);
    env.update(DT, boat.pos.x, boat.pos.z);
    boat.step(DT, env);
    if (!boat.sunk) logbook.update(DT, boat.heading, boat.speed);
    const bump = harbour.update(DT, boat);
    if (bump) sound.bump(Math.min(1, bump.fine / 60));
    if (bump && job?.status === 'sailing') {
      job.fines += bump.fine;
      job.events?.say(job.time, `You hit ${bump.what}. The harbour master fines you ${crowns(bump.fine)}.`);
    }
    if (boat.shout) {
      job?.events?.say(job.time, boat.shout);
      if (boat.shout.startsWith('Man')) sound.alarm();
      boat.shout = '';
    }
    job?.update(DT, boat, env);
  }
  ocean.update(env, boat.pos.x, boat.pos.z, time);
  sun.target.position.copy(boat.pos);
  sun.position.copy(env.sun as THREE.Vector3).multiplyScalar(200).add(boat.pos);
  moon.position.copy(env.moon as THREE.Vector3);
  const clear = (1 - 0.73 * ocean.storm.value) * (1 - 0.9 * env.murk);
  sun.color.lerpColors(SUNDOWN, NOON, THREE.MathUtils.smoothstep(env.sun.y, 0, 0.4));
  sun.intensity = 2.6 * clear * THREE.MathUtils.smoothstep(env.sun.y, -0.04, 0.2);
  moon.intensity = 0.35 * clear * env.moonlit * env.dark;
  const daylight = (1.6 - 0.5 * ocean.storm.value) * (1 - (0.96 - 0.1 * env.moonlit) * env.dark);
  hemi.intensity = 0.6 * daylight;
  scene.environmentIntensity = 0.4 * daylight;
  hemi.intensity += 1.2 * sights.squall.glare; // lightning
  model.update(boat, time, view === 1);
  boat.arm(-3 * design.long, 0, 0, eye).add(boat.pos); // under the hull, so the wake is never seen to start
  wake.update(env, eye.x, eye.z, boat.r, boat.speed, time);
  land.update(env, ocean.storm.value, ocean.haze.value, ocean.tint);
  (wake.mesh.material as THREE.MeshBasicMaterial).color.copy(ocean.tint);
  placeCamera(dt);
  const ships = [...(job?.events?.traffic.ships ?? []), ...harbour.craft];
  sights.update(env, boat, job?.events?.finds ?? [], ships, ocean.haze.value, time, camera.position, ocean.tint);
  sound.update(dt, boat, env, paused || document.hidden, time, ships, facing());
  condition(dt);
  instruments();
  contract();
  chart.draw(boat, env, job?.c.from ?? PORTS[career.port], job?.c.to, $('chart').classList.contains('big'), career.gps, [...career.known, ...career.bought], logbook.entries);
  if ((boat.sunk || (job && job.status !== 'sailing')) && !lost.open && !brief.open) showEnd();
  renderer.render(scene, camera);
});

if (saved) enterPort();
else draw();

// For poking at the simulation from the browser console during development.
if (import.meta.env.DEV) Object.assign(window, { game: { env, sound, sights, get boat() { return boat; }, get job() { return job; }, get career() { return career; }, get harbour() { return harbour; } } });
