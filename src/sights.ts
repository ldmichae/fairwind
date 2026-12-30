// What the trip puts in front of you: squalls, salvage, yachts in trouble, and lights in the dark.
import * as THREE from 'three';
import type { Find } from './events.ts';
import type { Vessel } from './traffic.ts';
import { type Boat, DEG, type Env, newWater, wrap } from './sim.ts';
import { MARKS } from './world.ts';

const mat = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
const HOVER = { red: 2.4, green: 2.6, danger: 4, berth: 1.6 };

function canvasTexture(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  return new THREE.CanvasTexture(c);
}

function wreck() {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(4, 1.3, 1.4), mat(0xe9e4d6));
  hull.position.y = 0.7;
  const deck = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2).scale(4, 1, 1.4), mat(0x9c7a4c));
  deck.position.y = 0.7;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.6, 1.4), mat(0xd8d4c6));
  cabin.position.set(0.4, 1, 0);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 8), mat(0x9aa2a5));
  mast.rotation.set(1.35, 0, 0.3);
  mast.position.set(0.6, 0.9, 2.6);
  g.add(hull, deck, cabin, mast);
  return g;
}
function flotsam() {
  const g = new THREE.Group();
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.2, 1.5), mat(0xb98a4a));
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6), mat(0x3a3a3a)), flag = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.6, 0.04), mat(0xe8701c));
  pole.position.y = 1.7;
  flag.position.set(0.45, 2.7, 0);
  g.add(crate, pole, flag);
  return g;
}

const LIVERY = { ferry: [0xf0eee6, 0x23577a], coaster: [0x7c2f27, 0xd9cfb4], trawler: [0x2f6b57, 0xe8e2d2], patrol: [0x7d8a91, 0xeef1f1] };
/** Bow towards +x, waterline at 0. */
function ship(s: Vessel) {
  const g = new THREE.Group(), [paint, house] = LIVERY[s.kind].map(mat), small = s.long < 20, high = small ? 1.8 : 3.6, L = s.long, B = s.wide;
  const plan = new THREE.Shape([[-0.5, -0.42], [0.22, -0.5], [0.5, 0], [0.22, 0.5], [-0.5, 0.42]].map(([x, y]) => new THREE.Vector2(x * L, y * B)));
  const hull = new THREE.Mesh(new THREE.ExtrudeGeometry(plan, { depth: high + 2, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -2, 0), paint);
  const block = (l: number, h: number, w: number, x: number, y: number, m: THREE.Material) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(l * L, h, w * B), m);
    o.position.set(x * L, y + h / 2, 0);
    g.add(o);
  };
  g.add(hull);
  if (s.kind === 'ferry') {
    block(0.62, 3, 0.8, -0.08, high, house);
    block(0.4, 2.6, 0.7, -0.04, high + 3, paint);
    block(0.08, 4, 0.25, -0.2, high + 5.6, house);
  } else {
    block(s.kind === 'patrol' ? 0.36 : 0.16, small ? 3 : 7, 0.7, s.kind === 'patrol' ? 0 : small ? 0.12 : -0.36, high, house);
    if (s.kind === 'coaster') block(0.56, 1.2, 0.7, 0.03, high, mat(0x5a6a62));
    else block(0.02, 6, 0.06, -0.3, high, mat(0x3a3a3a));
  }
  return g;
}
const FLEET = 3, LAMPS = 4; // ships at once, and lights on each

export class Sights {
  group = new THREE.Group();
  private rain: THREE.Mesh;
  private cloud: THREE.Mesh;
  private shown = new Map<Find | Vessel, THREE.Group>();
  private lamps: THREE.Points;
  private w = newWater();
  private up = new THREE.Vector3(0, 1, 0);
  private n = new THREE.Vector3();
  private lamp = new THREE.PointLight(0xffd6a0, 0, 30, 1.5); // the boat's own, so you can see the deck
  private marks: THREE.Points;
  private tall: THREE.Points;
  private flare: THREE.Points;
  private towers: THREE.Vector3[];

  constructor(towers: THREE.Vector3[]) {
    this.towers = towers;
    const curtain = canvasTexture(256, 128, (g) => {
      const fade = g.createLinearGradient(0, 0, 0, 128);
      fade.addColorStop(0, 'rgb(255 255 255 / .95)');
      fade.addColorStop(1, 'rgb(255 255 255 / .55)');
      g.fillStyle = fade;
      g.fillRect(0, 0, 256, 128);
      g.globalCompositeOperation = 'destination-out';
      for (let x = 0; x < 256; x += 2) {
        g.fillStyle = `rgb(0 0 0 / ${0.35 * Math.abs(Math.sin(x * 12.9898) * 43758.5 % 1)})`;
        g.fillRect(x, 20, 2, 108);
      }
    });
    this.rain = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 0.9, 420, 48, 1, true).translate(0, 205, 0),
      new THREE.MeshBasicMaterial({ map: curtain, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.cloud = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 12).scale(1.7, 1, 1.7), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.93, depthWrite: false }));
    const glow = canvasTexture(64, 64, (g) => {
      const c = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      c.addColorStop(0, '#fff');
      c.addColorStop(0.25, 'rgb(255 255 255 / .8)');
      c.addColorStop(1, 'rgb(255 255 255 / 0)');
      g.fillStyle = c;
      g.fillRect(0, 0, 64, 64);
    });
    const points = (n: number, size: number) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const p = new THREE.Points(geo, new THREE.PointsMaterial({ map: glow, size, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      p.frustumCulled = false;
      return p;
    };
    this.marks = points(MARKS.length, 12);
    this.lamps = points(FLEET * LAMPS, 13);
    this.tall = points(towers.length, 34);
    this.flare = points(1, 30);
    (this.flare.material as THREE.PointsMaterial).blending = THREE.NormalBlending; // stays red against a bright sky
    this.group.add(this.rain, this.cloud, this.lamp, this.marks, this.tall, this.lamps, this.flare);
  }

  update(env: Env, b: Boat, finds: readonly Find[], ships: readonly Vessel[], storm: number, haze: number, time: number, eye: THREE.Vector3, night: THREE.Color) {
    const q = env.squall;
    this.rain.visible = this.cloud.visible = !!q;
    if (q) {
      this.rain.position.set(q.x, 0, q.z);
      this.rain.scale.set(q.r, 1, q.r);
      this.cloud.position.set(q.x, 440, q.z);
      this.cloud.scale.set(q.r, 70, q.r);
      const grey = 0.16 - 0.06 * storm;
      for (const m of [this.rain, this.cloud]) (m.material as THREE.MeshBasicMaterial).color.setRGB(grey, grey * 1.15, grey * 1.25).multiply(night);
      (this.rain.material as THREE.MeshBasicMaterial).opacity = 0.75 - 0.6 * env.squallAt(eye.x, eye.z);
    }

    for (const [f, g] of this.shown) if (!(finds as readonly unknown[]).includes(f) && !(ships as readonly unknown[]).includes(f)) {
      this.group.remove(g);
      g.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } });
      this.shown.delete(f);
    }
    for (const f of finds) {
      let g = this.shown.get(f);
      if (!g) {
        g = f.kind === 'distress' ? wreck() : flotsam();
        this.group.add(g);
        this.shown.set(f, g);
      }
      const w = env.water(f.x, f.z, this.w);
      g.position.set(f.x, w.y - (f.kind === 'distress' ? 0.35 : 0.1), f.z);
      g.quaternion.setFromUnitVectors(this.up, this.n.set(-w.gx, 1, -w.gz).normalize());
    }

    for (const s of ships) {
      let g = this.shown.get(s);
      if (!g) {
        g = ship(s);
        this.group.add(g);
        this.shown.set(s, g);
      }
      g.position.set(s.x, env.water(s.x, s.z, this.w).y * 0.3, s.z); // too big to bob much
      g.rotation.y = Math.PI / 2 - s.heading;
    }

    this.lamp.position.set(b.pos.x + b.u.x * 4 - b.f.x * 2, b.pos.y + b.u.y * 4, b.pos.z + b.u.z * 4 - b.f.z * 2);
    this.lamp.intensity = b.sunk ? 0 : 5 * env.dark;

    const need = Math.max(env.dark, env.murk * 0.7);
    const put = (p: THREE.Points, i: number, x: number, y: number, z: number, on: number, c: readonly [number, number, number]) => {
      const a = on * Math.exp(-haze * 0.3 * Math.hypot(x - eye.x, z - eye.z)); // a light carries further than a shape
      (p.geometry.attributes.position as THREE.BufferAttribute).setXYZ(i, x, y, z);
      (p.geometry.attributes.color as THREE.BufferAttribute).setXYZ(i, c[0] * a, c[1] * a, c[2] * a);
    };
    MARKS.forEach((m, i) => {
      const t = (time + i * 0.37) % 3;
      const [on, c] = { red: [t < 0.8, [1, 0.1, 0.06]], green: [t < 0.8, [0.1, 1, 0.3]], danger: [t % 1 < 0.35, [1, 0.8, 0.2]], berth: [true, [1, 0.5, 0.15]] }[m.kind] as [boolean, [number, number, number]];
      put(this.marks, i, m.x, HOVER[m.kind], m.z, on ? need : 0, c);
    });
    // Two white masthead lights, and a red or green one on each side that shows only from there: how to tell her heading by night.
    for (let i = 0; i < FLEET; i++) {
      const s = ships[i], fx = s ? Math.sin(s.heading) : 0, fz = s ? -Math.cos(s.heading) : 0;
      const from = s ? wrap(Math.atan2(eye.x - s.x, s.z - eye.z) - s.heading) / DEG : 0, small = s?.long < 20;
      const lamp = (n: number, along: number, side: number, y: number, on: boolean, c: readonly [number, number, number]) =>
        put(this.lamps, i * LAMPS + n, s ? s.x + fx * along * s.long - fz * side * s.wide : 0, small ? y * 0.6 : y, s ? s.z + fz * along * s.long + fx * side * s.wide : 0, s && on ? need : 0, c);
      lamp(0, 0.3, 0, 9, Math.abs(from) < 112, [1, 1, 0.9]);
      // A patrol giving chase flashes blue there instead.
      lamp(1, -0.3, 0, 13, s?.chasing ? time % 0.6 < 0.3 : small || Math.abs(from) < 112, s?.chasing ? [0.2, 0.4, 1] : [1, 1, 0.9]);
      lamp(2, 0.1, -0.5, 6, from <= 1 && from > -112, [1, 0.1, 0.06]);
      lamp(3, 0.1, 0.5, 6, from >= -1 && from < 112, [0.1, 1, 0.3]);
    }
    // Each lighthouse flashes its own number of times, then rests, so you can tell which is which.
    this.towers.forEach((p, i) => {
      const t = time % (6 + i * 1.2);
      put(this.tall, i, p.x, p.y, p.z, t < (i + 1) * 1.2 && t % 1.2 < 0.45 ? need : 0, [1, 0.95, 0.8]);
    });
    const sos = finds.find((f) => f.kind === 'distress'), rise = (time % 9) / 9;
    this.flare.visible = !!sos && rise < 0.77;
    put(this.flare, 0, sos?.x ?? 0, 5 + 90 * Math.sin(Math.PI * Math.min(1, rise * 1.3)), sos?.z ?? 0, 1, [1, 0.08, 0.04]);
    for (const p of [this.marks, this.tall, this.lamps, this.flare]) for (const a of Object.values(p.geometry.attributes)) (a as THREE.BufferAttribute).needsUpdate = true;
  }
}
