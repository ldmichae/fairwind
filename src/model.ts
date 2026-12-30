// The boat you see. The hull is lofted from the same lines the physics floats on.
import * as THREE from 'three';
import { COCKPIT, type Hand, type Job } from './crew.ts';
import { type Boat, CABIN, type Design, LOA, bottom, sheer, wrap } from './sim.ts';

const MAST_X = 1, BOOM_Y = 1.95;
const mat = (color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide, ...extra });

function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z = 0) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y, z);
  return b;
}

function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, m: THREE.Material) {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), 8), m);
  c.position.copy(a).lerp(b, 0.5);
  c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return c;
}

type Point = [number, number, number];
/** Skin between consecutive sections of equal point count. */
function loft(sides: Point[][][], color: THREE.ColorRepresentation) {
  return sides.map((sections) => {
    const n = sections[0].length, idx: number[] = [];
    for (let i = 0; i < sections.length - 1; i++)
      for (let j = 0; j < n - 1; j++) {
        const a = i * n + j;
        idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(sections.flat(2), 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat(color, { roughness: 0.35 }));
  });
}

/** Something painted once on a canvas and shared by every boat built after. */
function painted(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
  let t: THREE.CanvasTexture | undefined;
  return () => {
    if (t) return t;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    paint(c.getContext('2d')!);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
}
/** Teak planks with dark caulking: a metre across, four metres long. */
const teak = painted(256, 512, (g) => {
  for (let i = 0; i < 8; i++) {
    g.fillStyle = `hsl(${30 + (i * 7) % 5} ${34 + (i * 5) % 9}% ${50 + (i * 11) % 9}%)`;
    g.fillRect(i * 32, 0, 32, 512);
    for (let n = 0; n < 26; n++) {
      g.fillStyle = `rgb(70 42 18 / ${0.04 + 0.1 * Math.random()})`;
      g.fillRect(i * 32 + Math.random() * 30, Math.random() * 512, 1, 60 + Math.random() * 200);
    }
    g.fillStyle = '#2a211a';
    g.fillRect(i * 32, 0, 2, 512);
    g.fillRect(i * 32, (i * 197) % 512, 32, 2);
  }
});
/** Sailcloth: seams across it, a hemmed edge, and two rows of reef points. The foot is at the top. */
const cloth = painted(512, 1024, (g) => {
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 512, 1024);
  for (let n = 0; n < 900; n++) {
    g.fillStyle = `rgb(90 80 60 / ${0.03 * Math.random()})`;
    g.fillRect(Math.random() * 512, Math.random() * 1024, 40 + Math.random() * 160, 3);
  }
  for (let y = 70; y < 1024; y += 78) { g.fillStyle = 'rgb(70 62 48 / .38)'; g.fillRect(0, y, 512, 2); g.fillRect(0, y + 7, 512, 1); }
  g.strokeStyle = 'rgb(70 62 48 / .45)';
  g.lineWidth = 9;
  g.strokeRect(3, 3, 506, 1018);
  for (const y of [170, 320]) for (let x = 40; x < 512; x += 54) { g.fillStyle = '#5b513f'; g.fillRect(x, y, 4, 26); }
});

const U = 14, V = 22;
class SailMesh {
  private geo = new THREE.PlaneGeometry(1, 1, U, V);
  mesh: THREE.Mesh;
  constructor(canvas: string) {
    this.mesh = new THREE.Mesh(this.geo, mat(canvas, { map: cloth(), roughness: 0.85, emissive: canvas, emissiveIntensity: 0.05 }));
  }

  /** tack to head is the leading edge; the foot trails aft at `angle`. */
  shape(tack: THREE.Vector3, head: THREE.Vector3, foot: number, roach: number, angle: number, belly: number, flutter: number, t: number) {
    const p = this.geo.attributes.position as THREE.BufferAttribute;
    for (let j = 0; j <= V; j++)
      for (let i = 0; i <= U; i++) {
        const u = i / U, v = j / V;
        const a = angle * (1 + 0.15 * v);
        const c = foot * (1 - v + roach * Math.sin(Math.PI * v)) * u;
        const out = foot * (1 - v * 0.7) * belly * 4 * u * (1 - u) + flutter * u * Math.sin(t * 17 - u * 7 + v * 5) * 0.25;
        p.setXYZ(j * (U + 1) + i,
          tack.x + (head.x - tack.x) * v - Math.cos(a) * c + Math.sin(a) * out,
          tack.y + (head.y - tack.y) * v,
          Math.sin(a) * c + Math.cos(a) * out);
      }
    p.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}

/** How each job is done: height of the hips above the hull's waterline, which way to face (radians round from the bow to port), and whether sitting. */
const POSES: Record<Job, { y: number; face: number; sits: boolean }> = {
  helm: { y: 1.27, face: Math.PI / 2, sits: true }, rest: { y: 1.27, face: -Math.PI / 2, sits: true }, pump: { y: 1.98, face: 0, sits: false },
  main: { y: 2.42, face: 0, sits: false }, jib: { y: 2.1, face: 0, sits: false }, aft: { y: 1.28, face: Math.PI, sits: true }, fore: { y: 1.32, face: Math.PI, sits: true },
};
/** Height of what you walk on. */
const floor = (x: number, z: number) => (x < COCKPIT && x > -4.3 && Math.abs(z) < 0.88 ? (Math.abs(z) < 0.5 ? 1.1 : 1.18) : x > CABIN.x0 && x < CABIN.x1 - 0.2 && Math.abs(z) < 0.8 ? CABIN.top + 0.05 : sheer(x));

/** Someone in oilskins with joints that bend. Limbs hang straight down at 0, and swing forward for +. */
export class Figure {
  group = new THREE.Group();
  private torso = new THREE.Group();
  private arms: { top: THREE.Group; low: THREE.Group }[] = [];
  private legs: { top: THREE.Group; low: THREE.Group }[] = [];
  private placed = false;

  constructor(coat: number) {
    const oilskin = mat(coat), skin = mat(0xb98263), boots = mat(0x27323a);
    const limb = (parent: THREE.Group, long: number, r: number, m: THREE.Material, x: number, y: number, z: number) => {
      const joint = new THREE.Group(), o = new THREE.Mesh(new THREE.CapsuleGeometry(r, long, 4, 10), m);
      joint.position.set(x, y, z);
      o.position.y = -long / 2;
      joint.add(o);
      parent.add(joint);
      return joint;
    };
    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.36, 4, 12).scale(0.85, 1, 1.1), oilskin);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12).scale(1, 1.15, 0.95), skin), hat = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), boots);
    chest.position.y = 0.27;
    head.position.y = 0.73;
    hat.position.y = 0.76;
    this.torso.add(chest, head, hat);
    this.group.add(this.torso);
    for (const s of [1, -1]) {
      const arm = limb(this.torso, 0.26, 0.055, oilskin, 0, 0.48, s * 0.2), leg = limb(this.group, 0.4, 0.075, oilskin, 0, 0, s * 0.1);
      const fore = limb(arm, 0.24, 0.045, oilskin, 0, -0.28, 0), hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), skin);
      hand.position.y = -0.3;
      fore.add(hand);
      this.arms.push({ top: arm, low: fore });
      this.legs.push({ top: leg, low: limb(leg, 0.36, 0.065, boots, 0, -0.42, 0) });
    }
  }

  private stride = 0;

  /** Go where the hand is, walking or working. `stroke` is where the oars have got to, or null when they rest. */
  update({ job, x, z, there, path }: Hand, nth: number, long: number, t: number, dt: number, stroke: number | null) {
    const { y, face, sits } = POSES[job], ease = this.placed ? Math.min(1, dt * 7) : 1, at = this.group.position;
    const dx = x * long - at.x, dz = z - at.z, gone = this.placed ? Math.hypot(dx, dz) : 0;
    this.placed = true;
    this.stride += gone * 4.4; // radians: about a metre and a half to two steps
    at.set(x * long, at.y + ((there ? y : floor(x, z) + 0.86) - at.y) * ease, z);
    const bend = (g: THREE.Group, a: number) => { g.rotation.z += (a - g.rotation.z) * ease; };
    const facing = there || !path.length ? face : Math.atan2(z - path[0].z, (path[0].x - x) * long);
    this.group.rotation.y += wrap(facing - this.group.rotation.y) * ease;
    const step = Math.sin(this.stride), work = there ? job : 'walk', beat = Math.sin(t * 4 + nth * 1.5);
    const rows = work === 'aft' || work === 'fore', hauls = work === 'main' || work === 'jib', pull = stroke === null ? 0 : Math.cos(stroke);
    bend(this.torso, rows ? -0.1 - 0.38 * pull : work === 'pump' ? -0.75 - 0.22 * beat : hauls ? -0.12 - 0.12 * beat : work === 'walk' ? -0.22 : -0.08);
    this.legs.forEach(({ top, low }, i) => {
      const swing = i ? -step : step;
      if (work === 'walk') { // straight to it: easing would lag behind the feet
        top.rotation.z = 0.1 + 0.5 * swing;
        low.rotation.z = -0.15 - 0.55 * Math.max(0, i ? -Math.cos(this.stride) : Math.cos(this.stride));
        return;
      }
      bend(top, work === 'fore' ? 1.35 : sits ? 1.45 : 0.12 - 0.24 * i);
      bend(low, work === 'fore' ? -0.35 : sits ? -1.4 : -0.1);
    });
    this.arms.forEach(({ top, low }, i) => {
      const swap = i ? -beat : beat;
      bend(top, rows ? 1.05 + 0.35 * pull : work === 'pump' ? 1.35 : hauls ? 2.3 + 0.55 * swap : work === 'helm' ? (i ? 0.55 : 1.1) : work === 'walk' ? 0.25 - 0.4 * (i ? -step : step) : 0.45);
      bend(low, rows ? 0.75 - 0.6 * pull : work === 'helm' ? 0.25 : work === 'rest' ? 0.9 : 0.35);
      top.rotation.x = (rows ? -0.35 : 0) * (i ? -1 : 1);
    });
  }

  /** Swimming, or trying to: upright in the water with an arm in the air. */
  wave(t: number) {
    this.torso.rotation.z = 0.15 * Math.sin(t * 1.3);
    this.arms.forEach(({ top, low }, i) => { top.rotation.z = i ? 1.3 + 0.3 * Math.sin(t * 3) : 2.8; top.rotation.x = i ? 0 : 0.5 * Math.sin(t * 4.5); low.rotation.z = 0.2; });
  }
}
export const COATS = [0xe0a526, 0xb5442a, 0x2f6480, 0x66723c]; // you are in yellow

export class BoatModel {
  group = new THREE.Group();
  private main: SailMesh;
  private jib: SailMesh;
  private size: number; // of the rig
  private long: number;
  private rig = new THREE.Group();
  private boom = new THREE.Group();
  private rudder = new THREE.Group();
  private vane = new THREE.Group();
  private oars = (['aft', 'fore'] as const).flatMap((job) => [1, -1].map((side) => ({ job, side, group: new THREE.Group() })));
  private crew = COATS.map((coat) => new Figure(coat));
  private then = 0;

  constructor({ spec, cg, rig, long, halfWidth }: Design) {
    this.long = long;
    this.size = rig;
    this.main = new SailMesh(spec.canvas);
    this.jib = new SailMesh(spec.canvas);
    const MAST_TOP = BOOM_Y + 11.25 * rig, STAY = 1.5 + 10.9 * rig;
    const g = new THREE.Group();
    g.position.copy(cg).negate(); // group origin is the CG, like the physics
    this.group.add(g);
    const hull = new THREE.Group(); // drawn 10 m long, then stretched
    hull.scale.x = long;
    g.add(hull);

    const xs = Array.from({ length: 41 }, (_, i) => -LOA / 2 + (LOA * i) / 40);
    const band = (lo: number, hi: number, color: THREE.ColorRepresentation) => loft([-1, 1].map((side) => xs.map((x) => {
      const pts: Point[] = [];
      for (let j = 0; j <= 12; j++) {
        const from = Math.max(lo, bottom(x)), y = from + (Math.max(from, Math.min(hi, sheer(x))) - from) * (j / 12) ** 1.6;
        pts.push([x, y, side * halfWidth(x, y)]);
      }
      return pts;
    })), color);
    const topsides = spec.paint;
    hull.add(...band(-9, 0.04, 0x8c3526), ...band(0.04, 0.16, 0xe9e2d0), ...band(0.16, 9, topsides));
    this.fit(hull, halfWidth);
    const deck = loft([xs.map((x): Point[] => [[x, sheer(x), -halfWidth(x, sheer(x))], [x, sheer(x) + 0.05, 0], [x, sheer(x), halfWidth(x, sheer(x))]])], 0xffffff);
    const planks = deck[0].geometry.attributes.position, uv = new Float32Array(planks.count * 2);
    for (let i = 0; i < planks.count; i++) uv.set([planks.getZ(i), (planks.getX(i) * long) / 4], i * 2);
    deck[0].geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    Object.assign(deck[0].material, { map: teak(), roughness: 0.75 });
    const stern = new THREE.Shape();
    for (let j = 0; j <= 12; j++) stern.lineTo(halfWidth(-5, bottom(-5) + ((sheer(-5) - bottom(-5)) * j) / 12), bottom(-5) + ((sheer(-5) - bottom(-5)) * j) / 12);
    for (let j = 12; j >= 0; j--) stern.lineTo(-halfWidth(-5, bottom(-5) + ((sheer(-5) - bottom(-5)) * j) / 12), bottom(-5) + ((sheer(-5) - bottom(-5)) * j) / 12);
    const transom = new THREE.Mesh(new THREE.ShapeGeometry(stern), mat(topsides, { roughness: 0.35 }));
    transom.rotation.y = -Math.PI / 2;
    transom.position.x = -5;

    const alloy = mat(0xa8713a, { roughness: 0.32 }), wire = mat(0x59656a, { roughness: 0.35, metalness: 0.7 }); // varnished spars, steel rigging
    hull.add(...deck, transom,
      box(1.1, spec.draft - 0.4, 0.1 + 0.03 * (spec.ballast / 1000), mat(0x8c3526), 0, -(spec.draft + 0.4) / 2));

    const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
    const r = this.rig; // everything that goes over the side with the mast
    r.position.set(0, 1.1, 0);
    const aloft = new THREE.Group();
    aloft.position.y = -1.1;
    r.add(aloft);
    aloft.add(rod(v(MAST_X * long, 1), v(MAST_X * long, MAST_TOP), 0.075, alloy),
      rod(v(4.85 * long, sheer(4.85)), v(MAST_X * long, STAY), 0.012, wire), rod(v(-4.9 * long, 1.05), v(MAST_X * long, MAST_TOP), 0.012, wire));
    for (const s of [1, -1])
      aloft.add(rod(v(0.7 * long, 1.05, s * 0.93 * halfWidth(0.7, 1.05)), v(MAST_X * long, STAY), 0.012, wire), rod(v(MAST_X * long, 7 * rig, 0), v(MAST_X * long, 7 * rig, s * 0.7), 0.025, alloy));

    this.boom.position.set(MAST_X * long, BOOM_Y, 0);
    this.boom.add(rod(v(0, -0.08), v(-4.5 * rig, -0.08), 0.06, alloy));
    this.rudder.position.set(-4.3 * long, 0, 0);
    this.rudder.add(box(0.5, 1.3, 0.07, mat(0x8c3526), -0.15, -0.75), rod(v(0, 1.35), v(1.3, 1.45), 0.03, mat(0x7a5230)), rod(v(0, -0.2), v(0, 1.4), 0.035, alloy));
    this.vane.position.set(MAST_X * long, MAST_TOP + 0.15, 0);
    this.vane.add(rod(v(0.35, 0), v(-0.45, 0), 0.025, mat(0xc8503c)), box(0.22, 0.2, 0.02, mat(0xc8503c), -0.4, 0));
    aloft.add(this.boom, this.vane, this.main.mesh, this.jib.mesh);
    g.add(...this.crew.map((c) => c.group));
    for (const { job, side, group } of this.oars) {
      const x = job === 'aft' ? -2.4 : 3.05;
      group.position.set(x * long, sheer(x) + 0.08, side * halfWidth(x, sheer(x)));
      group.rotation.order = 'YXZ';
      group.add(rod(v(0, 0, (0.33 - halfWidth(x, sheer(x))) * side), v(0, 0, 3.4 * side), 0.04, mat(0xb08d5e)), box(0.24, 0.04, 0.9, mat(0xe9e2d0), 0, 0, 3.6 * side));
      g.add(group);
    }
    g.add(r, this.rudder);
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true; });
    for (const m of [this.main.mesh, this.jib.mesh]) m.frustumCulled = false; // their shapes change every frame
  }

  /** Everything on deck, on a hull drawn 10 m long. */
  private fit(hull: THREE.Group, halfWidth: Design['halfWidth']) {
    const white = mat(0xece6d8, { roughness: 0.35 }), glass = mat(0x0d171c, { roughness: 0.08 }), wood = mat(0x8a5a2e, { roughness: 0.35 }), dark = mat(0x2a2320, { roughness: 0.9 });
    const steel = mat(0xc4cacc, { roughness: 0.25, metalness: 0.9 }), rope = mat(0xd8ccb0, { roughness: 1 }), v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
    const edge = (x: number, y: number, inset = 0) => Math.max(0, halfWidth(x, y) - inset);
    const tube = (points: THREE.Vector3[], r: number, m: THREE.Material) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), points.length * 3, r, 6), m);
    const along = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);

    // Coachroof: sides leaning in, a cambered top, and a front that slopes down to the deck
    const roof = (x: number, h: number): Point[] => [[-1, 0], [-0.94, 0.8], [-0.84, 0.97], [-0.45, 1.08], [0, 1.12], [0.45, 1.08], [0.84, 0.97], [0.94, 0.8], [1, 0]].map(([z, y]) => [x, 1.02 + (CABIN.top - 1.02) * y * h, z * CABIN.half * Math.min(1, 0.72 * halfWidth(x, sheer(x)))]);
    hull.add(...loft([[...along(CABIN.x0, CABIN.x1 - 0.7, 8).map((x) => roof(x, 1)), roof(CABIN.x1 - 0.35, 0.8), roof(CABIN.x1, 0.12)]], 0xece6d8));
    const back = new THREE.Shape(roof(CABIN.x0, 1).map(([, y, z]) => new THREE.Vector2(z, y)));
    const bulkhead = new THREE.Mesh(new THREE.ShapeGeometry(back).rotateY(-Math.PI / 2), white);
    bulkhead.position.x = CABIN.x0;
    hull.add(bulkhead, box(0.04, 0.42, 0.56, wood, CABIN.x0 - 0.02, 1.26), box(0.9, 0.05, 0.66, wood, CABIN.x0 + 0.42, CABIN.top + 0.08), box(0.62, 0.07, 0.62, wood, 1.2, CABIN.top + 0.06), box(0.5, 0.075, 0.5, glass, 1.2, CABIN.top + 0.07));
    for (const s of [1, -1]) {
      for (const x of [-1, -0.35, 0.3, 0.95]) { // portholes
        const z = s * 0.965 * CABIN.half * Math.min(1, 0.72 * halfWidth(x, sheer(x)));
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.022, 8, 20), mat(0xb08a3e, { roughness: 0.3, metalness: 0.8 }));
        const pane = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 20).rotateX(Math.PI / 2), glass);
        ring.position.set(x, 1.25, z);
        pane.position.copy(ring.position);
        hull.add(ring, pane);
      }
      // Toe rail, rubbing strake, handrail, stanchions and their wires
      const run = along(-4.95, 4.85, 20), posts = along(-4.6, 4, 7);
      hull.add(tube(run.map((x) => v(x, sheer(x) + 0.05, s * edge(x, sheer(x), 0.03))), 0.035, wood), tube(run.map((x) => v(x, sheer(x) - 0.16, s * edge(x, sheer(x) - 0.16, -0.01))), 0.028, white));
      hull.add(tube(along(-1, 0.9, 4).map((x) => v(x, CABIN.top + 0.1, s * 0.62)), 0.022, wood));
      for (const x of posts) hull.add(rod(v(x, sheer(x), s * edge(x, sheer(x), 0.08)), v(x, sheer(x) + 0.62, s * edge(x, sheer(x), 0.08)), 0.014, steel));
      for (const h of [0.33, 0.6]) hull.add(tube(posts.map((x) => v(x, sheer(x) + h, s * edge(x, sheer(x), 0.08))), 0.007, steel));
      // Cockpit seats and coamings, and a winch each side
      hull.add(box(2.5, 0.24, 0.07, wood, -3.05, 1.2, s * 0.92), box(2.4, 0.09, 0.36, wood, -3.05, 1.13, s * 0.68));
      const winch = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, 0.18, 14), steel);
      winch.position.set(-2.1, 1.4, s * 0.92);
      hull.add(winch);
    }
    hull.add(box(2.4, 0.03, 1.02, dark, -3.05, 1.09)); // the well between the seats
    // Rails round the bow and stern
    const bow = edge(4, sheer(4), 0.08), aft = edge(-4.6, sheer(-4.6), 0.08), up = sheer(4) + 0.62;
    hull.add(tube([v(4, up, -bow), v(4.6, up + 0.05, -bow * 0.55), v(5, up + 0.08), v(4.6, up + 0.05, bow * 0.55), v(4, up, bow)], 0.018, steel), rod(v(4.95, up + 0.06), v(4.85, sheer(4.85)), 0.016, steel));
    hull.add(tube([v(-4.6, 1.67, -aft), v(-4.95, 1.69, -aft * 0.85), v(-4.98, 1.69), v(-4.95, 1.69, aft * 0.85), v(-4.6, 1.67, aft)], 0.018, steel));
    const buoy = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.065, 8, 24).rotateY(Math.PI / 2), mat(0xd4561f)); // lifebuoy
    buoy.position.set(-5, 1.5, 0.55);
    hull.add(buoy);
    for (const [x, z] of [[3.1, 0.25], [-1.9, -0.55]]) for (let i = 0; i < 3; i++) { // coiled rope
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.2 - i * 0.035, 0.022, 6, 20).rotateX(Math.PI / 2), rope);
      coil.position.set(x, sheer(x) + 0.06 + i * 0.035, z);
      hull.add(coil);
    }
    hull.add(box(0.75, 0.06, 0.1, steel, 4.2, sheer(4.2) + 0.1), box(0.08, 0.06, 0.5, steel, 3.85, sheer(3.85) + 0.1)); // anchor
    hull.add(box(0.26, 0.05, 1, wood, -1.95, 1.17)); // the thwart to row from
  }

  dispose() {
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
  }

  /** `yours`: seen through your own eyes, so without you in it. */
  update(b: Boat, t: number, yours = false) {
    this.group.position.copy(b.pos);
    this.group.quaternion.copy(b.q);
    // Local +y rotation swings an aft-pointing part towards starboard.
    const fallen = b.parts.rig.health === 0;
    const lee = Math.sign(b.main.angle) || 1;
    this.rig.rotation.x += ((fallen ? lee * 1.65 : 0) - this.rig.rotation.x) * (fallen ? 0.04 : 1);
    this.boom.rotation.y = b.main.angle;
    this.rudder.rotation.y = b.rudder;
    const jobs = b.crew.map((h) => (h.there && !h.swim ? h.job : null)), dt = Math.min(0.1, Math.max(0, t - this.then));
    this.then = t;
    for (const { job, side, group } of this.oars) {
      // Blades dip on the way aft and lift on the way forward, or the reverse when backing water.
      const a = jobs.includes(job) ? t * 2.6 * Math.sign(b.oars.ahead - side * b.oars.turn) : 0;
      group.visible = b.bare && !b.sunk && (job === 'aft' || jobs.includes(job));
      group.rotation.set(side * (0.27 + 0.13 * Math.sin(a)), side * 0.5 * Math.cos(a), 0);
    }
    const pull = Math.sign(b.oars.ahead) || Math.sign(b.oars.turn); // shortcut: a rower sways as one even when the two oars go opposite ways
    this.crew.forEach((c, i) => {
      const h = b.crew[i];
      c.group.visible = !!h && !h.swim && !b.sunk && !(yours && i === 0);
      if (c.group.visible) c.update(h, b.crew.slice(0, i).filter((o) => o.job === h.job).length, this.long, t, dt, pull ? t * 2.6 * pull : null);
    });
    this.vane.rotation.y = Math.PI - b.aw.angle + Math.PI;
    const tack = new THREE.Vector3(), head = new THREE.Vector3();
    for (const [sail, m, part] of [[b.main, this.main, b.parts.main], [b.jib, this.jib, b.parts.jib]] as const) {
      const cut = Math.sqrt(sail.up) * this.size;
      m.mesh.visible = cut > 0 && !fallen;
      const torn = part.health === 0;
      if (!cut) continue;
      const wind = Math.min(1, b.aw.speed / 6);
      const luff = torn ? 2 : THREE.MathUtils.clamp(1 - sail.aoa / 0.14, 0, 1);
      const foot = (torn ? 0.3 : 1) * cut; // a blown sail leaves tatters on the luff
      const belly = 0.12 * wind * Math.max(0, 1 - luff) * Math.sign(sail.angle || 1);
      if (sail === b.main) m.shape(tack.set(MAST_X * this.long, BOOM_Y, 0), head.set(MAST_X * this.long, BOOM_Y + 11 * cut, 0), 4.3 * foot, 0.1, sail.angle, belly, luff * wind, t);
      else m.shape(tack.set(4.8 * this.long, 1.5, 0), head.set((4.8 - (3.65 * cut) / this.size) * this.long, 1.5 + 10.6 * cut, 0), 4.7 * foot, -0.04, sail.angle, belly, luff * wind, t);
    }
  }
}
