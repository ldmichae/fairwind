// Money, upkeep, the contracts on offer, and the saved game. No rendering.
import { type Contract, type Job, Weather, legMiles } from './job.ts';
import { type Boat, LIMITS, PART_LABEL, type PartName, STOCK, type Spec } from './sim.ts';
import { PORTS } from './world.ts';

export const PARTS = Object.keys(PART_LABEL) as PartName[];
/** Crowns to bring a part from nothing to new, before the surcharge for broken gear. */
const PRICE: Record<PartName, number> = { main: 300, jib: 220, rig: 500, rudder: 250, hull: 700, pump: 120 };
const WRECKED = 0.3; // work below this condition costs three times as much
/** What free lashed-up repairs get you. Hull and pump get enough to stay afloat, or a broke player could never sail again. */
export const PATCH: Record<PartName, number> = { main: 0.15, jib: 0.15, rig: 0.15, rudder: 0.15, hull: 0.85, pump: 0.5 };
export const EXCESS = 400; // what the insurer leaves you to pay after a sinking
export const TOW = 80;
export const DUES = 10; // a night in harbour

/** One career. The seed and day fix the weather and the contracts, so reloading the page cannot reroll them. */
export type Career = { version: 1; seed: number; day: number; money: number; port: number; parts: Record<PartName, number>; boat: Spec };

/** What you start with. The boat comes out of it and the rest is your opening purse. */
export const SAVINGS = 1000;
export const price = (b: Spec) => Math.round(90 * b.beam + 100 * b.draft + 0.06 * b.ballast + 2.86 * b.sail);
/** Starting points for a design: an all-rounder, a steady shoal-draft carrier, and a fast one that needs watching. */
export const PLANS: { title: string; about: string; spec: Spec }[] = [
  { title: 'All-rounder', about: 'Does everything fairly well.', spec: STOCK },
  { title: 'Carrier', about: 'Wide and steady. Slower, but passengers love her.', spec: { ...STOCK, name: 'Sandpiper', beam: 3.8, draft: 1.5, ballast: 2200, sail: 44, paint: '#6b2f2a', canvas: '#d9b98c' } },
  { title: 'Flyer', about: 'Narrow, deep and quick. Leans hard, so reef early.', spec: { ...STOCK, name: 'Swift', beam: 2.8, draft: 2.2, ballast: 2300, sail: 56, paint: '#e6e2d6', canvas: '#f7f5ef' } },
];

export const newCareer = (seed: number, boat: Spec = STOCK): Career => ({
  version: 1, seed, day: 1, money: SAVINGS - price(boat), port: 0, boat,
  parts: { main: 0.85, jib: 0.85, rig: 0.9, rudder: 0.9, hull: 0.96, pump: 0.8 }, // she has had previous owners
});

/** Repeatable random numbers (mulberry32). */
export function dice(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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
const tidy = (x: number, step: number) => Math.round(x / step) * step;

/** Today's weather and three contracts. The first is always poor, easy and hard to spoil, so nobody is ever stuck. */
export function board(c: Career): { weather: Weather; contracts: Contract[] } {
  const rand = dice(c.seed * 1009 + c.day);
  const weather = new Weather(rand);
  const from = PORTS[c.port];
  const others = PORTS.filter((p) => p !== from).sort((a, b) => legMiles(from, a) - legMiles(from, b));
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
  const minutes = (miles: number, ease: number) => tidy((12 + miles * 18) * ease, 5) * 60;

  const near = legMiles(from, others[0]);
  const contracts: Contract[] = [{
    from, to: others[0], goods: 'Paving stones', kg: 1500, fragile: 0.1, passengers: false,
    pay: tidy(50 + 30 * near, 5), limit: minutes(near, 1.8),
  }];
  const first = pick(others), second = pick(others.filter((p) => p !== first));
  for (const [to, passengers] of [[first, false], [second, rand() < 0.6]] as const) {
    const { rate, ...load } = pick(passengers ? PEOPLE : GOODS.filter((g) => g.goods !== contracts.at(-1)!.goods));
    const miles = legMiles(from, to), danger = 1 + Math.max(0, weather.peak - 20) / 40;
    contracts.push({ from, to, ...load, passengers, pay: tidy((60 + 105 * miles) * rate * danger, 5), limit: minutes(miles, 1) });
  }
  return { weather, contracts };
}

const pointPrice = (name: PartName, health: number) => (PRICE[name] / 100) * (health < WRECKED - 1e-9 ? 3 : 1);
/** What the yard will do for up to `budget` crowns: where it leaves the part, and the bill. */
export function quote(c: Career, name: PartName, budget = Infinity) {
  let health = c.parts[name], bill = 0;
  while (health < 1) {
    const step = Math.min(0.01, 1 - health), price = pointPrice(name, health) * (step / 0.01);
    if (Math.ceil(bill + price) > budget) break;
    bill += price;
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

function dock(c: Career, condition: (name: PartName) => number) {
  for (const name of PARTS) c.parts[name] = Math.max(PATCH[name], condition(name));
  c.day++;
}

/** Close a finished contract: pay, damage, and where you wake up tomorrow. Returns the change in crowns. */
export function settle(c: Career, job: Job, b: Boat) {
  const sunk = job.status === 'sunk';
  const change = sunk ? -EXCESS : job.earned;
  c.money += change; // a sinking can leave you in debt, which later pay works off
  if (!sunk) c.port = PORTS.indexOf(job.c.to);
  // The replacement is never better than the boat you lost, or sinking would be the cheap way to refit.
  dock(c, (name) => (sunk ? Math.min(0.7, c.parts[name]) : b.parts[name].health));
  return change;
}
/** Towed back to where you started. The damage stays. */
export function giveUp(c: Career, b: Boat) {
  c.money -= TOW;
  dock(c, (name) => b.parts[name].health);
}
/** Sit out a day for different weather and contracts. Free if you cannot pay. */
export function wait(c: Career) {
  c.money -= Math.min(DUES, Math.max(0, c.money));
  c.day++;
}

const KEY = 'fairwind-career';
const sound = (b: Spec) =>
  typeof b.name === 'string' && b.name.length <= 24 && [b.paint, b.canvas].every((c) => /^#[0-9a-f]{6}$/i.test(c)) &&
  (Object.keys(LIMITS) as (keyof typeof LIMITS)[]).every((k) => Number.isFinite(b[k]) && b[k] >= LIMITS[k][0] && b[k] <= LIMITS[k][1]);
/** The saved career, or null if there is none or it does not make sense. */
export function parse(text: string | null): Career | null {
  if (!text) return null;
  try {
    const s = JSON.parse(text);
    s.boat ??= STOCK; // careers from before you could design a boat
    const whole = [s.seed, s.day, s.money, s.port].every(Number.isInteger);
    const parts = PARTS.every((n) => Number.isFinite(s.parts?.[n]) && s.parts[n] > 0 && s.parts[n] <= 1);
    return s.version === 1 && whole && parts && sound(s.boat) && s.day > 0 && s.port >= 0 && s.port < PORTS.length ? s : null;
  } catch {
    return null;
  }
}
export function load() {
  try { return parse(localStorage.getItem(KEY)); } catch { return null; }
}
/** False when the browser refuses to store it. */
export function save(c: Career) {
  try { localStorage.setItem(KEY, JSON.stringify(c)); return true; } catch { return false; }
}
