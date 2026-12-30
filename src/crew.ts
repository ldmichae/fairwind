// The people aboard: who does what, how they get there, and what becomes of them when they fall in. No rendering.
import type { Boat, Sail } from './sim.ts';

export type Job = 'helm' | 'pump' | 'main' | 'jib' | 'aft' | 'fore' | 'rest'; // aft and fore are the two pairs of oars
type Spot = { x: number; z: number };
export type Hand = Spot & { // where on deck, on a hull drawn 10 m long
  job: Job;
  there: boolean; // at work, not still on the way
  path: Spot[];
  goal: string;
  swim: { x: number; z: number; time: number } | null; // in the water, in the world, for so many seconds
};
export type Post = Exclude<Job, 'pump'>;
/** Where each job is done. A second and third hand stand further along. */
export const PLACES: Record<Post, { at: [number, number]; next: [number, number] }> = {
  helm: { at: [-3.1, 0.68], next: [0, 0] }, rest: { at: [-2.6, -0.7], next: [-0.75, 0] },
  main: { at: [0.45, 0.3], next: [0.1, -0.62] }, jib: { at: [3.7, 0.12], next: [-0.7, -0.2] }, aft: { at: [-1.95, 0], next: [0, 0] }, fore: { at: [3.5, 0], next: [0, 0] },
};
export const COCKPIT = -1.75; // people aft of here sit low, behind the coamings
const WALK = 1.3; // m/s on a level deck

export const hand = (job: Post): Hand => ({ job, x: PLACES[job].at[0], z: PLACES[job].at[1], there: true, path: [], goal: '', swim: null });
/** Pumping is done from where you sit: the tiller for you, and the cockpit seats for a deckhand. */
export const postOf = (h: Hand, i: number): Post => (h.job !== 'pump' ? h.job : i ? 'rest' : 'helm');
export const jobOf = (b: Boat, s: Sail): Job => (s === b.main ? 'main' : 'jib');

/** Share out the work. Deckhands do it, and you keep the tiller unless it is locked or something would be left with nobody. */
export function assign(b: Boat) {
  const [you, ...rest] = b.crew, deck = rest.filter((h) => !h.swim), jobs: Job[] = [], workers = deck.length + +(b.locked && !b.steering);
  if (b.wantsPump) jobs.push('pump');
  const spare = Math.max(1, workers - jobs.length);
  if (b.hauling.length) {
    const second = b.hauling.length > 1 ? Math.floor(spare / 2) : 0;
    b.hauling.forEach((s, i) => { for (let n = 0; n < (i ? second : spare - second); n++) jobs.push(jobOf(b, s)); });
  } else if (b.bare) {
    // Alone and moving, you are better off at the tiller, unless you mean to row.
    const way = Math.abs(b.speed);
    if (workers || way < 1 || (way < 2.4 && (b.oars.ahead || b.oars.turn))) jobs.push('aft');
    if (spare > 1) jobs.push('fore');
  }
  const mine = jobs[deck.length]; // the first job there is no deckhand for
  you.job = mine && !(b.steering && mine !== 'aft') ? mine : 'helm';
  // Whoever is already doing a job stays with it.
  const todo = jobs.slice(0, deck.length), idle = deck.filter((h) => { const i = todo.indexOf(h.job); if (i >= 0) todo.splice(i, 1); return i < 0; });
  for (const h of idle) h.job = todo.shift() ?? 'rest';
}

/** Everyone on the move goes a step further: along the high side deck, not through the cabin. */
export function walk(b: Boat, dt: number, lean: number, sea: number) {
  const pace = lean > 60 ? 0 : (WALK * dt) / (1 + lean / 25 + 0.15 * sea) / b.design.long;
  b.crew.forEach((h, i) => {
    if (h.swim) return;
    const post = postOf(h, i), { at, next } = PLACES[post], nth = b.crew.slice(0, i).filter((o, n) => postOf(o, n) === post && !o.swim).length, to = { x: at[0] + next[0] * nth, z: at[1] + next[1] * nth }, goal = post + nth;
    if (goal !== h.goal) {
      h.goal = goal;
      const side = b.heel > 0 ? -1 : 1, along = (x: number) => ({ x, z: side * Math.max(0, b.design.halfBeam(x) - 0.32) });
      const out = (x: number) => x > COCKPIT;
      h.path = out(h.x) || out(to.x) ? [...(Math.abs(h.x - to.x) > 1 ? [along(Math.max(-1.7, Math.min(2.6, h.x))), along(0.4), along(Math.max(-1.7, Math.min(2.6, to.x)))] : []), to] : [to];
      // Leave out the corner amidships unless they go past it.
      if (h.path.length === 4 && (h.x - 0.4) * (to.x - 0.4) > 0) h.path.splice(1, 1);
    }
    let left = pace;
    while (h.path.length && left > 0) {
      const p = h.path[0], dx = p.x - h.x, dz = p.z - h.z, d = Math.hypot(dx * b.design.long, dz) / b.design.long;
      const k = d <= left ? 1 : left / d;
      h.x += dx * k;
      h.z += dz * k;
      left -= d;
      if (k === 1) h.path.shift();
    }
    h.there = !h.path.length;
  });
}

/** Chance a second of going over the side. Leaning far over and taking heavy water do it, and hardly ever to those in the cockpit. */
export const peril = (h: Hand, lean: number, slam: number) =>
  (0.06 * Math.max(0, (lean - 30) / 30) ** 1.5 + 0.04 * Math.max(0, slam - 0.5)) * (h.x > COCKPIT ? 1 : 0.1);
/** Seconds someone lasts in the water. */
export const lasts = (sea: number) => Math.max(180, 420 - 60 * Math.max(0, sea - 1));
