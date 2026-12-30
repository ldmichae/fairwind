// Wind, waves and boat physics. No rendering, no DOM.
// World: x east, y up, z south. Boat: x forward, y up, z starboard, origin amidships on the design waterline.
import { Quaternion, Vector3 } from 'three';
import { type Hand, assign, hand, jobOf, lasts, peril, walk } from './crew.ts';

export const KN = 0.514444;
export const DEG = Math.PI / 180;
export const DT = 1 / 120;
export const N_WAVES = 24;
export const N_GUSTS = 6;
const G = 9.81;
const RHO = 1025;
const AIR = 1.225;
const CREST = 450; // drag of a breaking crest on the topsides, per m3 of hull it reaches
const BREAKER = 1; // speed of a breaking crest, as a fraction of wave speed

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const frac = (x: number) => x - Math.floor(x);
export const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const smoothstep = (lo: number, hi: number, x: number) => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = (rad: number) => COMPASS[((Math.round(rad / (Math.PI / 4)) % 8) + 8) % 8];

export type Water = { y: number; gx: number; gz: number; vx: number; vy: number; vz: number; brk: number; jx: number; jz: number };
export const newWater = (): Water => ({ y: 0, gx: 0, gz: 0, vx: 0, vy: 0, vz: 0, brk: 0, jx: 0, jz: 0 });

/** What the sea needs to know about the land. */
export type Seabed = {
  ground(x: number, z: number): number; // height, negative under water
  shelter(x: number, z: number, swell?: number): number; // 0..1, how much of the open-sea waves get here
  rocky(x: number, z: number): boolean; // or sand, which is kinder to a hull
  /** Tidal stream at a place, for a stream of 1 in open water. */
  stream(x: number, z: number, out: { x: number; z: number }): { x: number; z: number };
};
/** A patch of rain and hard wind that travels down the wind. */
export type Squall = { x: number; z: number; r: number; kn: number; veer: number };

/** Wind field and a Gerstner sea whose spectrum (JONSWAP) follows the wind with a lag. */
export class Env {
  windKn = 12;
  windFrom = 0; // radians, compass
  gust = 0.25; // gusts and lulls as a fraction of the base wind
  fetchKm = 40; // open water upwind: more fetch, bigger and longer waves
  swell = 0; // 0..1, how much of the sea comes in from the ocean, so that islands can stop it

  squall: Squall | null = null;
  tideKn = 0; // stream in open water, + on the flood
  cx = 0; // the stream where the boat is, m/s over the ground
  cz = 0;
  dark = 0; // 0 day, 1 night
  sun = { x: 0.62, y: 0.65, z: 0.44 }; // which way to look for it
  moon = { x: 0, y: -1, z: 0 };
  moonlit = 0; // 0 no moon, 1 a full moon high up
  murk = 0; // 0 clear, 1 thick fog

  seabed?: Seabed;
  seaKn = 0;
  seaFrom = 0;
  chop = 1;
  peak = 1; // rad/s of the dominant wave
  hs = 0; // significant wave height, m
  a = new Float64Array(N_WAVES);
  kx = new Float64Array(N_WAVES);
  kz = new Float64Array(N_WAVES);
  k = new Float64Array(N_WAVES);
  w = Float64Array.from({ length: N_WAVES }, (_, i) => 0.5 * 7 ** (i / (N_WAVES - 1))); // rad/s
  phase = new Float64Array(N_WAVES);
  gkx = new Float64Array(N_GUSTS);
  gkz = new Float64Array(N_GUSTS);
  gphase = new Float64Array(N_GUSTS);

  constructor(init: Partial<Pick<Env, 'windKn' | 'windFrom' | 'gust' | 'fetchKm'>> = {}) {
    Object.assign(this, init);
    for (let i = 0; i < N_WAVES; i++) this.phase[i] = i * i * 2.39996;
    for (let i = 0; i < N_GUSTS; i++) {
      const k = (2 * Math.PI) / (90 + 70 * i);
      this.gkx[i] = k * Math.cos(i * 2.39996);
      this.gkz[i] = k * Math.sin(i * 2.39996);
      this.gphase[i] = i * 1.7;
    }
    this.seaKn = this.windKn;
    this.seaFrom = this.windFrom;
    this.update(0, 0, 0);
  }

  /** (px, pz) is where wave phase stays continuous while the sea direction swings: pass the boat. */
  update(dt: number, px: number, pz: number) {
    const lag = Math.min(1, dt / 15);
    this.seaKn += (this.windKn - this.seaKn) * lag;
    this.seaFrom += wrap(this.windFrom - this.seaFrom) * lag;

    const U = Math.max(0.5, this.seaKn * KN);
    const F = this.fetchKm * 1000;
    const alpha = 0.076 * ((U * U) / (F * G)) ** 0.22;
    this.peak = Math.max(22 * ((G * G) / (U * F)) ** (1 / 3), (0.855 * G) / U);
    let steep = 0;
    let m0 = 0;
    for (let i = 0; i < N_WAVES; i++) {
      const w = this.w[i];
      const dw = w * 0.0883;
      const r = Math.exp(-((w - this.peak) ** 2) / (2 * (0.08 * this.peak) ** 2));
      const S = ((alpha * G * G) / w ** 5) * Math.exp(-1.25 * (this.peak / w) ** 4) * 3.3 ** r;
      const a = Math.sqrt(2 * S * dw);
      const k = (w * w) / G;
      const dir = this.seaFrom + (frac(i * 0.618034 + 0.3) * 2 - 1) * (0.35 + 0.02 * i);
      const kx = -k * Math.sin(dir);
      const kz = k * Math.cos(dir);
      this.phase[i] = (this.phase[i] + w * dt + (kx - this.kx[i]) * px + (kz - this.kz[i]) * pz) % (2 * Math.PI);
      this.kx[i] = kx;
      this.kz[i] = kz;
      this.k[i] = k;
      this.a[i] = a;
      steep += k * a;
      m0 += (a * a) / 2;
    }
    this.hs = 4 * Math.sqrt(m0);
    this.chop = Math.min(1, 0.85 / steep);

    this.cx = this.cz = 0;
    if (this.tideKn && this.seabed) {
      const s = this.seabed.stream(px, pz, flow);
      this.cx = s.x * this.tideKn * KN;
      this.cz = s.z * this.tideKn * KN;
    }

    const vx = -this.windKn * KN * Math.sin(this.windFrom);
    const vz = this.windKn * KN * Math.cos(this.windFrom);
    for (let i = 0; i < N_GUSTS; i++) this.gphase[i] += (this.gkx[i] * vx + this.gkz[i] * vz) * dt;
  }

  /** Sea surface at a world position: height, slope, water velocity, and how hard it is breaking (0..1). */
  water(x: number, z: number, out: Water): Water {
    const sh = this.seabed ? this.seabed.shelter(x, z, this.swell) : 1;
    const q = this.chop * sh;
    let x0 = x;
    let z0 = z;
    // Gerstner waves move water sideways, so search for the particle that ended up at (x, z).
    for (let it = 0; it < 3; it++) {
      let ox = 0;
      let oz = 0;
      for (let i = 0; i < N_WAVES; i++) {
        const kx = this.kx[i], kz = this.kz[i];
        const s = (this.a[i] * Math.sin(kx * x0 + kz * z0 - this.phase[i])) / this.k[i];
        ox += kx * s;
        oz += kz * s;
      }
      x0 = x + ox * q;
      z0 = z + oz * q;
    }
    let y = 0, sx = 0, sz = 0, jxx = 0, jxz = 0, jzz = 0, vx = 0, vy = 0, vz = 0;
    for (let i = 0; i < N_WAVES; i++) {
      const kx = this.kx[i], kz = this.kz[i], a = this.a[i];
      const k = this.k[i], w = this.w[i];
      const th = kx * x0 + kz * z0 - this.phase[i];
      const s = a * Math.sin(th);
      const c = a * Math.cos(th);
      y += c;
      sx -= kx * s;
      sz -= kz * s;
      jxx += (kx * kx * c) / k;
      jxz += (kx * kz * c) / k;
      jzz += (kz * kz * c) / k;
      vx += (kx / k) * w * c;
      vz += (kz / k) * w * c;
      vy += w * s;
    }
    const A = 1 - q * jxx, B = -q * jxz, D = 1 - q * jzz;
    const det = Math.max(0.25, A * D - B * B);
    out.y = y * sh;
    out.gx = (sh * (D * sx - B * sz)) / det;
    out.gz = (sh * (A * sz - B * sx)) / det;
    out.brk = smoothstep(0.22, 0.42, q * (jxx + jzz));
    out.vx = vx * sh + this.cx; // shortcut: the stream at the boat, used everywhere. Fine while only the boat feels it.
    out.vy = vy * sh;
    out.vz = vz * sh + this.cz;
    // A breaking crest throws water forward at about the wave's own speed. Only the top of the sea does this.
    const jet = (out.brk * BREAKER * G) / this.peak;
    out.jx = -jet * Math.sin(this.seaFrom);
    out.jz = jet * Math.cos(this.seaFrom);
    return out;
  }

  /** -1..1: lull to gust. Shown as dark patches on the water. */
  gustAt(x: number, z: number) {
    let g = 0;
    for (let i = 0; i < N_GUSTS; i++) g += Math.cos(this.gkx[i] * x + this.gkz[i] * z - this.gphase[i]);
    return clamp(g / 3, -1, 1);
  }

  /** 0 outside the squall, 1 in the thick of it. */
  squallAt(x: number, z: number) {
    const q = this.squall;
    return q ? 1 - smoothstep(0.55, 1, Math.hypot(x - q.x, z - q.z) / q.r) : 0;
  }
  /** Wind strength at a place before gusts, squall and all. */
  knAt(x: number, z: number) { return this.windKn + (this.squall ? this.squall.kn * this.squallAt(x, z) : 0); }

  /** Wind velocity 10 m up, m/s. */
  wind(x: number, z: number, out: Vector3) {
    const g = this.gustAt(x, z);
    const U = this.knAt(x, z) * KN * (1 + this.gust * g);
    const dir = this.windFrom + 0.4 * this.gust * this.gustAt(z + 500, x - 300) + (this.squall ? this.squall.veer * this.squallAt(x, z) : 0);
    return out.set(-U * Math.sin(dir), 0, U * Math.cos(dir));
  }
}
const flow = { x: 0, z: 0 };

// --- Boat design ---
export type Spec = {
  name: string;
  length: number; // m
  beam: number; // m, widest point
  draft: number; // m, waterline to the foot of the keel
  ballast: number; // kg in the keel
  sail: number; // m2, main and jib together
  paint: string; // #rrggbb
  canvas: string;
};
/** How far the drawing board goes, which is well past what is wise. Plenty of these boats roll over or sink. */
export const LIMITS = { length: [6, 16], beam: [1.8, 5], draft: [0.7, 3.5], ballast: [0, 8000], sail: [15, 160] } as const;
export const STOCK: Spec = { name: 'Kittiwake', length: 10, beam: 3.3, draft: 1.9, ballast: 2000, sail: 50, paint: '#1f3f4c', canvas: '#f3ead6' };

// Hull lines shared by the buoyancy cells and the rendered mesh, for a hull 10 m long. A longer or shorter one
// is the same shape stretched, so every x below is multiplied by `long` when the boat is built.
export const LOA = 10;
export const sheer = (x: number) => 1.05 + 0.35 * Math.max(0, x / 5) ** 2;
export const bottom = (x: number) => -0.54 * (1 - 1.15 * Math.abs(x / 5 + 0.05) ** 2.4);
export const CABIN = { x0: -1.5, x1: 2.2, half: 1, top: 1.5 };

type Cell = { x: number; y: number; z: number; vol: number; probe: number };
const STATIONS = 12;
const LAYERS = 6;
const CELL_H = 0.35;

export type Design = ReturnType<typeof build>;
/** Everything the physics and the model need to know about a boat, worked out from its spec. */
export function build(spec: Spec) {
  const wide = spec.beam / STOCK.beam, long = spec.length / LOA, rig = Math.sqrt(spec.sail / STOCK.sail); // rig: scale of mast and sails
  const halfBeam = (x: number) => {
    const s = x / 5;
    return 1.65 * wide * (s < -0.1 ? 1 - 0.3 * ((-s - 0.1) / 0.9) ** 2 : 1 - ((s + 0.1) / 1.1) ** 2.2);
  };
  /** Half width of the hull at height y. */
  const halfWidth = (x: number, y: number) =>
    halfBeam(x) * clamp((y - bottom(x)) / (sheer(x) - bottom(x)), 0, 1) ** 0.3;

  const cells: Cell[] = [];
  for (let i = 0; i < STATIONS; i++) {
    const x = -LOA / 2 + (LOA * (i + 0.5)) / STATIONS;
    const h = (sheer(x) - bottom(x)) / LAYERS;
    for (let j = 0; j < LAYERS; j++) {
      const y = bottom(x) + h * (j + 0.5);
      const w = halfWidth(x, y);
      for (const z of [-0.75, -0.25, 0.25, 0.75])
        cells.push({ x: x * long, y, z: z * w, vol: long * (LOA / STATIONS) * h * (w / 2), probe: 2 * i + (z > 0 ? 1 : 0) });
    }
    if (x > CABIN.x0 && x < CABIN.x1)
      for (const z of [-0.5, 0.5])
        cells.push({ x: x * long, y: 1.28, z: z * CABIN.half, vol: long * (LOA / STATIONS) * 0.45 * CABIN.half, probe: 2 * i + (z > 0 ? 1 : 0) });
  }

  const parts = [
    { m: 2800 * long ** 1.6 * (0.5 + 0.5 * wide), x: -0.35 * long, y: 0.35 }, // hull and deck
    { m: spec.ballast, x: -0.1 * long, y: 0.4 - spec.draft },
    { m: 200 * rig * rig, x: 0.9 * long, y: 6 * rig },
  ];
  const mass = parts.reduce((s, p) => s + p.m, 0);
  const span = (spec.draft - 0.55) / 1.35; // keel below the hull, against the stock boat's
  return {
    spec, halfBeam, halfWidth, cells, mass, rig, long,
    stout: Math.max(1, mass / (3000 + STOCK.ballast) / long ** 1.6), // a boat heavy for her length needs, and has, thicker planking
    volume: cells.reduce((s, c) => s + c.vol, 0),
    cg: new Vector3(parts.reduce((s, p) => s + p.m * p.x, 0) / mass, parts.reduce((s, p) => s + p.m * p.y, 0) / mass, 0),
    // roll, yaw, pitch, with entrained water
    inertia: new Vector3(10500 * long + spec.ballast * (spec.draft - 0.4) ** 2, 45000 * long ** 3.4, 45000 * long ** 3.4),
    keel: { area: 1.7 * span * long, y: -0.55 - 0.6 * span },
    friction: (0.5 + 0.5 * wide) * long, // wetted area
    waves: ((mass / 5000) * wide ** 0.7) / Math.sqrt(long), // a heavy, wide hull digs a deeper hole in the water
    rudder: 0.6 * long * clamp(spec.sail / (STOCK.sail * long * long), 1, 1.8), // m2, bigger for a boat with a lot of sail
    hullSpeed: 3.86 * Math.sqrt(long), // m/s, where the bow wave gets as long as the boat
    footprint: spec.length * spec.beam ** 2, // m3. Little weight on a big one is what lets a hull plane
    mast: 62000 * long ** 2.5, // N m that brings the mast down: a longer boat carries a stouter one
    // Where the boat touches bottom: keel, bow, stern and the turn of each bilge.
    feet: [[0.5 * long, -spec.draft, 0], [-0.6 * long, -spec.draft, 0], [4.6 * long, 0, 0], [-4.7 * long, 0.2, 0], [0, -0.35, 1.3 * wide], [0, -0.35, -1.3 * wide]] as const,
  };
}
const stock = build(STOCK);

// --- Lift and drag: [angle of attack in degrees, Cl, Cd] ---
type Polar = readonly (readonly [number, number, number])[];
const SAIL: Polar = [[0, 0, 0.06], [6, 0.55, 0.07], [12, 1.05, 0.1], [20, 1.5, 0.2], [28, 1.5, 0.38], [45, 1.15, 0.75], [70, 0.5, 1.1], [90, 0, 1.25]];
const FOIL: Polar = [[0, 0, 0.01], [6, 0.38, 0.025], [12, 0.75, 0.07], [18, 1.05, 0.13], [25, 0.95, 0.35], [45, 0.9, 0.8], [90, 0, 1.2]];

const f2 = { x: 0, z: 0 };
/** Force on a thin foil trailing aft at angle `delta` (+ to starboard) in flow (wx, wz), boat axes. k = area * density / 2. */
function foil(wx: number, wz: number, delta: number, k: number, polar: Polar) {
  f2.x = f2.z = 0;
  const V = Math.hypot(wx, wz);
  if (V < 1e-4) return f2;
  const cx = -Math.cos(delta), cz = Math.sin(delta);
  const ux = wx / V, uz = wz / V;
  const along = ux * cx + uz * cz;
  const nx = ux - along * cx, nz = uz - along * cz;
  const sin2 = nx * nx + nz * nz;
  const aoa = Math.atan2(Math.sqrt(sin2), Math.abs(along)) / DEG;
  let i = 1;
  while (i < polar.length - 1 && polar[i][0] < aoa) i++;
  const [a0, l0, d0] = polar[i - 1], [a1, l1, d1] = polar[i];
  const t = clamp((aoa - a0) / (a1 - a0), 0, 1);
  const cl = l0 + (l1 - l0) * t, cd = d0 + (d1 - d0) * t;
  let lx = nx - sin2 * ux, lz = nz - sin2 * uz; // the part of the plate normal that is across the flow
  const L = Math.hypot(lx, lz) || 1;
  f2.x = k * V * V * ((cl * lx) / L + cd * ux);
  f2.z = k * V * V * ((cl * lz) / L + cd * uz);
  return f2;
}

export type Sail = {
  area: number; x: number; y: number; min: number; max: number; reefs: readonly number[];
  reef: number; // index into reefs: what you asked for
  up: number; // how much of the sail is set, 0..1, which follows as fast as the crew can work
  stopped: boolean; // told to leave it as it is, part way
  team: number; // how many are working on it
  eta: number | null; // seconds until it is as asked, Infinity while nobody can work on it, null while it waits its turn
  sheet: number; // widest angle the sheet allows, radians
  angle: number; // where the sail is now, + to starboard
  free: number; // where it would stream if let go
  aoa: number;
};
export type PartName = 'main' | 'jib' | 'rig' | 'rudder' | 'hull' | 'pump';
export const PART_LABEL: Record<PartName, string> = { main: 'Mainsail', jib: 'Jib', rig: 'Mast and rigging', rudder: 'Rudder', hull: 'Hull', pump: 'Pump' };
/** health runs 1 to 0. It creeps down with use and falls fast while load is above 1. */
export type Part = { health: number; load: number };
const LIMIT = {
  sail: 330, // Pa over the full sail, so a reefed sail is under less strain
  flog: 170, // Pa of wind on a flapping sail
  rudder: 6500, // N
  hull: 36, // (m/s)2 of water hitting the hull from below or abeam
};
const WEAR = { main: 0.06, jib: 0.06, rig: 0.05, rudder: 0.12, hull: 0.6, pump: 0 }; // health lost per second, per unit of overload
const USE = 1.4e-4; // health lost per second at full load: a few percent a trip
const PUMP_LIFE = 1800; // seconds of pumping
const TIGHT = 0.95; // a hull at least this sound does not leak
const PUMP = 0.008; // m3/s
const HOLE = 0.03; // m2 of leak in a wrecked hull
const PINNED = 15; // seconds
const OARS = { push: 700, speed: 2.2, arm: 3.6 }; // N from a standstill, m/s at which the blades no longer bite, m between the two sides
/** Seconds to take in a whole sail in a calm, and how many times longer it takes to tie in a reef or to hoist. */
const CREW = { main: 10, jib: 7, reef: 3, hoist: 1.6, worst: 10 };
/** How many times faster this many hands are than one: they get in each other's way. */
const TEAM = [0, 1, 1.6, 2, 2.3];
/** To pick someone up: metres from the hull, knots through the water, and seconds to haul them in. */
export const REACH = { near: 5, kn: 2.5, hold: 2 };
const SWUNG = 5.8; // kg moving with each m2 of mainsail in a gybe, two thirds of it air
const HATCH = { x: -1.6, y: 1.35, area: 0.12 };

const REEF_NAMES = ['Full', '1 reef', '2 reefs', 'Down'];
export const reefName = (s: Sail) => (s.reefs[s.reef] === 0 ? 'Down' : REEF_NAMES[s.reef]);

export class Boat {
  design: Design;
  pos = new Vector3(0, 0, 0); // of the centre of gravity
  vel = new Vector3();
  q = new Quaternion();
  om = new Vector3(); // angular velocity, boat axes
  rudder = 0; // radians, + turns to starboard
  autoTrim = true;
  main: Sail = { area: 26, x: -1, y: 5.6, min: 3 * DEG, max: 85 * DEG, reefs: [1, 0.7, 0.42, 0], reef: 0, up: 1, stopped: false, team: 0, eta: null, sheet: 0.3, angle: 0, free: 0, aoa: 0 };
  jib: Sail = { area: 24, x: 2.6, y: 4.9, min: 9 * DEG, max: 80 * DEG, reefs: [1, 0.6, 0], reef: 0, up: 1, stopped: false, team: 0, eta: null, sheet: 0.3, angle: 0, free: 0, aoa: 0 };
  // Instruments, refreshed every step
  aw = { speed: 0, angle: 0 }; // apparent wind; angle it comes from, + starboard
  speed = 0; // through the water, m/s, + ahead
  planing = 0; // 0 pushing through the water, 1 skimming over it
  submerged = 0; // fraction of hull volume under water

  parts: Record<PartName, Part> = {
    main: { health: 1, load: 0 }, jib: { health: 1, load: 0 }, rig: { health: 1, load: 0 },
    rudder: { health: 1, load: 0 }, hull: { health: 1, load: 0 }, pump: { health: 1, load: 0 },
  };
  time = 0;
  log: { t: number; text: string }[] = []; // what went wrong, in order
  pumping = false;
  hands = 1; // people, in the water or out of it: you, and whoever you have hired
  crew: Hand[] = [hand('helm')]; // the same people, you first
  lost = 0; // deckhands who were not picked up in time
  steering = false; // you want the tiller now, whatever else there is to do
  locked = false; // the tiller, at the angle it was left, which frees you for other work
  shout = ''; // news of the crew, for whoever passes it on
  luck = Math.random;
  private loose = 0; // rudder angle with nobody at the tiller, or with it locked
  private grab = 0; // seconds alongside someone in the water
  hauling: Sail[] = []; // sails to be set, reefed or taken in, in the order you asked
  oars = { ahead: 0, turn: 0 }; // -1..1 each, + ahead and + to starboard. They work only with no sail up
  flood = 0; // m3 of water aboard
  leaked = { hull: 0, hatch: 0 }; // m3 that came in each way
  filledBy: 'hull' | 'hatch' | null = null; // what got the first few tonnes in, which is what lost her
  sunk = false;
  private flat = 0; // seconds spent lying on her side, forgotten slowly once she is up
  private open = false; // the hatch boards are gone
  aground = 0; // seconds since the boat last touched bottom, counted down from 2
  cargo = 0; // kg in the hold
  private jam = 0; // rudder angle when it broke
  private slosh = new Vector3(0, -0.3, 0); // where the water aboard has run to

  f = new Vector3(1, 0, 0);
  u = new Vector3(0, 1, 0);
  r = new Vector3(0, 0, 1);
  private F = new Vector3();
  private T = new Vector3();
  private probes = Array.from({ length: STATIONS * 2 }, newWater);
  private px = new Float64Array(STATIONS * 2);
  private pz = new Float64Array(STATIONS * 2);

  constructor(heading = Math.PI / 2, design = stock) {
    this.design = design;
    const { rig, spec, long } = design;
    this.main.x *= long;
    this.jib.x *= long;
    const lift = (y: number) => 1.8 + (y - 1.8) * rig;
    this.main.area = 0.52 * spec.sail;
    this.main.y = lift(this.main.y);
    this.jib.area = 0.48 * spec.sail;
    this.jib.y = lift(this.jib.y);
    this.point(heading);
    this.pos.y = design.cg.y;
  }

  /** Turn the boat, upright, to a compass heading. */
  point(heading: number) {
    this.q.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2 - heading);
    this.axes();
  }

  /** Ask for a sail to be set, reefed or taken in. */
  order(s: Sail, reef: number) {
    s.reef = reef;
    s.stopped = false;
  }
  /** Leave the sails as they are, so that everyone is free for something else. Ask again to carry on. */
  stopOrResume() {
    const undone = [this.main, this.jib].filter((s) => s.up !== s.reefs[s.reef]), stop = undone.some((s) => !s.stopped);
    for (const s of undone) s.stopped = stop;
  }

  get heading() { return (Math.atan2(this.f.x, -this.f.z) + 2 * Math.PI) % (2 * Math.PI); }
  /** No sail up, by choice or because the mast has gone. */
  get bare() { return this.parts.rig.health === 0 || [this.main, this.jib].every((s) => s.up === 0); }
  /** There is water to pump, and you have asked for it. */
  get wantsPump() { return this.pumping && this.flood > 0 && this.parts.pump.health > 0; }
  at(...jobs: Hand['job'][]) { return this.crew.reduce((n, h) => n + +(h.there && !h.swim && jobs.includes(h.job)), 0); }
  get helmed() { return this.at('helm') > 0; }
  get rowers() { return this.at('aft', 'fore'); }
  get swimmers() { return this.crew.filter((h) => h.swim); }
  /** + to starboard, up to +-180 degrees */
  get heel() { return Math.atan2(-this.r.y, this.u.y); }

  private axes() {
    this.f.set(1, 0, 0).applyQuaternion(this.q);
    this.u.set(0, 1, 0).applyQuaternion(this.q);
    this.r.set(0, 0, 1).applyQuaternion(this.q);
  }

  private note(text: string) { if (!this.sunk) this.log.push({ t: this.time, text }); }

  /** Deckhands who will not be coming home, if the trip ends now. A sinking crew takes to the raft together. */
  get missing() { return this.lost + (this.sunk ? 0 : this.swimmers.length); }

  private strain(name: PartName, load: number, dt: number, broke: () => string) {
    const p = this.parts[name];
    p.load = load / (0.6 + 0.4 * p.health); // tired gear gives way sooner
    this.damage(name, (Math.max(0, p.load - 1) * WEAR[name] + p.load * USE) * dt, broke);
  }

  private damage(name: PartName, amount: number, broke: () => string) {
    const p = this.parts[name];
    if (p.health === 0 || amount === 0) return;
    p.health = Math.max(0, p.health - amount);
    if (p.health === 0) this.note(broke());
  }

  private touch(dt: number, bed: Seabed) {
    const { pos, vel } = this;
    this.aground = Math.max(0, this.aground - dt);
    if (bed.ground(pos.x, pos.z) < pos.y - 12) return;
    for (const [x, y, z] of this.design.feet) {
      this.arm(x, y, z, at);
      const X = pos.x + at.x, Z = pos.z + at.z, h = bed.ground(X, Z), deep = h - pos.y - at.y;
      if (deep <= 0) continue;
      normal.set((h - bed.ground(X + 2, Z)) / 2, 1, (h - bed.ground(X, Z + 2)) / 2).normalize();
      rel.crossVectors(omW, at).add(vel);
      const into = rel.dot(normal), speed = rel.length();
      const N = clamp(deep * 160000 - into * 25000, 0, 300000);
      rel.addScaledVector(normal, -into); // now the sliding part
      const grip = Math.min(20000, (0.5 * N) / Math.max(0.05, rel.length()));
      this.push(normal.x * N - rel.x * grip, normal.y * N - rel.y * grip, normal.z * N - rel.z * grip, at);
      if (this.aground === 0 && speed > KN && this.flood < 5) this.note( // not when already going down
        `Struck the bottom at ${(speed / KN).toFixed(1)} kn`);
      this.aground = 2;
      if (speed > 0.5) this.damage('hull', (bed.rocky(X, Z) ? 0.3 : 0.1) * speed * speed * dt, () => 'Hull broken open on the bottom');
    }
  }

  /** Pushed clear of something solid that is moving at (vx, vz). `what` is null while still in contact. Returns how fast they met. */
  shove(nx: number, nz: number, depth: number, vx: number, vz: number, what: string | null) {
    this.pos.x += nx * depth;
    this.pos.z += nz * depth;
    const into = (vx - this.vel.x) * nx + (vz - this.vel.z) * nz;
    if (into <= 0) return 0;
    this.vel.x += nx * into * 1.2;
    this.vel.z += nz * into * 1.2;
    if (!what) return into;
    this.note(`${what} at ${(into / KN).toFixed(1)} kn`);
    this.damage('hull', 0.022 * into * into, () => 'Hull broken open in the collision');
    return into;
  }

  /** Water in through the hull and hatch, out through the pump. */
  private leak(dt: number, env: Env) {
    const hole = HOLE * Math.max(0, 1 - this.parts.hull.health / TIGHT) ** 2;
    const surf = (x: number, y: number) => {
      this.arm(x, y, 0, at).add(this.pos);
      return env.water(at.x, at.z, spot).y - at.y;
    };
    const room = 0.97 * this.design.volume - this.flood;
    const run = (area: number, depth: number) => Math.min(room, area * Math.sqrt(2 * G * Math.max(0, depth)) * dt);
    const hull = hole > 0 ? run(hole, surf(0, -0.35)) : 0;
    // Pinned on her side, a boat soon loses her hatch boards and fills.
    const lean = Math.abs(this.heel);
    this.flat = Math.max(0, this.flat + (lean > 60 * DEG ? dt : -dt / 2));
    if (!this.open && this.flat > PINNED) {
      this.open = true;
      this.note('Pinned on her side, and the hatch boards gave way');
    }
    const hatch = run(HATCH.area, surf(HATCH.x * this.design.long, HATCH.y)) + (this.open && lean > 30 * DEG ? Math.min(room, 0.25 * dt) : 0);
    if (hatch > 0 && this.leaked.hatch === 0) this.note('Water came down the hatch');
    if (this.leaked.hull < 0.05 && this.leaked.hull + hull >= 0.05) this.note('The hull started to leak');
    this.leaked.hull += hull;
    this.leaked.hatch += hatch;
    const pump = this.parts.pump.health;
    const out = this.wantsPump && this.at('pump') ? PUMP * (0.4 + 0.6 * pump) * dt : 0;
    if (out) this.damage('pump', dt / PUMP_LIFE, () => 'The pump gave out');
    this.flood = Math.max(0, this.flood + hull + hatch - out);
    if (this.flood > 3) this.filledBy ??= this.leaked.hull > this.leaked.hatch ? 'hull' : 'hatch';
    if (!this.sunk && this.pos.y < env.water(this.pos.x, this.pos.z, spot).y - 2.5 && this.submerged > 0.99) {
      this.note('Sank');
      this.sunk = true;
    }
  }

  /** Lock the tiller at an angle. It takes someone at it to do so. */
  lock(angle: number) {
    if (!this.helmed) return;
    this.loose = angle;
    this.locked = true;
  }
  /** Everyone goes about their work: the sails, the pump, the oars and the tiller. */
  private work(dt: number, env: Env) {
    while (this.crew.length < this.hands) this.crew.push(hand('rest'));
    this.crew.length = this.hands;
    const todo = (s: Sail) => this.parts.rig.health > 0 && !s.stopped && s.up !== s.reefs[s.reef];
    this.hauling = this.hauling.filter(todo);
    for (const s of [this.main, this.jib]) if (todo(s) && !this.hauling.includes(s)) this.hauling.push(s);
    const lean = Math.abs(this.heel) / DEG, sea = env.hs * (env.seabed?.shelter(this.pos.x, this.pos.z, env.swell) ?? 1);
    assign(this);
    walk(this, dt, lean, sea);
    this.overboard(dt, env, lean, sea);
    this.hauling.forEach((s, i) => {
      const job = jobOf(this, s);
      s.team = this.at(job);
      if (i && !this.crew.some((h) => h.job === job && !h.swim)) { s.eta = null; return; }
      const goal = s.reefs[s.reef], full = clamp((s.aoa / DEG - 5) / 10, 0, 1); // 0 when it flaps, 1 when it pulls
      const toil = (1 + (this.aw.speed / KN / 32) ** 2) * (1 + 0.12 * sea) * (1 + Math.max(0, lean - 15) / 20) * (1 + full * Math.min(1, s.up * 3));
      const whole = (s === this.main ? CREW.main : CREW.jib) * this.design.rig * (goal > s.up ? CREW.hoist : goal > 0 ? CREW.reef : 1) * Math.min(CREW.worst, toil);
      const pace = lean > 60 ? 0 : TEAM[s.team] / whole; // on her side, you can only hang on
      s.eta = Math.abs(goal - s.up) / pace;
      s.up = goal > s.up ? Math.min(goal, s.up + pace * dt) : Math.max(goal, s.up - pace * dt);
    });
  }

  /** Over the low side. It never happens to you, or there would be nobody to turn back. */
  private fall(h: Hand) {
    if (h === this.crew[0] || h.swim || this.sunk) return;
    const low = this.heel > 0 ? 1 : -1;
    this.arm(h.x * this.design.long, 0, low * (this.design.halfBeam(h.x) + 1), at).add(this.pos);
    h.swim = { x: at.x, z: at.z, time: 0 };
    h.there = false;
    this.shout = 'Man overboard! A deckhand has gone over the side. Turn back and stop beside them.';
    this.note('A deckhand went overboard');
  }

  private overboard(dt: number, env: Env, lean: number, sea: number) {
    for (const h of this.crew) if (!h.swim && this.luck() < peril(h, lean, this.parts.hull.load) * dt) this.fall(h);
    let beside: Hand | null = null;
    for (const h of this.swimmers) {
      const s = h.swim!;
      s.time += dt;
      s.x += env.cx * dt;
      s.z += env.cz * dt;
      const dx = s.x - this.pos.x, dz = s.z - this.pos.z, half = this.design.spec.length / 2, along = clamp(dx * this.f.x + dz * this.f.z, -half, half);
      if (Math.hypot(dx - along * this.f.x, dz - along * this.f.z) < REACH.near && Math.hypot(this.vel.x - env.cx, this.vel.z - env.cz) < REACH.kn * KN) beside ??= h;
      else if (s.time > lasts(sea)) {
        this.crew.splice(this.crew.indexOf(h), 1);
        this.hands--;
        this.lost++;
        this.shout = 'You were too late. The deckhand in the water is gone.';
        this.note('A deckhand was lost');
      }
    }
    this.grab = beside && !this.sunk ? this.grab + dt : 0;
    if (beside && this.grab > REACH.hold) {
      this.grab = 0;
      Object.assign(beside, hand('rest'));
      this.shout = 'You have them back aboard, cold and wet but safe.';
      this.note('The deckhand was pulled out of the water');
    }
  }

  /** World offset from the CG of a point in boat coordinates. */
  arm(x: number, y: number, z: number, out: Vector3) {
    return out.set(0, 0, 0).addScaledVector(this.f, x - this.design.cg.x).addScaledVector(this.u, y - this.design.cg.y).addScaledVector(this.r, z);
  }

  private push(fx: number, fy: number, fz: number, at: Vector3) {
    this.F.x += fx; this.F.y += fy; this.F.z += fz;
    this.T.x += at.y * fz - at.z * fy;
    this.T.y += at.z * fx - at.x * fz;
    this.T.z += at.x * fy - at.y * fx;
  }

  private pushBody(fx: number, fz: number, at: Vector3) {
    const { f, r } = this;
    this.push(fx * f.x + fz * r.x, fx * f.y + fz * r.y, fx * f.z + fz * r.z, at);
  }

  step(dt: number, env: Env) {
    const { f, u, r, F, T, vel, pos, parts, design } = this;
    const MASS = design.mass;
    if (this.time === 0) pos.y += env.water(pos.x, pos.z, spot).y; // launch onto the sea, not into it
    if (this.time === 0) for (const s of [this.main, this.jib]) s.up = s.reefs[s.reef]; // set before casting off
    this.time += dt;
    this.work(dt, env);
    if (this.locked) this.rudder = this.loose;
    else if (this.helmed) this.loose = this.rudder;
    else this.rudder = this.loose -= this.loose * Math.min(1, dt * 1.5); // left alone it trails
    if (parts.rudder.health === 0) this.rudder = this.jam;
    this.leak(dt, env);
    F.set(0, -MASS * G, 0);
    T.set(0, 0, 0);
    omW.set(0, 0, 0).addScaledVector(f, this.om.x).addScaledVector(u, this.om.y).addScaledVector(r, this.om.z);

    if (env.seabed) this.touch(dt, env.seabed);
    if (this.cargo) this.push(0, -this.cargo * G, 0, this.arm(-0.1 * design.long, -0.15, 0, at));

    // Hull: each cell is lifted by the water it displaces and dragged along by the moving sea.
    let flowX = 0, flowY = 0, flowZ = 0;
    for (let i = 0; i < this.probes.length; i++) {
      const x = -LOA / 2 + (LOA * (Math.floor(i / 2) + 0.5)) / STATIONS;
      this.arm(x * design.long, 0.2, (i % 2 ? 0.5 : -0.5) * design.halfBeam(x), at);
      const w = env.water((this.px[i] = pos.x + at.x), (this.pz[i] = pos.z + at.z), this.probes[i]);
      flowX += w.vx; flowY += w.vy; flowZ += w.vz;
    }
    const n = this.probes.length;
    flowX /= n; flowY /= n; flowZ /= n;

    const weight = Math.min(1, (env.hs / 3.8) ** 3); // small breakers slap, big ones carry tonnes
    let vol = 0, slam = 0;
    for (const c of design.cells) {
      this.arm(c.x, c.y, c.z, at);
      const w = this.probes[c.probe];
      const X = pos.x + at.x, Y = pos.y + at.y, Z = pos.z + at.z;
      const surf = w.y + w.gx * (X - this.px[c.probe]) + w.gz * (Z - this.pz[c.probe]);
      const v = c.vol * clamp((surf - Y) / CELL_H + 0.5, 0, 1);
      // The tumbling crest rides on top of the surface and hits the topsides, while the keel sits in slower water
      // below. That mismatch is what rolls a boat caught beam-on.
      const roller = w.brk * Math.min(1.5, 0.3 * env.hs);
      if (roller > 0.05 && Y < surf + roller && Y > surf - 0.6) {
        rel.set(w.jx, 0, w.jz).sub(vel);
        rel.x -= omW.y * at.z - omW.z * at.y;
        rel.z -= omW.x * at.y - omW.y * at.x;
        // End-on the bow or stern parts the crest, so only the flow across the hull counts, at any angle of heel.
        const len = Math.hypot(f.x, f.z) || 1;
        const sx = -f.z / len, sz = f.x / len;
        const hit = rel.x * sx + rel.z * sz;
        if (hit * (w.jx * sx + w.jz * sz) > 0) {
          const bite = Math.min(1, w.brk * 2.5) * weight;
          const push = c.vol * CREST * bite * hit * Math.abs(hit);
          this.push(push * sx, 0, push * sz, at);
          slam = Math.max(slam, hit * hit * bite);
        }
      }
      if (v === 0) continue;
      vol += v;
      rel.set(w.vx, w.vy, w.vz).sub(vel);
      rel.x -= omW.y * at.z - omW.z * at.y;
      rel.y -= omW.z * at.x - omW.x * at.z;
      rel.z -= omW.x * at.y - omW.y * at.x;
      const up = rel.dot(u), side = rel.dot(r);
      slam = Math.max(slam, (Math.max(0, up) ** 2 + side * side) * (v / c.vol));
      const du = v * up * (5000 + 1500 * Math.abs(up));
      const ds = v * side * (400 + 450 * Math.abs(side));
      const b = RHO * G * v; // along the surface normal, which is what lets the boat surf
      this.push(-b * w.gx + du * u.x + ds * r.x, b + du * u.y + ds * r.y, -b * w.gz + du * u.z + ds * r.z, at);
    }
    this.submerged = vol / design.volume;
    const wet = clamp(vol / (MASS / RHO), 0, 1.3);

    const kn = () => `${(this.aw.speed / KN).toFixed(0)} kn of wind over the deck`;
    this.strain('hull', slam / (LIMIT.hull * design.stout), dt, () => 'Hull stove in by the sea');

    // Water aboard runs to the low side, which is what makes a flooded boat roll over.
    if (this.flood > 0) {
      const empty = 1 - this.flood / design.volume;
      tmp.set(clamp(-f.y * 12, -3, 3) * design.long * empty, 0.6 - 0.9 * empty, clamp(-r.y * 4, -1.1, 1.1) * empty);
      this.slosh.lerp(tmp, Math.min(1, dt * 1.5));
      this.arm(this.slosh.x, this.slosh.y, this.slosh.z, at);
      this.push(0, -RHO * this.flood * G, 0, at);
    }

    if (Math.abs(this.heel) > 115 * DEG && parts.rig.health > 0) this.damage('rig', 0.3 * dt, () => 'Mast snapped as the boat rolled over');

    // Hull resistance: friction, then a steep wave-making wall near hull speed (7.5 kn for 10 m).
    this.speed = (vel.x - flowX) * f.x + (vel.y - flowY) * f.y + (vel.z - flowZ) * f.z;
    const s = Math.abs(this.speed);
    const fr = s / design.hullSpeed, heavy = MASS + this.cargo + RHO * this.flood;
    // A light, beamy boat held fairly upright can climb over that wall and skim. Then drag hardly grows with speed.
    // Its 4.5% of her weight is about half the real figure, to make up for having no spinnaker.
    const light = 1 - smoothstep(22, 36, heavy / design.footprint);
    this.planing = this.speed > 0 ? light * smoothstep(0.75, 1.2, fr) * (1 - smoothstep(18 * DEG, 40 * DEG, Math.abs(this.heel))) * Math.min(1, wet * 2) : 0;
    const p = this.planing, wall = (1500 * design.waves * fr ** 6) / (1 + (fr / 2) ** 4);
    this.arm(0, -0.2, 0, at);
    this.pushBody(-Math.sign(this.speed) * (wet * (design.friction * (20 * s * s + 30 * s) * (1 - 0.4 * p) + wall * (1 - p)) + 0.045 * heavy * G * p), 0, at);
    if (p > 0) this.push(0, 0.3 * heavy * G * p, 0, this.arm(design.long, 0, 0, at)); // lifts her, bow first

    if (this.bare && !this.sunk) {
      const { ahead, turn } = this.oars, push = OARS.push * TEAM[this.rowers];
      this.pushBody(ahead * push * clamp(1 - (Math.sign(ahead) * this.speed) / OARS.speed, 0, 1.5), 0, this.arm(0, 0, 0, at));
      T.addScaledVector(u, -turn * push * OARS.arm * Math.max(0, 1 - (0.4 * s) / OARS.speed));
    }

    // Keel and rudder
    const under = (x: number, y: number, area: number, delta: number) => {
      this.arm(x * design.long, y, 0, at);
      const surf = this.probes[2 * clamp(Math.floor(((x + 5) / LOA) * STATIONS), 0, STATIONS - 1)].y;
      const depth = clamp((surf - pos.y - at.y) / 0.6 + 0.3, 0, 1);
      if (depth === 0) return 0;
      // Orbital motion fades with depth: 0.75 is typical for these waves at keel depth.
      rel.set((flowX - env.cx) * 0.75 + env.cx, flowY * 0.75, (flowZ - env.cz) * 0.75 + env.cz).sub(vel).sub(tmp.crossVectors(omW, at));
      const o = foil(rel.dot(f), rel.dot(r), delta, 0.5 * RHO * area * depth, FOIL);
      this.pushBody(o.x, o.z, at);
      return Math.hypot(o.x, o.z);
    };
    under(0, design.keel.y, design.keel.area, 0);
    this.strain('rudder', under(-4.3, -0.75, design.rudder, this.rudder) / ((LIMIT.rudder * design.rudder) / 0.6), dt, () => {
      this.jam = this.rudder;
      return `Rudder jammed ${Math.abs(this.rudder / DEG).toFixed(0)}° to ${this.rudder < 0 ? 'port' : 'starboard'}`;
    });

    // Sails
    env.wind(pos.x, pos.z, wind);
    this.arm(design.long, 10 * design.rig, 0, at);
    rel.copy(wind).sub(vel);
    this.aw.speed = Math.hypot(rel.dot(f), rel.dot(r));
    this.aw.angle = Math.atan2(-rel.dot(r), -rel.dot(f));
    let tipping = 0;
    for (const [sail, name] of [[this.main, 'main'], [this.jib, 'jib']] as const) {
      const set = parts.rig.health === 0 ? 0 : sail.up;
      const torn = parts[name].health === 0;
      const area = sail.area * set * (torn ? 0.12 : 1);
      parts[name].load = 0;
      this.arm(sail.x, 1.8 + (sail.y - 1.8) * Math.sqrt(sail.up), 0, at);
      const height = pos.y + at.y;
      rel.copy(wind).multiplyScalar((clamp(height, 1, 15) / 10) ** 0.11).sub(vel).sub(tmp.crossVectors(omW, at));
      const wx = rel.dot(f), wz = rel.dot(r);
      const V = Math.hypot(wx, wz);
      sail.free = Math.atan2(wz, -wx);
      // Slightly by the lee the sail stays put. Further round and it gybes.
      if (sail.free * sail.angle < 0 && Math.abs(sail.free) > Math.PI - 0.25) sail.free = Math.sign(sail.angle) * Math.PI;
      if (this.autoTrim) {
        const spill = Math.max(0, Math.abs(this.heel) - 22 * DEG) * 1.5;
        const want = clamp(Math.abs(sail.free) - 20 * DEG + spill, sail.min, sail.max);
        sail.sheet += clamp(want - sail.sheet, -0.4 * dt, 0.6 * dt);
      }
      sail.sheet = clamp(sail.sheet, sail.min, sail.max);
      const before = sail.angle;
      sail.angle += (clamp(sail.free, -sail.sheet, sail.sheet) - sail.angle) * Math.min(1, dt * clamp(V, 0.5, 8));
      sail.aoa = Math.abs(sail.free) - Math.abs(sail.angle);
      if (area === 0 || height < 0.5) continue;
      // The boom slams across in a gybe. Hauling the sheet in first takes the violence out of it.
      if (name === 'main' && before * sail.angle < 0 && Math.abs(sail.free) > 1.8 && !torn) {
        // Boom, sail and the air they drag along all stop at once, high up, and roll her towards the new side.
        const swing = 0.7 * V * (sail.sheet / sail.max);
        this.om.x += (Math.sign(sail.angle) * SWUNG * area * swing * Math.max(0, at.dot(u))) / design.inertia.x;
        const shock = (V / 15) ** 2 * set * (sail.sheet / sail.max) ** 2 * 0.6;
        if (shock > 0.1) {
          this.note(`Crash gybe in ${kn()}`);
          for (const h of this.crew) if (h.job === 'main' && this.luck() < shock * 1.5) this.fall(h); // the boom clears the cabin top
          this.damage('rig', shock, () => 'Mast came down in the gybe');
        }
      }
      const blanket = sail === this.jib && this.main.up > 0 ? 1 - 0.6 * smoothstep(140 * DEG, 165 * DEG, Math.abs(sail.free)) : 1;
      const o = foil(wx, wz, sail.angle, 0.5 * AIR * area * blanket, SAIL);
      this.pushBody(o.x, o.z, at);
      const force = Math.hypot(o.x, o.z);
      tipping += force * (at.y > 0 ? Math.hypot(at.x, at.y, at.z) : 0);
      if (torn) continue;
      const flapping = sail.aoa < 4 * DEG ? (0.5 * AIR * V * V * set) / LIMIT.flog : 0;
      this.strain(name, Math.max(force / sail.area / LIMIT.sail, flapping), dt,
        () => `${PART_LABEL[name]} ${flapping ? 'flogged itself to pieces' : 'blew out'} in ${kn()} (${reefName(sail).toLowerCase()})`);
    }
    if (parts.rig.health > 0) this.strain('rig', tipping / design.mast, dt, () => `Mast came down in ${kn()}`);

    // Windage of hull, mast and rigging
    this.arm(0, 2.5, 0, at);
    rel.copy(wind).multiplyScalar(0.85).sub(vel);
    const V = rel.length();
    this.pushBody(0.5 * AIR * 4 * V * rel.dot(f), 0.5 * AIR * 12 * V * rel.dot(r), at);

    // Integrate. The hull drags some water with it, more sideways and vertically than ahead.
    const M = MASS + this.cargo + RHO * this.flood;
    const ax = F.dot(f) / (M * (1 + 0.05 * wet));
    const ay = F.dot(u) / (M * (1 + 0.8 * wet));
    const az = F.dot(r) / (M * (1 + 0.5 * wet));
    vel.addScaledVector(f, ax * dt).addScaledVector(u, ay * dt).addScaledVector(r, az * dt);
    pos.addScaledVector(vel, dt);

    const o = this.om, I = design.inertia;
    const tx = T.dot(f) - o.y * o.z * (I.z - I.y);
    const ty = T.dot(u) - o.z * o.x * (I.x - I.z);
    const tz = T.dot(r) - o.x * o.y * (I.y - I.x);
    o.x += (tx / I.x) * dt;
    o.y += (ty / I.y) * dt;
    o.z += (tz / I.z) * dt;
    const a = o.length() * dt;
    if (a > 1e-9) this.q.multiply(dq.setFromAxisAngle(tmp.copy(o).normalize(), a)).normalize();
    this.axes();
  }
}
const at = new Vector3(), rel = new Vector3(), tmp = new Vector3(), omW = new Vector3(), wind = new Vector3();
const dq = new Quaternion();
const spot = newWater();
const normal = new Vector3();

export const MAX_RUDDER = 35 * DEG;
/** Rudder angle that steers towards a heading. */
export const helm = (b: Boat, heading: number) =>
  clamp(1.2 * wrap(heading - b.heading) + 1.5 * b.om.y, -MAX_RUDDER, MAX_RUDDER);
