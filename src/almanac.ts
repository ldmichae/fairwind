// The clock, and everything that follows it: wind, daylight, fog and tide. All worked out from the career's seed
// and the time, so it carries on from one trip to the next and cannot be rerolled by reloading. No rendering.
import { DEG, Env, wrap } from './sim.ts';
import { OCEAN } from './world.ts';

/** A clock runs in seconds of play. An hour aboard passes in two and a half minutes. */
export const HOUR = 150;
export const DAY = 24 * HOUR;
export const MORNING = 7 * HOUR;
export const dayOf = (clock: number) => Math.floor(clock / DAY) + 1;
export function hhmm(clock: number) {
  const m = Math.floor((((clock % DAY) + DAY) % DAY) / (HOUR / 60) + 1e-6);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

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
const fade = (from: number, to: number, x: number) => Math.min(1, Math.max(0, (x - from) / (to - from)));

export const SUNRISE = 6, SUNSET = 20;
const LATITUDE = 50 * DEG;
/** Which way to look for something in the sky: x east, y up, z south. `turned` is how far it is past due south. */
function aloft(turned: number, declination: number) {
  const c = Math.cos(declination), s = Math.sin(declination), up = Math.sin(LATITUDE), out = Math.cos(LATITUDE);
  return { x: -c * Math.sin(turned), y: up * s + out * c * Math.cos(turned), z: up * c * Math.cos(turned) - out * s };
}
const sunTurn = (clock: number) => (2 * Math.PI * (clock / HOUR - (SUNRISE + SUNSET) / 2)) / 24;
// The time of year that gives a day this long at this latitude.
const SEASON = Math.atan(-Math.cos(((SUNSET - SUNRISE) / 24) * Math.PI) / Math.tan(LATITUDE)), TILT = 23.4 * DEG;
/** East at sunrise, highest due south at 13:00, west at sunset. */
export const sunAt = (clock: number) => aloft(sunTurn(clock), SEASON);
/** 0 by day, 1 by night, by how far the sun is under the horizon. */
export const darkness = (clock: number) => 1 - fade(-10, 3, Math.asin(sunAt(clock).y) / DEG);

const TIDE = { kn: 1.3, period: 12.4 * HOUR };
const phase = (seed: number) => dice(seed * 31 + 5)() * 2 * Math.PI;
/** Stream in open water, knots, + on the flood, which runs east. */
export const tideAt = (seed: number, clock: number) => TIDE.kn * Math.cos((2 * Math.PI * clock) / TIDE.period + phase(seed));
/** The moon goes round with the tide, two tides to a lap, so it falls behind the sun and runs through its phases in 31 days. */
export function moonAt(seed: number, clock: number) {
  const turned = (2 * Math.PI * clock) / (2 * TIDE.period) + phase(seed) / 2 + (seed % 2) * Math.PI;
  const along = Math.asin(Math.sin(SEASON) / Math.sin(TILT)) + sunTurn(clock) - turned; // round the sky from the spring equinox
  return aloft(turned, Math.asin(Math.sin(TILT) * Math.sin(along)));
}
/** Moonlight, 0..1, by how high the moon is and how much of its face is lit. */
export function moonlight(seed: number, clock: number) {
  const s = sunAt(clock), m = moonAt(seed, clock), face = (1 - s.x * m.x - s.y * m.y - s.z * m.z) / 2;
  return face ** 1.5 * fade(-0.02, 0.3, m.y);
}
/** When it next turns. */
export function turnOf(seed: number, clock: number) {
  const half = TIDE.period / 2, first = (((Math.PI / 2 - phase(seed)) / Math.PI) * TIDE.period) / 2;
  return first + Math.ceil((clock - first) / half + 1e-6) * half;
}

/** Now and then a real gale, from the ocean. It is at its worst from noon to dusk. Never in the first two days. */
export function stormOn(seed: number, day: number) {
  const r = dice(seed * 3001 + day * 13);
  return day > 2 && r() < 0.1 ? { peak: 40 + r() * 5, from: OCEAN + (r() - 0.5) * 30 * DEG } : null;
}
/** Each day a front comes through: the wind builds, then eases, and its direction swings. */
function front(seed: number, day: number) {
  const rand = dice(seed * 1009 + day);
  const start = 11 + rand() * 4, peak = 15 + rand() * 18, turn = dice(seed * 17 + 3);
  // It wanders smoothly from day to day, without having to add up every day so far.
  const from = 2 * Math.PI * turn() + 2.2 * Math.sin(day * 0.7 + 6 * turn()) + 1.7 * Math.sin(day * 1.37 + 6 * turn());
  return { start, peak: stormOn(seed, day)?.peak ?? peak, from };
}
const SPELL = DAY / 4, SHAPE = [0, 0.35, 1, 0.75];
/** The wind at the turn of each quarter of a day, and which way the forecast is wrong about it, -1 to 1. */
function knot(seed: number, n: number) {
  const day = Math.floor(n / 4) + 1, f = front(seed, day), i = ((n % 4) + 4) % 4, next = front(seed, day + 1).from, storm = stormOn(seed, day);
  const r = dice(seed * 4001 + n);
  return { kn: f.start + (f.peak - f.start) * SHAPE[i], from: storm && i ? storm.from : f.from + (wrap(next - f.from) * i) / 4, off: r() * 2 - 1, veer: r() * 2 - 1 };
}
export function windAt(seed: number, clock: number) {
  const n = Math.floor(clock / SPELL), s = clock / SPELL - n, a = knot(seed, n), b = knot(seed, n + 1);
  const mix = (p: number, q: number) => p + (q - p) * s;
  return { kn: mix(a.kn, b.kn), from: a.from + wrap(b.from - a.from) * s, off: mix(a.off, b.off), veer: mix(a.veer, b.veer) };
}

/** 1 when the wind blows straight in from the ocean, 0 when it comes over land. */
export function swellAt(from: number) {
  const s = 1 - fade(30, 80, Math.abs(wrap(from - OCEAN)) / DEG);
  return s * s * (3 - 2 * s);
}
// A gale has been blowing over far more sea before it gets here.
const fetchFor = (windKn: number, from: number) => 30 + (70 + 60 * fade(33, 42, windKn)) * swellAt(from);
/** Wave height in open water, m, once the sea has answered the wind. */
export const seaFor = (windKn: number, from: number) => new Env({ windKn, fetchKm: fetchFor(windKn, from) }).hs;

/** Some calmer days start in fog. When it comes and goes, or null. */
export function fogOn(seed: number, day: number) {
  const r = dice(seed * 2003 + day * 7);
  if (day < 2 || r() > 0.4 || front(seed, day).peak > 26) return null;
  return { from: (day - 1) * DAY + 3 * HOUR, to: (day - 1) * DAY + (9 + r() * 4) * HOUR };
}
export function murkAt(seed: number, clock: number) {
  const f = fogOn(seed, dayOf(clock));
  return f ? Math.min(fade(f.from - HOUR, f.from + HOUR, clock), 1 - fade(f.to - HOUR, f.to + HOUR, clock)) : 0;
}

/** Conditions for a trip. Times are seconds since leaving. */
export type Weather = {
  forecast: { t: number; kn: number; from: number; sure: number }[]; // sure: within this many knots
  apply(env: Env, t: number): void;
};
export function weatherFrom(seed: number, clock: number): Weather {
  return {
    // The same mistakes at any time of asking, but smaller as the hour gets nearer.
    forecast: [0, 1, 2, 3].map((i) => {
      const w = windAt(seed, clock + i * SPELL), sure = 1 + 1.5 * i;
      return { t: i * SPELL, kn: w.kn + w.off * sure, from: w.from + w.veer * 9 * i * DEG, sure };
    }),
    apply(env, t) {
      const w = windAt(seed, clock + t);
      env.windKn = w.kn;
      env.windFrom = w.from;
      env.gust = 0.15 + w.kn * 0.004;
      env.swell = swellAt(w.from);
      env.fetchKm = fetchFor(w.kn, w.from);
      env.dark = darkness(clock + t);
      env.sun = sunAt(clock + t);
      env.moon = moonAt(seed, clock + t);
      env.moonlit = moonlight(seed, clock + t);
      env.murk = murkAt(seed, clock + t);
      env.tideKn = tideAt(seed, clock + t);
    },
  };
}
