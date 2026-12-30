// What the trip puts in front of you: squalls, salvage, yachts in trouble, and lights in the dark.
import * as THREE from 'three';
import type { Find } from './events.ts';
import { Figure } from './model.ts';
import { ship } from './ships.ts';
import { SquallView } from './squall.ts';
import type { Vessel } from './traffic.ts';
import { type Boat, DEG, type Env, newWater, wrap } from './sim.ts';
import { lightOf, MARKS } from './world.ts';

const mat = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
const GLOW = { white: [1, 0.95, 0.8], red: [1, 0.12, 0.06], green: [0.12, 1, 0.35] } as const;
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

const FLEET = 260, LAMPS = 4; // ships at once with a harbour full of them, and lights on each

export class Sights {
  group = new THREE.Group();
  squall = new SquallView();
  private shown = new Map<Find | Vessel, THREE.Object3D>();
  private lamps: THREE.Points;
  private w = newWater();
  private up = new THREE.Vector3(0, 1, 0);
  private n = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private lamp = new THREE.PointLight(0xffd6a0, 0, 30, 1.5); // the boat's own, so you can see the deck
  private marks: THREE.Points;
  private tall: THREE.Points;
  private flare: THREE.Points;
  private strobe: THREE.Points;
  private swimmers = [0xb5442a, 0x2f6480, 0x66723c].map((coat) => {
    const figure = new Figure(coat), group = new THREE.Group(), ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.11, 8, 24).rotateX(Math.PI / 2), mat(0xe8541c));
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3), mat(0xe9e2d0)), flag = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.03), mat(0xe8541c));
    pole.position.set(1.1, 1.2, 0);
    flag.position.set(1.45, 2.4, 0);
    figure.group.position.y = -0.5;
    group.add(figure.group, ring, pole, flag);
    return { figure, group };
  });
  private towers: THREE.Vector3[];

  constructor(towers: THREE.Vector3[]) {
    this.towers = towers;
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
    this.strobe = points(3, 22);
    (this.flare.material as THREE.PointsMaterial).blending = THREE.NormalBlending; // stays red against a bright sky
    this.group.add(this.squall.group, this.lamp, this.marks, this.tall, this.lamps, this.flare, this.strobe, ...this.swimmers.map((s) => s.group));
  }

  update(env: Env, b: Boat, finds: readonly Find[], ships: readonly Vessel[], haze: number, time: number, eye: THREE.Vector3, night: THREE.Color) {
    this.squall.update(env, time, haze, eye, night);

    for (const [f, g] of this.shown) if (!(finds as readonly unknown[]).includes(f) && !(ships as readonly unknown[]).includes(f)) {
      this.group.remove(g);
      if (!('long' in f)) g.traverse((o) => { // ships share theirs
        if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } });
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
      const w = env.water(s.x, s.z, this.w), bob = Math.min(1, 9 / s.long); // the big ones hardly move
      g.position.set(s.x, w.y * bob, s.z);
      g.quaternion.setFromUnitVectors(this.up, this.n.set(-w.gx * bob, 1, -w.gz * bob).normalize()).multiply(this.turn.setFromAxisAngle(this.up, Math.PI / 2 - s.heading));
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
      if (s && !s.kn && !s.chasing) { // moored: one white light, seen from all round
        for (let n = 0; n < LAMPS; n++) lamp(n, 0, 0, 9, n === 0, [1, 1, 0.9]);
        continue;
      }
      lamp(0, 0.3, 0, 9, Math.abs(from) < 112, [1, 1, 0.9]);
      // A patrol giving chase flashes blue there instead.
      lamp(1, -0.3, 0, 13, s?.chasing ? time % 0.6 < 0.3 : small || Math.abs(from) < 112, s?.chasing ? [0.2, 0.4, 1] : [1, 1, 0.9]);
      lamp(2, 0.1, -0.5, 6, from <= 1 && from > -112, [1, 0.1, 0.06]);
      lamp(3, 0.1, 0.5, 6, from >= -1 && from < 112, [0.1, 1, 0.3]);
    }
    // Each lighthouse flashes its own number of times in its own colour, then rests, so you can tell which is which.
    this.towers.forEach((p, i) => {
      const { flashes, colour } = lightOf(i), t = time % (4.8 + flashes * 1.2);
      put(this.tall, i, p.x, p.y, p.z, t < flashes * 1.2 && t % 1.2 < 0.45 ? need : 0, GLOW[colour]);
    });
    const wet = b.swimmers;
    this.swimmers.forEach(({ figure, group }, i) => {
      const s = wet[i]?.swim;
      group.visible = !!s;
      put(this.strobe, i, s?.x ?? 0, 3, s?.z ?? 0, s && time % 1 < 0.15 ? Math.max(0.35, need) : 0, [1, 1, 0.9]);
      if (!s) return;
      group.position.set(s.x, env.water(s.x, s.z, this.w).y, s.z);
      figure.wave(time + i);
    });
    const sos = finds.find((f) => f.kind === 'distress'), rise = (time % 9) / 9;
    this.flare.visible = !!sos && rise < 0.77;
    put(this.flare, 0, sos?.x ?? 0, 5 + 90 * Math.sin(Math.PI * Math.min(1, rise * 1.3)), sos?.z ?? 0, 1, [1, 0.08, 0.04]);
    for (const p of [this.marks, this.tall, this.lamps, this.flare, this.strobe]) for (const a of Object.values(p.geometry.attributes)) (a as THREE.BufferAttribute).needsUpdate = true;
  }
}
