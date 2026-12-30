// Draws the sea and sky. The vertex shader sums the same waves as Env.water().
import * as THREE from 'three';
import { LEE, SEA_MAP, WORLD } from './world.ts';
import { Env, N_GUSTS, N_WAVES, newWater } from './sim.ts';

export const HAZE = { fair: 0.00022, foul: 0.0011 }; // per metre
/** The colour of the night: hardly anything without a moon. Everything else is tinted to match. */
const STARLIT = new THREE.Color().setRGB(0.007, 0.01, 0.02), MOONLIT = new THREE.Color().setRGB(0.055, 0.072, 0.115);
/** 1 as the sun touches the horizon, 0 when it is well up or well down. */
const dusk = (y: number) => THREE.MathUtils.smoothstep(y, -0.2, 0) * (1 - THREE.MathUtils.smoothstep(y, 0.04, 0.4));

const seaMap = new THREE.DataTexture(SEA_MAP, WORLD.nx, WORLD.nz, THREE.RGBAFormat);
seaMap.minFilter = seaMap.magFilter = THREE.LinearFilter;
seaMap.needsUpdate = true;
// Random numbers for the ripples and foam, and for the ground in land.ts. Working them out for every pixel took a third of the frame on integrated graphics.
export const SPECKS = 256;
export const specks = new THREE.DataTexture(Uint8Array.from({ length: SPECKS * SPECKS }, () => Math.random() * 256), SPECKS, SPECKS, THREE.RedFormat);
specks.wrapS = specks.wrapT = THREE.RepeatWrapping;
specks.minFilter = specks.magFilter = THREE.LinearFilter;
specks.needsUpdate = true;
/** x: how much of the waves get here, y: depth / 25 m. Matches shelter() in world.ts. */
const SEA_MAP_GLSL = /* glsl */ `
  uniform sampler2D seaMap; uniform vec2 centre; uniform float lee;
  vec2 seaAt(vec2 p) { vec3 s = texture2D(seaMap, ((p + centre - vec2(${WORLD.x0}., ${WORLD.z0}.)) / ${WORLD.cell}. + .5) / vec2(${WORLD.nx}., ${WORLD.nz}.)).xyz; return vec2(s.x * (1. - lee * s.z), s.y); }`;

const SKY = /* glsl */ `
  uniform vec3 sun, moon, night; uniform float storm, dark, murk, dusk;
  vec3 sunlight() { return mix(vec3(1., .42, .13), vec3(1., .90, .72), smoothstep(0., .4, sun.y)); }
  float clear() { return (1. - storm * .85) * (1. - murk * .95); }
  vec3 air(vec3 d) {
    float h = max(d.y, 0.0);
    vec3 fair = mix(vec3(.62, .73, .76), vec3(.12, .29, .47), pow(h, .5));
    vec3 foul = mix(vec3(.36, .42, .44), vec3(.13, .17, .20), pow(h, .6));
    vec3 c = mix(fair, foul, storm);
    float s = max(dot(d, sun), 0.0);
    c = mix(c, vec3(.60, .65, .67), murk * exp(-h * 3.)) * mix(vec3(1.), night, dark);
    // Sunrise and sunset: red low down on the sun's side, fading to rose above and behind
    float facing = dot(normalize(d.xz + 1e-5), normalize(sun.xz + 1e-5)) * .5 + .5;
    vec3 warm = mix(vec3(1., .43, .15), vec3(.72, .40, .46), smoothstep(.02, .4, h + .25 * (1. - facing)));
    c = mix(c, warm * mix(1., .25, dark), dusk * clear() * exp(-h * 3.2) * (.22 + .73 * facing * facing));
    float m = max(dot(d, moon), 0.0);
    return c + clear() * (sunlight() * pow(s, 12.) * .22 * smoothstep(-.12, .05, sun.y) + night * pow(m, 60.) * 1.6 * dark);
  }
  /** The air with the sun and moon in it. */
  vec3 sky(vec3 d) {
    float s = max(dot(d, sun), 0.0), high = smoothstep(0., .4, sun.y);
    vec3 c = air(d) + clear() * sunlight() * smoothstep(-.06, 0., sun.y) * (pow(s, 900.) * mix(.7, 6., high) + smoothstep(.99985, .99992, s) * 1.5);
    // The moon is a ball lit by the sun, so its phase takes care of itself.
    vec3 q = (d - moon * dot(d, moon)) / .019;
    float r2 = dot(q, q);
    if (r2 < 1. && dot(d, moon) > 0.) {
      float lit = smoothstep(-.04, .16, dot(q - moon * sqrt(1. - r2), sun));
      c += clear() * lit * smoothstep(1., .85, r2) * mix(vec3(.16), vec3(.92, .90, .80), dark);
    }
    return c;
  }`;

export class Ocean {
  group = new THREE.Group();
  storm = { value: 0 };
  haze = { value: HAZE.fair }; // per metre, everything counted
  private dark = { value: 0 };
  private dusk = { value: 0 };
  private sun = { value: new THREE.Vector3() };
  private moon = { value: new THREE.Vector3() };
  private night = { value: new THREE.Color() };
  private murk = { value: 0 };
  private waves = Array.from({ length: N_WAVES }, () => new THREE.Vector4());
  private gusts = Array.from({ length: N_GUSTS }, () => new THREE.Vector3());
  private u = {
    waves: { value: this.waves }, gusts: { value: this.gusts }, chop: { value: 1 }, gust: { value: 0 },
    origin: { value: new THREE.Vector2() }, time: { value: 0 }, wind: { value: 0 },
    sun: this.sun, moon: this.moon, night: this.night, dusk: this.dusk, storm: this.storm, dark: this.dark, murk: this.murk, haze: this.haze, squall: { value: new THREE.Vector4(0, 0, 1, 0) }, seaMap: { value: seaMap }, specks: { value: specks }, centre: { value: new THREE.Vector2() }, lee: { value: 0 },
  };
  private sea: THREE.Mesh;

  constructor() {
    this.sea = new THREE.Mesh(polarGrid(), new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: /* glsl */ `
        uniform vec4 waves[${N_WAVES}]; uniform float chop;
        varying vec2 p0; varying vec3 world;
        ${SEA_MAP_GLSL}
        void main() {
          p0 = position.xz;
          float sh = seaAt(p0).x;
          float spacing = length(p0) * .03 + .02;
          vec3 p = vec3(p0.x, 0., p0.y);
          for (int i = 0; i < ${N_WAVES}; i++) {
            vec4 w = waves[i]; float k = length(w.xy);
            // Drop waves too short for the mesh this far out.
            float a = sh * w.z * smoothstep(2., 4., 6.2832 / k / spacing);
            float th = dot(w.xy, p0) - w.w;
            p.xz -= w.xy / k * a * chop * sin(th);
            p.y += a * cos(th);
          }
          vec4 wp = modelMatrix * vec4(p, 1.);
          world = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec4 waves[${N_WAVES}]; uniform vec3 gusts[${N_GUSTS}];
        uniform float chop, gust, time, wind, haze; uniform vec2 origin; uniform vec4 squall; uniform sampler2D specks;
        varying vec2 p0; varying vec3 world;
        ${SKY}
        ${SEA_MAP_GLSL}
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return texture2D(specks, (i + f + .5) / ${SPECKS}.).r; // the filter blends the four corners
        }
        float ripple(vec2 p) { return noise(p * 1.7 + time * .9) + .5 * noise(p * 3.9 - time * 1.3) + .25 * noise(p.yx * 8.3 + time * 1.7); }
        void main() {
          vec3 toEye = cameraPosition - world; float dist = length(toEye); vec3 v = toEye / dist;
          vec2 here = seaAt(p0); float depth = here.y * 25.;
          vec2 slope = vec2(0.); float steep = 0.;
          for (int i = 0; i < ${N_WAVES}; i++) {
            vec4 w = waves[i]; float k = length(w.xy);
            float a = here.x * w.z * smoothstep(1., 3., 6.2832 / k / (dist * .012 + .02));
            float th = dot(w.xy, p0) - w.w;
            slope -= w.xy * a * sin(th);
            steep += k * a * cos(th) * chop;
          }
          float g = 0.;
          for (int i = 0; i < ${N_GUSTS}; i++) g += cos(dot(gusts[i].xy, p0) - gusts[i].z);
          g = clamp(g / 3., -1., 1.) * gust;
          float rain = 1. - smoothstep(.55, 1., length(p0 - squall.xy) / squall.z);
          float local = (wind + squall.w * rain) * (1. + g);

          // Ripples need fixed world coordinates, wrapped to keep float precision.
          vec2 q = p0 + origin;
          float near = 1. / (1. + dist * .03);
          float e = .12, r0 = ripple(q);
          vec2 rs = vec2(ripple(q + vec2(e, 0.)) - r0, ripple(q + vec2(0., e)) - r0) / e;
          slope += rs * near * clamp(local / 12., .04, 1.) * .13;

          vec3 n = normalize(vec3(-slope.x, 1., -slope.y));
          float fres = .02 + .98 * pow(1. - max(dot(n, v), 0.), 5.);
          fres = min(fres, .75);
          vec3 refl = reflect(-v, n); refl.y = abs(refl.y);
          vec3 deep = mix(vec3(.008, .075, .105), vec3(.025, .065, .075), storm);
          vec3 lit = mix(vec3(.02, .24, .25), vec3(.06, .15, .15), storm);
          vec3 body = mix(deep, lit, clamp(world.y * .18 + steep * .7, 0., .8));
          body = mix(body, mix(vec3(.05, .33, .32), vec3(.10, .20, .19), storm), smoothstep(7., 1., depth) * .8); // shoals show pale
          body *= (1. - clamp(g, -.5, .5) * .9) * (1. - .45 * rain * step(.1, squall.w));
          body *= mix(vec3(1.), night * 1.4, dark);
          vec3 c = mix(body, sky(normalize(refl)), fres * (1. - clamp(g, 0., .5) * .5));

          float foam = smoothstep(.17, .40, steep) * smoothstep(8., 18., local);
          foam *= smoothstep(.35, .85, noise(q * 1.3) * .6 + noise(q * 5.) * .4 + foam * .45);
          // Surf wherever the bottom comes close to the surface
          float surf = smoothstep(2.6, .2, depth + .5 * sin(depth * 5. - time * 1.4)) * smoothstep(.3, .75, noise(q * .8 + time * .3) * .6 + noise(q * 3.1) * .4 + wind * .006);
          foam = max(foam, surf);
          c = mix(c, vec3(.80, .85, .85) * (1. - storm * .35) * mix(vec3(1.), night * 2.2, dark), foam * .9);

          vec3 hz = air(normalize(vec3(-v.x, .015, -v.z)));
          c = mix(c, hz, 1. - exp(-dist * haze));
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    }));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { sun: this.sun, moon: this.moon, night: this.night, dusk: this.dusk, storm: this.storm, dark: this.dark, murk: this.murk },
      vertexShader: `varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec3 d; ${SKY}
        float star(vec3 p) { vec3 i = floor(p), q = fract(i * .1031); q += dot(q, q.yzx + 33.33); return step(.9975, fract((q.x + q.y) * q.z)) * smoothstep(.45, .1, length(fract(p) - .5)); }
        void main() { vec3 n = normalize(d);
        gl_FragColor = vec4(sky(n) + star(n * 130.) * dark * step(dot(n, moon), .9998) * (1. - murk) * (1. - storm) * smoothstep(.02, .25, n.y) * .7, 1.);
        #include <colorspace_fragment>
      }`,
    }));
    this.sea.frustumCulled = dome.frustumCulled = false;
    this.group.add(dome, this.sea);
  }

  /** What daylight, dusk or night does to the colour of things. */
  tint = new THREE.Color();

  update(env: Env, x: number, z: number, time: number) {
    this.group.position.set(x, 0, z);
    this.sun.value.copy(env.sun as THREE.Vector3);
    this.moon.value.copy(env.moon as THREE.Vector3);
    this.dusk.value = dusk(env.sun.y);
    // Phases relative to the boat keep the shader accurate far from the world origin.
    for (let i = 0; i < N_WAVES; i++)
      this.waves[i].set(env.kx[i], env.kz[i], env.a[i], (env.phase[i] - env.kx[i] * x - env.kz[i] * z) % (2 * Math.PI));
    for (let i = 0; i < N_GUSTS; i++)
      this.gusts[i].set(env.gkx[i], env.gkz[i], (env.gphase[i] - env.gkx[i] * x - env.gkz[i] * z) % (2 * Math.PI));
    this.u.centre.value.set(x, z);
    this.u.lee.value = LEE * env.swell;
    this.u.chop.value = env.chop;
    this.u.gust.value = env.gust;
    this.u.wind.value = env.windKn;
    this.u.origin.value.set(x % 4096, z % 4096);
    this.u.time.value = time % 3600;
    const rain = env.squallAt(x, z), q = env.squall;
    this.storm.value = Math.max(THREE.MathUtils.smoothstep(env.seaKn, 14, 38), 0.8 * rain);
    this.dark.value = env.dark;
    this.murk.value = env.murk;
    this.night.value.lerpColors(STARLIT, MOONLIT, env.moonlit * (1 - 0.8 * this.storm.value) * (1 - 0.5 * env.murk));
    this.tint.setRGB(1, 1 - 0.22 * this.dusk.value, 1 - 0.4 * this.dusk.value).lerp(this.night.value, env.dark);
    this.haze.value = HAZE.fair + (HAZE.foul - HAZE.fair) * this.storm.value + 0.009 * env.murk + 0.002 * rain;
    if (q) this.u.squall.value.set(q.x - x, q.z - z, q.r, q.kn);
    else this.u.squall.value.w = 0;
  }
}

/** A plain sky over a dark sea, for shiny things to reflect. */
export function skylight(renderer: THREE.WebGLRenderer) {
  const W = 8, H = 64, px = new Float32Array(W * H * 4), c = new THREE.Color();
  const ZENITH = new THREE.Color(0.2, 0.42, 0.68), HORIZON = new THREE.Color(0.85, 0.93, 0.95), SEA = new THREE.Color(0.03, 0.11, 0.14);
  for (let j = 0; j < H; j++) {
    const up = (j / (H - 1)) * 2 - 1;
    if (up > 0) c.lerpColors(HORIZON, ZENITH, up ** 0.6);
    else c.lerpColors(HORIZON, SEA, Math.min(1, -up * 8));
    for (let i = 0; i < W; i++) px.set([c.r, c.g, c.b, 1], (j * W + i) * 4);
  }
  const map = new THREE.DataTexture(px, W, H, THREE.RGBAFormat, THREE.FloatType);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.needsUpdate = true;
  const maker = new THREE.PMREMGenerator(renderer), { texture } = maker.fromEquirectangular(map);
  maker.dispose();
  map.dispose();
  return texture;
}

/** Rings that widen with distance: fine beside the hull, coarse at the horizon. */
function polarGrid() {
  const SEG = 256, pos = [0, 0, 0], idx: number[] = [];
  let rings = 0;
  for (let r = 0.4; r < 4500; r += Math.max(0.3, r * 0.028)) {
    for (let s = 0; s < SEG; s++) pos.push(r * Math.cos((s / SEG) * 2 * Math.PI), 0, r * Math.sin((s / SEG) * 2 * Math.PI));
    const cur = 1 + rings * SEG;
    for (let s = 0; s < SEG; s++) {
      const n = (s + 1) % SEG;
      if (rings === 0) idx.push(0, cur + n, cur + s);
      else idx.push(cur - SEG + s, cur - SEG + n, cur + s, cur - SEG + n, cur + n, cur + s);
    }
    rings++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** Foam trail astern. */
export class Wake {
  private static N = 70;
  private pts: { x: number; z: number; rx: number; rz: number; t: number; s: number }[] = [];
  private geo = new THREE.BufferGeometry();
  private w = newWater();
  mesh: THREE.Mesh;

  constructor() {
    const N = Wake.N, idx: number[] = [];
    for (let i = 0; i < N - 1; i++) for (let j = 5 * i; j < 5 * i + 4; j++) idx.push(j, j + 1, j + 5, j + 1, j + 6, j + 5);
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 15), 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 20), 4));
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false;
  }

  clear() { this.pts.length = 0; }

  update(env: Env, x: number, z: number, r: THREE.Vector3, speed: number, now: number) {
    const last = this.pts[0];
    if (!last || Math.hypot(x - last.x, z - last.z) > 1) {
      this.pts.unshift({ x, z, rx: r.x, rz: r.z, t: now, s: Math.max(0, speed) });
      this.pts.length = Math.min(this.pts.length, Wake.N);
    }
    const pos = this.geo.attributes.position as THREE.BufferAttribute;
    const col = this.geo.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < this.pts.length; i++) {
      const p = this.pts[i], age = now - p.t, half = 1.1 + age * 0.09;
      const a = Math.min(0.5, p.s * 0.09) * Math.min(1, (age * p.s) / 2.5) * Math.max(0, 1 - age / 24) * (1 - i / Wake.N); // fades in, for when the stern lifts clear
      // Foam fades to nothing at the edges. Fewer strips than this and wave crests poke through them.
      for (const side of [-1, -0.5, 0, 0.5, 1]) {
        const X = p.x + p.rx * half * side, Z = p.z + p.rz * half * side, v = 5 * i + 2 + 2 * side;
        pos.setXYZ(v, X, env.water(X, Z, this.w).y + 0.06 + 0.001 * i, Z); // higher further off, where the sea is drawn more coarsely
        col.setXYZW(v, 0.8, 0.88, 0.88, a * (1 - Math.abs(side)));
      }
    }
    this.geo.setDrawRange(0, Math.max(0, this.pts.length - 1) * 24);
    pos.needsUpdate = col.needsUpdate = true;
  }
}
