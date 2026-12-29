import * as THREE from 'three';
import { Chart } from './chart.ts';
import { Job, depart } from './job.ts';
import { Land, fog } from './land.ts';
import { BoatModel } from './model.ts';
import { Ocean, SUN, Wake } from './ocean.ts';
import { Boat, DEG, DT, Env, HULL_VOL, KN, MAX_RUDDER, PART_LABEL, type PartName, helm, newWater, reefName, wrap } from './sim.ts';
import { BERTH, PORTS, seabed } from './world.ts';

const $ = (id: string) => document.getElementById(id)!;
const clamp = THREE.MathUtils.clamp;

const env = new Env({ windKn: 14 });
env.seabed = seabed;
let boat = new Boat();
let job = new Job();
let working = false; // on the contract, rather than sailing for fun
let hold: number | null = null; // heading being held

// --- Scene ---
const renderer = new THREE.WebGLRenderer({ antialias: true });
let sharpness = Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(sharpness);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 9000);
const ocean = new Ocean();
const wake = new Wake();
const model = new BoatModel();
const land = new Land();
const chart = new Chart(document.querySelector('#chart canvas')!);
scene.fog = fog;
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.position.copy(SUN);
const hemi = new THREE.HemisphereLight(0xc4dbe6, 0x2c4a52, 1.6);
scene.add(land.group, ocean.group, wake.mesh, model.group, sun, hemi);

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
$('quit').addEventListener('click', () => { menu.close(); reset(); });
$('restart').addEventListener('click', () => {
  menu.close();
  if (!working) return launch();
  const { weather } = job;
  job = new Job();
  job.weather = weather;
  begin();
});
function begin() {
  working = true;
  job.weather.apply(env, 0);
  // The sea has had all night to settle to this wind.
  env.seaKn = env.windKn;
  env.seaFrom = env.windFrom;
  launch();
  boat.cargo = job.kg;
}
$('take').addEventListener('click', () => { begin(); brief.close(); });
$('free').addEventListener('click', () => {
  for (const s of document.querySelectorAll('#conditions input')) s.dispatchEvent(new Event('input'));
  launch();
  brief.close();
});
$('again').addEventListener('click', () => reset());
const brief = $('brief') as HTMLDialogElement;
brief.addEventListener('cancel', (e) => e.preventDefault());
/** Back at the first port, looking at a new contract. */
function reset() {
  lost.close();
  working = false;
  job = new Job();
  launch();
  offer();
  if (!brief.open) brief.showModal();
}
function launch() {
  boat = new Boat();
  depart(boat, PORTS[0], env);
  hold = null;
  wake.clear();
  camYaw = boat.heading;
}
const dropped = () => boat.main.reef === boat.main.reefs.length - 1 && boat.jib.reef === boat.jib.reefs.length - 1;
const press: Record<string, () => void> = {
  KeyH: () => { hold = hold === null ? boat.heading : null; },
  KeyT: () => { boat.autoTrim = !boat.autoTrim; },
  Digit1: () => { boat.main.reef = (boat.main.reef + 1) % boat.main.reefs.length; },
  Digit2: () => { boat.jib.reef = (boat.jib.reef + 1) % boat.jib.reefs.length; },
  Space: () => {
    const up = dropped();
    boat.main.reef = up ? 0 : boat.main.reefs.length - 1;
    boat.jib.reef = up ? 0 : boat.jib.reefs.length - 1;
  },
  KeyC: () => { view = (view + 1) % 3; },
  Escape: () => {
    held.clear();
    $('menu-text').textContent = working
      ? 'Restart sails this contract again from port with the same forecast. Quit gives it up and shows you a new one.'
      : 'Restart puts you back in port. Quit takes you to the contract.';
    menu.showModal();
  },
};
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if ((e.target as HTMLElement).tagName === 'SUMMARY' && e.code === 'Space') return;
  if (e.target instanceof HTMLInputElement && e.code.startsWith('Arrow')) return;
  // Without this the browser would close the pause menu with the same press, or a held key, that opened it.
  if (e.code === 'Escape' && (!menu.open || e.repeat)) e.preventDefault();
  if (lost.open || brief.open || menu.open) return;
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
  pitch = clamp(pitch + e.movementY * 0.004, 0.03, 1.4);
});
renderer.domElement.addEventListener('wheel', (e) => { zoom = clamp(zoom * Math.exp(e.deltaY * 0.001), 9, 90); }, { passive: true });

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const slider = (id: string, show: (v: number) => string, set: (v: number) => void) => {
  const el = $(id) as HTMLInputElement;
  const apply = () => { set(+el.value); $(id + '-o').textContent = show(+el.value); };
  el.addEventListener('input', apply);
  apply();
};
slider('wind', (v) => `${v} kn`, (v) => { env.windKn = v; });
slider('from', (v) => `${COMPASS[Math.round(v / 45) % 8]} ${v}°`, (v) => { env.windFrom = v * DEG; });
slider('gust', (v) => `±${v}%`, (v) => { env.gust = v / 100; });
slider('fetch', (v) => `${v} km`, (v) => { env.fetchKm = v; });

function control(dt: number) {
  const steer = (held.has('KeyD') || held.has('ArrowRight') ? 1 : 0) - (held.has('KeyA') || held.has('ArrowLeft') ? 1 : 0);
  if (steer) hold = null;
  const want = steer ? steer * MAX_RUDDER : hold === null ? 0 : helm(boat, hold);
  boat.rudder += clamp(want - boat.rudder, -1.2 * dt, 1.2 * dt);

  boat.pumping = held.has('KeyP');

  const haul = (sail: typeof boat.main, inKeys: string[], outKeys: string[]) => {
    const d = +outKeys.some((k) => held.has(k)) - +inKeys.some((k) => held.has(k));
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
const BROKEN: Record<PartName, string> = { main: 'Torn', jib: 'Torn', rig: 'Down', rudder: 'Jammed', hull: 'Stove in' };
// Loads come in short peaks, so hold each one long enough to read.
const strain: Record<PartName, number> = { main: 0, jib: 0, rig: 0, rudder: 0, hull: 0 };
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
  show('flood', boat.flood / (HULL_VOL * 0.85), `${Math.round(boat.flood * 1000)} L`, boat.flood > 1);
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const compass = (rad: number) => COMPASS[((Math.round(rad / (Math.PI / 4)) % 8) + 8) % 8];
const miles = (m: number) => `${(m / 1852).toFixed(1)} mi`;
function offer() {
  $('brief-title').textContent = `${job.from.name} to ${job.to.name}`;
  $('brief-terms').textContent = `${job.goods}, ${job.kg} kg. Pays ${job.pay} crowns, less for damaged goods and nothing after ${job.limit / 60} minutes. About ${miles(Math.hypot(job.to.x - job.from.x, job.to.z - job.from.z))} as the gull flies.`;
  $('forecast').querySelector('tbody')!.replaceChildren(...job.weather.forecast.map((f) => {
    const tr = document.createElement('tr'), when = document.createElement('th');
    when.scope = 'row';
    when.textContent = f.t ? `In ${f.t / 60} minutes` : 'Now';
    tr.append(when);
    for (const s of [`${Math.round(f.kn - f.sure)} to ${Math.round(f.kn + f.sure)} kn`, compass(f.from)]) tr.insertCell().textContent = s;
    return tr;
  }));
}
function contract() {
  $('job').hidden = !working;
  $('conditions').hidden = working;
  if (!working) return;
  text('job-to', `${job.goods} to ${job.to.name}`);
  text('job-time', clock(Math.max(0, job.limit - job.time)));
  text('job-dist', job.distance(boat) > 900 ? miles(job.distance(boat)) : `${job.distance(boat).toFixed(0)} m`);
  const brg = Math.atan2(job.to.x - boat.pos.x, boat.pos.z - job.to.z) / DEG;
  text('job-brg', `${String(Math.round(brg + 360) % 360).padStart(3, '0')}°`);
  text('job-cargo', `${Math.round(job.cargo * 100)}%`);
  text('job-wind', `${env.windKn.toFixed(0)} kn ${compass(env.windFrom)}`);
  text('job-sea', `${env.hs.toFixed(1)} m`);
}
/** How it ended, and why. */
function showEnd() {
  const { hull, hatch } = boat.leaked, share = Math.round((100 * hull) / (hull + hatch));
  const rocks = boat.log.some((l) => l.text.startsWith('Struck'));
  const why = share > 50
    ? rocks ? `${share}% of the water came through the hull after it struck the bottom. Pale water on the chart and around you is shallow.` : `${share}% of the water came through the damaged hull${share < 95 ? ' and the rest down the hatch as it settled' : ''}. Slower, gentler sailing in steep seas saves the hull, and pumping early buys time.`
    : `${100 - share}% of the water came down the hatch while the boat lay on its side. Less sail, and keeping steep waves off the beam, keeps it upright.`;
  const ends = {
    sailing: ['Your boat has sunk', why],
    sunk: ['Lost with all cargo', `${why} The contract pays nothing.`],
    delivered: [`Delivered to ${job.to.name}`, `${job.earned} crowns for cargo in ${Math.round(job.cargo * 100)}% condition, with ${clock(job.limit - job.time)} to spare.`],
    late: ['Too late', `The buyer in ${job.to.name} gave up waiting. You were ${miles(job.distance(boat))} away. The contract pays nothing.`],
    ruined: ['Cargo ruined', 'Too much of it was smashed or soaked to be worth delivering. Lying over past 35° throws it about, and water in the hold spoils it.'],
  };
  const [title, body] = ends[job.status];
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
  if (boat.sunk || brief.open || lost.open || menu.open) return '';
  const heel = Math.abs(boat.heel) / DEG, off = Math.abs(boat.aw.angle) / DEG;
  if (heel > 70) return 'Knocked down. Hang on.';
  if (boat.aground > 0 && boat.vel.length() < 0.5) return 'Aground. Try turning the sails to the wind to pull off, or press Esc to give up.';
  if (boat.flood > 0.15 && !boat.pumping) return `${(boat.flood * 1000).toFixed(0)} litres aboard. Hold P to pump.`;
  if (boat.parts.rig.health === 0) return 'The mast is gone. You are adrift. Press Esc to give up.';
  for (const name of ['main', 'jib', 'rig'] as const)
    if (strain[name] > 1 && boat.parts[name].health > 0) return `${PART_LABEL[name]} is overloaded. Reef, or ease the sheets.`;
  if (strain.rudder > 1 && boat.parts.rudder.health > 0) return 'Rudder is straining. Steer gently or slow down.';
  if (boat.parts.rudder.health === 0) return 'Rudder jammed. Steer with the sails: ease the main to bear away, ease the jib to turn upwind.';
  const near = working && job.distance(boat) < 450;
  if (near && job.distance(boat) < BERTH && boat.vel.length() > 2.5 * KN) return 'Too fast to berth. Get below 2.5 knots.';
  if (near && dropped()) return boat.speed < 0.6 && job.distance(boat) > BERTH ? 'Stopped short. Press 2 to set the jib and creep in.' : '';
  if (near) return 'Coming in. Drop sail with Space and coast to the orange buoys.';
  if (dropped()) return env.windKn > 30 ? '' : 'No sail up. Press Space to set sail.';
  if (env.windKn < 3) return 'Hardly any wind. Raise it with the slider.';
  if (heel > 33) return 'Overpowered. Reef with 1 and 2, or ease the sheets.';
  if (off < 24 && boat.speed < 1.2) return 'In irons. Hold A or D until the wind is off to one side.';
  if (off < 24) return 'Too close to the wind. Bear away.';
  if (boat.autoTrim) return '';
  for (const [s, name, haul, ease] of [[boat.main, 'Mainsail', 'W', 'S'], [boat.jib, 'Jib', 'E', 'Q']] as const) {
    if (s.reefs[s.reef] === 0) continue;
    if (s.aoa < 8 * DEG && s.sheet > s.min + 0.02) return `${name} is flapping. Haul in with ${haul}.`;
    if (s.aoa > 38 * DEG && s.sheet < s.max - 0.02) return `${name} is stalled. Ease it with ${ease}.`;
  }
  return '';
}
const text = (id: string, s: string) => { const el = $(id); if (el.textContent !== s) el.textContent = s; };
const turn = (id: string, y: number, a: number) => $(id).setAttribute('transform', `translate(0 ${y}) rotate(${a / DEG})`);
function instruments() {
  const heel = Math.round(boat.heel / DEG);
  text('kn', (boat.speed / KN).toFixed(1));
  text('hdg', `${String(Math.round(boat.heading / DEG) % 360).padStart(3, '0')}°`);
  text('heel', heel ? `${Math.abs(heel)}° ${heel < 0 ? 'port' : 'stbd'}` : '0°');
  text('aws', `${(boat.aw.speed / KN).toFixed(0)} kn`);
  const gone = boat.parts.rig.health === 0;
  text('main', gone ? 'Gone' : boat.parts.main.health === 0 ? 'Torn' : reefName(boat.main));
  text('jib', gone ? 'Gone' : boat.parts.jib.health === 0 ? 'Torn' : reefName(boat.jib));
  text('trim', boat.autoTrim ? 'Auto' : 'Manual');
  text('helm', hold === null ? 'By hand' : `Hold ${String(Math.round(hold / DEG) % 360).padStart(3, '0')}°`);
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
  camYaw += wrap(boat.heading - camYaw) * Math.min(1, dt * 1.5);
  if (view === 1 && !boat.sunk) {
    boat.arm(-4.4, 2.9, 0, eye).add(boat.pos);
    camera.up.copy(up).lerp(boat.u, 0.6).normalize(); // follow some of the roll: all of it is sickening
    const a = boat.heading + (yaw - 0.5);
    look.set(eye.x + 20 * Math.sin(a), eye.y - 20 * (pitch - 0.28) - 1, eye.z - 20 * Math.cos(a));
  } else {
    camera.up.copy(up);
    const a = (view === 2 ? 0 : camYaw) + (view === 2 ? 0 : yaw), p = view === 2 ? 1.5 : pitch, d = view === 2 ? zoom * 3 : zoom;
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
  keepUp(now - last);
  last = now;
  time += dt;
  const paused = brief.open || menu.open || (lost.open && !boat.sunk);
  for (owed = paused ? 0 : owed + dt; owed >= DT; owed -= DT) {
    control(DT);
    env.update(DT, boat.pos.x, boat.pos.z);
    boat.step(DT, env);
    if (working) job.update(DT, boat, env);
  }
  ocean.update(env, boat.pos.x, boat.pos.z, time);
  sun.intensity = 2.6 - 1.9 * ocean.storm.value;
  hemi.intensity = 1.6 - 0.5 * ocean.storm.value;
  model.update(boat, time);
  boat.arm(-4.6, 0, 0, eye).add(boat.pos);
  wake.update(env, eye.x, eye.z, boat.r, boat.speed, time);
  land.update(env, ocean.storm.value);
  placeCamera(dt);
  condition(dt);
  instruments();
  contract();
  chart.draw(boat, env.windFrom, working ? job.to : null);
  if ((boat.sunk || job.status !== 'sailing') && !lost.open && !brief.open) showEnd();
  renderer.render(scene, camera);
});

reset();

// For poking at the simulation from the browser console during development.
if (import.meta.env.DEV) Object.assign(window, { game: { env, get boat() { return boat; }, get job() { return job; } } });
