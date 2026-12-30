import type { Weather } from './almanac.ts';
import { type Contract, Job, depart } from './job.ts';
import { Boat, DEG, DT, Env, helm, wrap } from './sim.ts';
import { BERTH, type Port, WORLD, seabed } from './world.ts';

export function run(b: Boat, e: Env, seconds: number, steer?: number, each?: () => void) {
  for (let t = 0; t < seconds; t += DT) {
    if (steer !== undefined) b.rudder = helm(b, steer);
    e.update(DT, b.pos.x, b.pos.z);
    b.step(DT, e);
    each?.();
  }
}

const STEP = 50;
const clear = (x: number, z: number) => {
  for (const [i, j] of [[0, 0], [45, 0], [-45, 0], [0, 45], [0, -45]]) if (seabed.ground(x + i, z + j) > -5) return false;
  return true;
};
type Spot = { x: number; z: number };
const sees = (p: Spot, q: Spot) => {
  const d = Math.hypot(q.x - p.x, q.z - p.z);
  for (let s = 0; s < d; s += 40) if (!clear(p.x + ((q.x - p.x) * s) / d, p.z + ((q.z - p.z) * s) / d)) return false;
  return true;
};
/** Waypoints through deep water from one port to another. */
export function route(a: Port, b: Port) {
  const nx = Math.floor((WORLD.nx * WORLD.cell) / STEP), nz = Math.floor((WORLD.nz * WORLD.cell) / STEP);
  const X = (n: number) => WORLD.x0 + (n % nx) * STEP, Z = (n: number) => WORLD.z0 + Math.floor(n / nx) * STEP;
  const out = (p: Port, d: number) => ({ x: p.x + p.ux * d, z: p.z + p.uz * d });
  const id = (p: { x: number; z: number }) => Math.round((p.z - WORLD.z0) / STEP) * nx + Math.round((p.x - WORLD.x0) / STEP);
  const start = id(out(a, 350)), goal = id(out(b, 350));
  const came = new Map([[start, -1]]), queue = [start];
  for (const n of queue) {
    if (n === goal) break;
    for (const m of [n - 1, n + 1, n - nx, n + nx, n - nx - 1, n - nx + 1, n + nx - 1, n + nx + 1])
      if (!came.has(m) && m > 0 && m < nx * nz && clear(X(m), Z(m))) { came.set(m, n); queue.push(m); }
  }
  const path: Spot[] = [];
  for (let n = goal; n !== -1; n = came.get(n)!) path.unshift({ x: X(n), z: Z(n) });
  // Pull the string tight
  const tight = [path[0]];
  for (let i = 0; i < path.length - 1;) {
    i = Math.max(i + 1, path.findLastIndex((q) => sees(path[i], q))); // round a tight corner, one step at a time
    tight.push(path[i]);
  }
  return [...tight, out(b, 200), out(b, 0)];
}

/** Sail a whole contract: follow the route, beat when headed, reef when it blows, coast into the berth. */
export function skipper(job: Job, boat: Boat, env: Env) {
  const way = route(job.c.from, job.c.to), berth = job.c.to;
  let tack = 1, look = 0, settled = 0;
  while (job.status === 'sailing') {
    const to = way[0], dx = to.x - boat.pos.x, dz = to.z - boat.pos.z;
    if (way.length > 1 && Math.hypot(dx, dz) < 50) way.shift();
    else if (way.length > 3 && job.time > look) {
      look = job.time + 5;
      if (sees(boat.pos, way[1])) way.shift(); // no need to touch every mark
    }
    const strong = env.windKn > 35 ? 3 : env.windKn > 26 || env.hs > 2.3 ? 2 : env.windKn > 19 || job.c.passengers ? 1 : 0;
    boat.main.reef = strong;
    boat.jib.reef = Math.min(1, strong);
    if (way.length <= 2 && Math.hypot(berth.x - boat.pos.x, berth.z - boat.pos.z) < 330) {
      const upwind = Math.abs(wrap(Math.atan2(dx, -dz) - env.windFrom)) < 75 * DEG;
      if (job.distance(boat) < BERTH - 15) boat.main.reef = 3, boat.jib.reef = 2;
      else if (!upwind) boat.main.reef = 3, boat.jib.reef = job.distance(boat) < 130 ? 2 : 1; // creep in on a scrap of jib, then coast
    }
    let course = Math.atan2(dx, -dz);
    const off = wrap(course - env.windFrom);
    if (Math.abs(off) < 48 * DEG && boat.main.reef < 3) {
      const ahead = (side: number) => {
        const a = env.windFrom + side * 55 * DEG;
        return sees(boat.pos, { x: boat.pos.x + 200 * Math.sin(a), z: boat.pos.z - 200 * Math.cos(a) });
      };
      // Tack on the layline, or when the land ahead says so.
      if (job.time > settled && (off * tack < -25 * DEG || (!ahead(tack) && ahead(-tack)))) {
        tack = -tack;
        settled = job.time + 25;
      }
      course = env.windFrom + tack * 50 * DEG;
    } else tack = Math.sign(off);
    boat.rudder = helm(boat, course);
    boat.pumping = boat.flood > 0.05;
    env.update(DT, boat.pos.x, boat.pos.z);
    boat.step(DT, env);
    job.update(DT, boat, env);
  }
}

/** One day's wind on its own, with no night, fog or tide. */
export function front(rand: () => number): Weather {
  const start = 11 + rand() * 4, from = rand() * 2 * Math.PI, veer = (20 + rand() * 50) * DEG, peak = 15 + rand() * 18;
  const forecast = [0, 0.35, 1, 0.75].map((s, i) => ({ t: i * 900, kn: start + (peak - start) * s, from: from + (veer * i) / 3, sure: 1 + 1.5 * i }));
  const truth = forecast.map((f, i) => ({ t: f.t, kn: f.kn + (rand() * 2 - 1) * f.sure, from: f.from + (rand() * 2 - 1) * 9 * i * DEG }));
  return {
    forecast,
    apply(env, t) {
      const i = Math.min(2, Math.floor(t / 900)), a = truth[i], b = truth[i + 1], s = Math.min(1, (t - a.t) / 900);
      env.windKn = a.kn + (b.kn - a.kn) * s;
      env.windFrom = a.from + wrap(b.from - a.from) * s;
      env.gust = 0.15 + env.windKn * 0.004;
      env.fetchKm = 30;
    },
  };
}

/** A boat at the quay with the contract aboard. `windFrom`, a compass heading, replaces the forecast's direction at the start. */
export function embark(c: Contract, weather: Weather, windFrom?: number) {
  if (windFrom !== undefined) {
    const real = weather.apply.bind(weather), shift = windFrom - weather.forecast[0].from;
    weather.apply = (e, t) => { real(e, t); e.windFrom += shift; };
  }
  const env = new Env(), job = new Job(c, weather), boat = new Boat();
  env.seabed = seabed;
  weather.apply(env, 0);
  env.seaKn = env.windKn;
  env.seaFrom = env.windFrom;
  boat.cargo = c.kg;
  depart(boat, c.from, env);
  return { env, job, boat };
}
