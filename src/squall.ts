// What a squall looks like: a bank of ragged cloud, low and dark along its front edge, with rain hanging under it.
import * as THREE from 'three';
import { dice } from './almanac.ts';
import type { Env, Squall } from './sim.ts';
import { fog } from './land.ts';

const CLOUD = 0, RAIN = 1, SPRAY = 2;
const NOISE = `
  float hash(vec2 p) { vec3 q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
  float fbm(vec2 p) { return noise(p) * .5 + noise(p * 2.1 + 7.) * .27 + noise(p * 4.3 + 3.) * .15 + noise(p * 8.7) * .08; }`;

/** Soft patches that turn to face you. Sideways places are in squall radii, with +x the way it is going; heights are in metres. */
function patches() {
  const rand = dice(77), spread = () => rand() * 2 - 1, at: number[] = [], size: number[] = [], kind: number[] = [];
  const add = (k: number, x: number, y: number, z: number, w: number, h: number, shade: number) => { at.push(x, y, z); size.push(w, h); kind.push(k, rand() * 100, shade); };
  const disc = (r: number) => { const a = rand() * 2 * Math.PI, d = r * Math.sqrt(rand()); return [d * Math.cos(a), d * Math.sin(a)]; };
  // From the top down, so that the dark base is drawn over the paler heads.
  for (let i = 0; i < 26; i++) { const [x, z] = disc(1.7); add(CLOUD, x - 0.3, 520 + 170 * rand(), z * 1.3, 1.5 + rand(), 330 + 150 * rand(), 0.75 + 0.25 * rand()); }
  for (let i = 0; i < 34; i++) { const [x, z] = disc(1.6); add(CLOUD, x, 330 + 120 * rand(), z * 1.3, 1.2 + 0.8 * rand(), 230 + 120 * rand(), 0.35 + 0.3 * rand()); }
  for (let i = 0; i < 26; i++) { const [x, z] = disc(0.8); add(RAIN, x, 135, z, 0.5 + 0.6 * rand(), 330, 0.4 + 0.4 * rand()); }
  for (let i = 0; i < 22; i++) { const [x, z] = disc(0.95); add(SPRAY, x, 12, z, 0.7 + 0.5 * rand(), 50 + 40 * rand(), 1); }
  for (let i = 0; i < 26; i++) { // the shelf along the front
    const a = spread() * 1.35, d = 1.05 + 0.2 * rand();
    add(CLOUD, d * Math.cos(a), 235 + 45 * rand() + 60 * Math.abs(a), d * Math.sin(a) * 1.25, 0.9 + 0.5 * rand(), 95 + 60 * rand(), 0.05 + 0.2 * rand());
  }
  const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1);
  g.index = quad.index;
  g.setAttribute('position', quad.attributes.position);
  g.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(at), 3));
  g.setAttribute('size', new THREE.InstancedBufferAttribute(new Float32Array(size), 2));
  g.setAttribute('kind', new THREE.InstancedBufferAttribute(new Float32Array(kind), 3));
  return g;
}

const THUNDERY = 14; // kn of extra wind at which a squall brings lightning
const DROPS = 2600, BOX = 26; // drops round the camera, in a cube this many metres across
function drops() {
  const p = new Float32Array(DROPS * 6), end = new Float32Array(DROPS * 2);
  for (let i = 0; i < DROPS; i++) {
    const at = [Math.random(), Math.random(), Math.random()];
    p.set([...at, ...at], i * 6);
    end[2 * i + 1] = 1; // the other end of the streak
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('end', new THREE.BufferAttribute(end, 1));
  return g;
}

export class SquallView {
  group = new THREE.Group();
  private u = {
    centre: { value: new THREE.Vector3() }, // x, z, radius
    going: { value: new THREE.Vector2(1, 0) }, time: { value: 0 }, haze: { value: 0 }, there: { value: 0 }, flash: { value: new THREE.Vector3() }, // where lightning is, x and z, and how bright
    air: { value: fog.color }, night: { value: new THREE.Color() },
    drift: { value: new THREE.Vector3() }, wet: { value: 0 }, // for the drops
  };
  private fall = { value: new THREE.Vector3() }; // how a drop is smeared, m
  private bank: THREE.Mesh;
  private rain: THREE.LineSegments;
  private bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xdfe6ff, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  private next = 0; // time of the next strike
  private struck = -99;
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  glare = 0; // 0..1, how much lightning lights up the world round you
  onStrike?: (x: number, z: number) => void;
  private last: Squall | null = null;
  private born = 0;

  constructor() {
    const common = { uniforms: this.u, transparent: true, depthWrite: false };
    this.bank = new THREE.Mesh(patches(), new THREE.ShaderMaterial({
      ...common, side: THREE.DoubleSide,
      vertexShader: `
        attribute vec3 at, kind; attribute vec2 size;
        uniform vec3 centre, flash; uniform vec2 going; uniform float time;
        varying vec2 p, scale; varying vec3 k; varying float far, high, lit;
        void main() {
          vec2 l = at.xz + .05 * sin(time * .06 + kind.y + vec2(0., 2.));
          vec3 o = vec3(centre.x + (going.x * l.x - going.y * l.y) * centre.z, at.y, centre.y + (going.y * l.x + going.x * l.y) * centre.z);
          vec2 to = normalize(cameraPosition.xz - o.xz + .001);
          vec3 w = o + vec3(to.y, 0., -to.x) * position.x * size.x * centre.z + vec3(0., position.y * size.y, 0.);
          if (kind.x == 1.) w.xz += going * w.y * .45; // the wind aloft is ahead, so the rain trails
          far = distance(cameraPosition.xz, o.xz); high = w.y;
          lit = flash.z * exp(-distance(flash.xy, w.xz) / 260.);
          p = position.xy * 2.; k = kind; scale = vec2(size.x * centre.z, size.y) / 100.;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }`,
      fragmentShader: `
        uniform float time, haze, there; uniform vec3 air, night;
        varying vec2 p, scale; varying vec3 k; varying float far, high, lit; ${NOISE}
        void main() {
          float a; vec3 c;
          if (k.x == 1.) { // shafts of rain, heavier here and thinner there
            float x = p.x * scale.x + k.y;
            float shaft = smoothstep(.25, .75, noise(vec2(x * 1.6, k.y)) * .7 + noise(vec2(x * 5., k.y)) * .3);
            float streak = .75 + .25 * noise(vec2(x * 28., p.y * 3. + time * 2.5));
            a = (1. - smoothstep(.1, 1., abs(p.x))) * shaft * streak * k.z * smoothstep(1., .4, p.y);
            c = mix(vec3(.15, .175, .19), vec3(.25, .285, .3), smoothstep(150., 0., high));
          } else {
            float n = fbm(p * scale * .55 + k.y + vec2(time * .012, 0.)), d = 1. - length(p);
            a = smoothstep(.05, .6, d + (n - .5) * 1.3) * smoothstep(0., .25, d);
            if (k.x == 2.) { a *= .22; c = vec3(.3, .34, .35); }
            else {
              a *= .9 * (1. - .75 * smoothstep(480., 820., high)); // melts into the sky
              c = mix(vec3(.075, .095, .11), vec3(.34, .38, .41), clamp(k.z + p.y * .22 + (n - .5) * .7, 0., 1.));
            }
          }
          a *= there * smoothstep(60., 380., far); // nothing to bump into close to
          c = mix(c * night + vec3(.42, .47, .62) * lit, air, 1. - exp(-far * haze * .8));
          gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`,
    }));
    this.rain = new THREE.LineSegments(drops(), new THREE.ShaderMaterial({
      ...common,
      vertexShader: `
        attribute float end; uniform vec3 drift, fall; varying float a;
        void main() {
          vec3 q = mod(position * ${BOX}. + drift * (.8 + .4 * fract(position.x * 71.)) - cameraPosition, ${BOX}.) - ${BOX / 2}.;
          a = smoothstep(1., 3., length(q)) * smoothstep(${BOX / 2}., 5., length(q));
          gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + q + end * fall, 1.);
        }`,
      fragmentShader: `uniform float wet; uniform vec3 night; varying float a; void main() { gl_FragColor = vec4(vec3(.62, .68, .7) * night, a * wet * .4);
        #include <colorspace_fragment>
      }`,
      uniforms: { ...this.u, fall: this.fall },
    }));
    this.bank.frustumCulled = this.rain.frustumCulled = this.bolt.frustumCulled = false;
    this.bolt.renderOrder = 2;
    this.bank.renderOrder = 1;
    this.rain.renderOrder = 2;
    this.group.add(this.bank, this.bolt, this.rain);
  }

  /** Lightning somewhere in the squall, though never on top of you. Some of it stays up in the cloud. */
  private strike(q: Squall, eye: THREE.Vector3, time: number) {
    let x = 0, z = 0;
    do {
      const a = Math.random() * 2 * Math.PI, d = q.r * Math.sqrt(Math.random());
      x = q.x + d * Math.cos(a);
      z = q.z + d * Math.sin(a);
    } while (Math.hypot(x - eye.x, z - eye.z) < 150);
    this.struck = time;
    this.u.flash.value.set(x, z, 0);
    this.bolt.visible = Math.random() < 0.65;
    if (this.bolt.visible) {
      // A jagged ribbon in the plane that faces you, with a few forks that peter out
      const off = Math.hypot(x - eye.x, z - eye.z), rx = (eye.z - z) / off, rz = (x - eye.x) / off, p: number[] = [];
      const run = (side: number, y: number, to: number, lean: number, wide: number) => {
        while (y > to && wide > 0.15 + off / 2200) {
          const s = side + (Math.random() * 2 - 1) * 13 + lean, down = y - 8 - Math.random() * 14, thin = wide * (lean ? 0.93 : 0.99);
          const at = (u: number, v: number) => [x + rx * u, v, z + rz * u];
          p.push(...at(side - wide, y), ...at(side + wide, y), ...at(s - thin, down), ...at(side + wide, y), ...at(s + thin, down), ...at(s - thin, down));
          if (!lean && Math.random() < 0.22) run(s, down, 30, (Math.random() < 0.5 ? -1 : 1) * (7 + Math.random() * 8), wide * 0.75);
          side = s;
          y = down;
          wide = thin;
        }
      };
      run(0, 290, -5, 0, 0.5 + off / 550); // no thinner than a pixel far off
      this.bolt.geometry.dispose();
      this.bolt.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    }
    this.onStrike?.(x, z);
  }

  update(env: Env, time: number, haze: number, eye: THREE.Vector3, night: THREE.Color) {
    const q = env.squall, { u } = this, dt = Math.min(0.1, Math.max(0, time - u.time.value));
    if (q && q !== this.last) { this.born = time; this.next = time + 12 + Math.random() * 8; }
    this.last = q;
    u.time.value = time;
    this.group.visible = !!q;
    this.glare = 0;
    if (!q) return;
    const off = Math.hypot(q.x - eye.x, q.z - eye.z), sin = Math.sin(env.windFrom), cos = Math.cos(env.windFrom);
    u.centre.value.set(q.x, q.z, q.r);
    u.going.value.set(-sin, cos);
    // It gathers and fades rather than popping in and out.
    u.there.value = THREE.MathUtils.smoothstep(time - this.born, 0, 20) * (1 - THREE.MathUtils.smoothstep(off, 2000, 2500));
    if (q.kn > THUNDERY && time > this.next && off < 2000) {
      this.next = time + 5 + Math.random() * 13;
      this.strike(q, eye, time);
    }
    // One flash and a weaker second, or a single slow glow for those who ask for less motion.
    const t = time - this.struck, flash = this.calm.matches ? 0.35 * Math.exp(-t * 2) : Math.exp(-t * 9) + (t > 0.4 ? 0.6 * Math.exp(-(t - 0.4) * 6) : 0);
    u.flash.value.z = flash * u.there.value;
    (this.bolt.material as THREE.MeshBasicMaterial).opacity = Math.min(1, flash * 1.6) * u.there.value;
    this.glare = flash * Math.exp(-Math.hypot(u.flash.value.x - eye.x, u.flash.value.y - eye.z) / 500);
    u.haze.value = haze;
    u.night.value.copy(night);
    u.wet.value = env.squallAt(eye.x, eye.z);
    this.rain.visible = u.wet.value > 0.01;
    const blow = env.knAt(eye.x, eye.z) * 0.35;
    this.fall.value.set(-sin * blow, -9, cos * blow).multiplyScalar(0.045);
    u.drift.value.addScaledVector(this.fall.value, dt / 0.045);
  }
}
