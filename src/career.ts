// Money, upkeep, the contracts on offer, and the saved game. No rendering.
import { DAY, HOUR, MORNING, type Weather, darkness, dice, murkAt, seaFor, weatherFrom } from './almanac.ts';
import { type Contract, type Job, legMiles } from './job.ts';
import { type Boat, LIMITS, PART_LABEL, type PartName, STOCK, type Spec } from './sim.ts';
import { PORTS, SAVE, WORLDS, inSight } from './world.ts';

export const PARTS = Object.keys(PART_LABEL) as PartName[];
/** Crowns to bring a part from nothing to new, before the surcharge for broken gear. */
const PRICE: Record<PartName, number> = { main: 300, jib: 220, rig: 500, rudder: 250, hull: 700, pump: 120 };
const WRECKED = 0.3; // work below this condition costs three times as much
/** What free lashed-up repairs get you. Hull and pump get enough to stay afloat, or a broke player could never sail again. */
export const PATCH: Record<PartName, number> = { main: 0.15, jib: 0.15, rig: 0.15, rudder: 0.15, hull: 0.85, pump: 0.5 };
export const EXCESS = 400; // what the insurer leaves you to pay after a sinking
export const TOW = 80;
export const DUES = 1; // an hour in harbour
export const WAGE = 2; // for each deckhand, a minute of play at sea
export const HAND = 80; // kg
export const CHART = 150; // for a chart, which covers a few ports
export const GRIEF = { pay: 150, rep: 12 }; // for each deckhand lost: what the family gets, and what it does to your name
/** Bunks for deckhands. */
export const bunks = (b: Spec) => (b.length < 8 ? 1 : b.length < 12 ? 2 : 3);

/** One career. The seed, clock and trips so far fix the weather and the contracts, so reloading the page cannot reroll them. */
export type Career = { version: 1; seed: number;
  world: number; // which map, see world.ts
  clock: number; // seconds of play since midnight on day 1
  trips: number;
  money: number; port: number; parts: Record<PartName, number>; boat: Spec; rep: number;
  crew: number; // deckhands, besides you
  known: number[]; // ports you have charts of, which are the only ones you get work to
  bought: number[]; // ports on charts bought since the contracts were drawn up, so buying one cannot reroll them
  gps: boolean; // whether the chart shows where you are. Chosen at the start and never changed
};

/** What people make of you, 0 to 100, and the work that opens up. */
export const RANKS = [
  { at: 0, name: 'Unknown', work: '' },
  { at: 15, name: 'Known', work: 'urgent' },
  { at: 35, name: 'Trusted', work: 'delicate' },
  { at: 65, name: 'Renowned', work: 'important' },
];
export const rank = (rep: number) => RANKS.findLast((r) => rep >= r.at)!;
const credit = (c: Career, points: number) => { c.rep = Math.min(100, Math.max(0, c.rep + points)); };

/** What you start with. The boat comes out of it and the rest is your opening purse. */
export const SAVINGS = 1000;
export const price = (b: Spec) => Math.round(90 * b.beam * (b.length / 10) ** 1.6 + 100 * b.draft + 0.06 * b.ballast + 2.86 * b.sail);
/** Starting points for a design: from forgiving to wild. */
export const PLANS: { title: string; about: string; spec: Spec }[] = [
  { title: 'All-rounder', about: 'Does everything fairly well.', spec: STOCK },
  { title: 'Carrier', about: 'Wide and steady. Slower, but passengers love her.', spec: { ...STOCK, name: 'Sandpiper', beam: 3.8, draft: 1.5, ballast: 2200, sail: 44, paint: '#6b2f2a', canvas: '#d9b98c' } },
  { title: 'Flyer', about: 'Narrow, deep and quick. Leans hard, so reef early.', spec: { ...STOCK, name: 'Swift', beam: 2.8, draft: 2.2, ballast: 2300, sail: 56, paint: '#e6e2d6', canvas: '#f7f5ef' } },
  { title: 'Clipper', about: 'Long, so faster on every course. Takes nearly all your savings, and repairs cost more.', spec: { ...STOCK, name: 'Fulmar', length: 12, beam: 3.5, draft: 2.1, ballast: 2700, sail: 66, paint: '#22304f', canvas: '#efe9da' } },
  { title: 'Skimmer', about: 'Light and wide. Planes at 10 knots and more in a strong wind behind the beam, but not with heavy cargo. Overdo the sail and she spins out.', spec: { ...STOCK, name: 'Kingfisher', beam: 4.7, draft: 2.6, ballast: 1200, sail: 68, paint: '#c4532d', canvas: '#e9eef0' } },
];

const sighted = (port: number) => PORTS.flatMap((p, i) => (i !== port && inSight(PORTS[port], p) ? i : []));
/** What you start with charts of: home, the nearest port so that there is work, and whatever is in view. */
const FAR = 3.5; // miles, the longest trip anyone will pay for
const HOME = [...new Set([0, PORTS.reduce((a, p, i) => (i && (!a || legMiles(PORTS[0], p) < legMiles(PORTS[0], PORTS[a])) ? i : a), 0), ...sighted(0)])];

export const newCareer = (seed: number, boat: Spec = STOCK, gps = false): Career => ({
  version: 1, seed, world: 0, clock: MORNING, trips: 0, money: SAVINGS - price(boat), port: 0, boat, rep: 0, crew: 0, known: [...HOME], bought: [], gps,
  parts: { main: 0.85, jib: 0.85, rig: 0.9, rudder: 0.9, hull: 0.96, pump: 0.8 }, // she has had previous owners
});

const GOODS = [
  { goods: 'Lamp glass', kg: 600, fragile: 1.7, rate: 1.3 },
  { goods: 'Tinned fish', kg: 1800, fragile: 0.6, rate: 0.95 },
  { goods: 'Wool', kg: 900, fragile: 0.7, rate: 0.95 },
  { goods: 'Barrels of cider', kg: 1600, fragile: 1.2, rate: 1.1 },
  { goods: 'A church bell', kg: 2200, fragile: 0.4, rate: 1.1 },
  { goods: 'Seed potatoes', kg: 1500, fragile: 0.8, rate: 0.9 },
];
const PEOPLE = [
  { goods: 'Two surveyors', kg: 180, fragile: 0.8, rate: 1.2 },
  { goods: 'A family of five', kg: 380, fragile: 1.2, rate: 1.45 },
  { goods: 'A brass band', kg: 700, fragile: 1, rate: 1.55 },
];
/** Better work for better reputations. */
const SPECIAL = [
  { at: 15, special: 'Urgent', ease: 0.75, extra: 1.7, load: { goods: 'Medicine', kg: 200, fragile: 1, passengers: false } },
  { at: 35, special: 'Delicate', ease: 1, extra: 2, load: { goods: 'A grand piano', kg: 600, fragile: 2.6, passengers: false } },
  { at: 65, special: 'Important', ease: 0.85, extra: 2.6, load: { goods: 'The governor', kg: 300, fragile: 1.8, passengers: true } },
];
const CONTRABAND = ['Unmarked crates', 'Barrels, contents unstated', 'Something under a tarpaulin'];
const tidy = (x: number, step: number) => Math.round(x / step) * step;

/** The weather from now on, and at least three contracts, which stay until midnight. The first is always poor, easy and hard to spoil, so nobody is ever stuck. */
export function board(c: Career): { weather: Weather; contracts: Contract[] } {
  const day = Math.floor(c.clock / DAY), rand = dice(c.seed * 1009 + c.trips * 331 + day * 7);
  const weather = weatherFrom(c.seed, c.clock);
  const sky = dice(c.seed * 2003 + c.trips * 331 + day * 7); // its own dice, so special work does not change the rest
  // Rough, dark or foggy going pays better, judged on what the next few hours hold.
  // Only the next six hours count for wind, or a storm would pay those who are home before it comes.
  const soon = c.clock + 4 * HOUR, ahead = weather.forecast.slice(0, 2);
  const peak = Math.max(...ahead.map((f) => f.kn)), sea = Math.max(...ahead.map((f) => seaFor(f.kn, f.from)));
  const rough = 1 + Math.max(0, peak - 20) / 40 + Math.max(0, sea - 1.6) / 3;
  const blind = 1 + 0.15 * darkness(soon) + 0.2 * Math.max(murkAt(c.seed, c.clock), murkAt(c.seed, soon));
  const from = PORTS[c.port];
  const others = PORTS.filter((p, i) => p !== from && c.known.includes(i) && legMiles(from, p) < FAR).sort((a, b) => legMiles(from, a) - legMiles(from, b));
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
  const minutes = (miles: number, ease: number) => tidy((16 + miles * 18) * ease, 5) * 60;

  const near = legMiles(from, others[0]);
  const contracts: Contract[] = [{
    from, to: others[0], goods: 'Paving stones', kg: 1500, fragile: 0.1, passengers: false,
    pay: tidy(50 + 30 * near, 5), limit: minutes(near, 1.8),
  }];
  const first = pick(others), second = pick(others.filter((p) => p !== first)) ?? first; // you may know only one
  for (const [to, passengers] of [[first, false], [second, rand() < 0.6]] as const) {
    const { rate, ...load } = pick(passengers ? PEOPLE : GOODS.filter((g) => g.goods !== contracts.at(-1)!.goods));
    const miles = legMiles(from, to);
    contracts.push({ from, to, ...load, passengers, pay: tidy((60 + 105 * miles) * rate * rough * blind, 5), limit: minutes(miles, 1) });
  }
  for (const { load, ease, extra, at, special } of SPECIAL) {
    if (c.rep < at) break;
    const to = others[Math.floor(sky() * others.length)], miles = legMiles(from, to);
    contracts.push({ from, to, ...load, special, pay: tidy((60 + 105 * miles) * extra * rough * blind, 5), limit: minutes(miles, ease) });
  }
  const shady = dice(c.seed * 5003 + c.trips * 331 + day * 7);
  if (shady() < 1 / 3) {
    const to = others[Math.floor(shady() * others.length)], miles = legMiles(from, to);
    contracts.push({
      from, to, goods: CONTRABAND[Math.floor(shady() * CONTRABAND.length)], kg: 500, fragile: 1, passengers: false, special: 'No questions asked', contraband: true,
      pay: tidy((60 + 105 * miles) * 2.5 * rough * blind, 5), limit: minutes(miles, 1),
    });
  }
  return { weather, contracts };
}

/** A bigger boat has bigger bills. */
const pointPrice = (c: Career, name: PartName, health: number) => (PRICE[name] / 100) * (price(c.boat) / price(STOCK)) * (health < WRECKED - 1e-9 ? 3 : 1);
/** What the yard will do for up to `budget` crowns: where it leaves the part, and the bill. */
export function quote(c: Career, name: PartName, budget = Infinity) {
  let health = c.parts[name], bill = 0;
  while (health < 1) {
    const step = Math.min(0.01, 1 - health), cost = pointPrice(c, name, health) * (step / 0.01);
    if (Math.ceil(bill + cost) > budget) break;
    bill += cost;
    health = 1 - health - step < 1e-6 ? 1 : health + step;
  }
  return { health, bill: Math.ceil(bill) };
}
/** Repair a part as far as the money goes. */
export function repair(c: Career, name: PartName) {
  const { health, bill } = quote(c, name, Math.max(0, c.money));
  c.parts[name] = health;
  c.money -= bill;
}

/** The ports on the chart for sale here: three you lack, or the last four together. The nearest first, but each within a trip of one you will know by then. */
export function chartFor(c: Career) {
  const have = [...c.known, ...c.bought], left = PORTS.length - have.length, sale: number[] = [];
  const off = (i: number) => legMiles(PORTS[c.port], PORTS[i]);
  while (sale.length < (left === 4 ? 4 : 3)) {
    const next = PORTS.map((_, i) => i).filter((i) => !have.includes(i) && have.some((k) => legMiles(PORTS[k], PORTS[i]) < FAR));
    if (!next.length) break;
    const nearest = next.reduce((a, i) => (off(i) < off(a) ? i : a));
    have.push(nearest);
    sale.push(nearest);
  }
  return sale;
}
/** Buy it. Work to those ports comes with the next contracts. */
export function buyChart(c: Career) {
  const ports = chartFor(c);
  if (c.money < CHART || !ports.length) return;
  c.money -= CHART;
  c.bought.push(...ports);
}
/** New contracts are being drawn up: count the charts you bought, and any ports in view. */
function survey(c: Career) {
  c.known = [...new Set([...c.known, ...c.bought, ...sighted(c.port)])];
  c.bought = [];
}

function dock(c: Career, job: Job, condition: (name: PartName) => number) {
  for (const name of PARTS) c.parts[name] = Math.max(PATCH[name], condition(name));
  c.trips++;
  c.clock = Math.round(c.clock + job.time) + HOUR; // an hour to tie up and unload
  survey(c);
}

/** What the crew are owed, however the trip went. */
export const wages = (c: Career, job: Job) => Math.round((c.crew * WAGE * job.time) / 60);

/** Settle up for anyone who did not come home. */
function mourn(c: Career, b: Boat) {
  c.money -= GRIEF.pay * b.missing;
  credit(c, -GRIEF.rep * b.missing);
  c.crew -= b.missing;
}

/** Close a finished contract: pay, damage, and where you wake up tomorrow. Returns the change in crowns. */
export function settle(c: Career, job: Job, b: Boat) {
  const sunk = job.status === 'sunk';
  const change = (sunk ? -EXCESS : job.status === 'caught' ? job.bonus - job.c.pay : job.earned + job.bonus) - job.fines - wages(c, job) - GRIEF.pay * b.missing;
  c.money += change + GRIEF.pay * b.missing; // mourn() takes that part
  mourn(c, b);
  // a sinking or a fine can leave you in debt, which later pay works off
  const care = job.cargo >= 0.9 ? 4 : job.cargo >= 0.6 ? 2 : 0;
  credit(c, { sailing: 0, delivered: job.c.contraband ? 0 : care + (job.c.special ? 2 : 0), late: -4, ruined: -6, sunk: -10, caught: -15 }[job.status] + (job.events?.deeds ?? 0));
  if (!sunk) c.port = PORTS.indexOf(job.c.to);
  // The replacement is never better than the boat you lost, or sinking would be the cheap way to refit.
  dock(c, job, (name) => (sunk ? Math.min(0.7, c.parts[name]) : b.parts[name].health));
  if (sunk) c.clock += untilMorning(c); // no boat before then
  return change;
}
/** Towed back to where you started. The damage stays. */
export function giveUp(c: Career, b: Boat, job: Job) {
  c.money += job.bonus - TOW - job.fines - wages(c, job);
  mourn(c, b);
  credit(c, -4 + (job.events?.deeds ?? 0));
  dock(c, job, (name) => b.parts[name].health);
}
/** Seconds to the next seven o'clock. */
export const untilMorning = (c: Career) => DAY - ((c.clock - MORNING + DAY) % DAY);
export const dues = (c: Career, seconds: number) => Math.min(Math.ceil(seconds / HOUR) * DUES, Math.max(0, c.money));
/** Sit in port for the light, the wind or the tide. Free if you cannot pay. */
export function wait(c: Career, seconds: number) {
  const today = Math.floor(c.clock / DAY);
  c.money -= dues(c, seconds);
  c.clock += seconds;
  if (Math.floor(c.clock / DAY) > today) survey(c);
}

const sound = (b: Spec) =>
  typeof b.name === 'string' && b.name.length <= 24 && [b.paint, b.canvas].every((c) => /^#[0-9a-f]{6}$/i.test(c)) &&
  (Object.keys(LIMITS) as (keyof typeof LIMITS)[]).every((k) => Number.isFinite(b[k]) && b[k] >= LIMITS[k][0] && b[k] <= LIMITS[k][1]);
/** The saved career, or null if there is none or it does not make sense. */
export function parse(text: string | null): Career | null {
  if (!text) return null;
  try {
    const s = JSON.parse(text);
    s.boat ??= STOCK; // careers from before you could design a boat
    s.boat.length ??= STOCK.length;
    s.gps = s.gps === true;
    s.crew ??= 0;
    s.known ??= PORTS.map((_, i) => i); // before charts were sold, everyone had them all
    s.bought ??= [];
    if (s.known.length === 0) s.known = [...HOME]; // a new career, whose world did not exist until now
    s.world ??= 0;
    s.rep ??= 0; // and before anyone had heard of you
    if (s.day > 0) { // from before there was a clock
      s.clock ??= (s.day - 1) * DAY + MORNING;
      s.trips ??= s.day;
      delete s.day;
    }
    const whole = [s.seed, s.world, s.clock, s.trips, s.money, s.port, s.rep, s.crew].every(Number.isInteger);
    const parts = PARTS.every((n) => Number.isFinite(s.parts?.[n]) && s.parts[n] > 0 && s.parts[n] <= 1);
    const charts = [s.known, s.bought].every((l) => Array.isArray(l) && l.every((i) => Number.isInteger(i) && i >= 0 && i < PORTS.length)) && s.known.includes(s.port) && s.known.some((i: number) => i !== s.port);
    return s.version === 1 && whole && s.world >= 0 && s.world <= WORLDS && charts && parts && sound(s.boat) && s.crew >= 0 && s.crew <= bunks(s.boat) && s.clock >= 0 && s.trips >= 0 && s.rep >= 0 && s.rep <= 100 && s.port >= 0 && s.port < PORTS.length ? s : null;
  } catch {
    return null;
  }
}
export function load() {
  try { return parse(localStorage.getItem(SAVE)); } catch { return null; }
}
/** False when the browser refuses to store it. */
export function save(c: Career) {
  try { localStorage.setItem(SAVE, JSON.stringify(c)); return true; } catch { return false; }
}
