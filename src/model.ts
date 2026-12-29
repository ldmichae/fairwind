// The boat you see. The hull is lofted from the same lines the physics floats on.
import * as THREE from 'three';
import { type Boat, CABIN, type Design, LOA, bottom, sheer } from './sim.ts';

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

const U = 8, V = 14;
class SailMesh {
  private geo = new THREE.PlaneGeometry(1, 1, U, V);
  mesh: THREE.Mesh;
  constructor(canvas: string) {
    this.mesh = new THREE.Mesh(this.geo, mat(canvas, { roughness: 0.9, emissive: canvas, emissiveIntensity: 0.05 }));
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
    const deck = loft([xs.map((x): Point[] => [[x, sheer(x), -halfWidth(x, sheer(x))], [x, sheer(x) + 0.05, 0], [x, sheer(x), halfWidth(x, sheer(x))]])], 0xb08d5e);
    const stern = new THREE.Shape();
    for (let j = 0; j <= 12; j++) stern.lineTo(halfWidth(-5, bottom(-5) + ((sheer(-5) - bottom(-5)) * j) / 12), bottom(-5) + ((sheer(-5) - bottom(-5)) * j) / 12);
    for (let j = 12; j >= 0; j--) stern.lineTo(-halfWidth(-5, bottom(-5) + ((sheer(-5) - bottom(-5)) * j) / 12), bottom(-5) + ((sheer(-5) - bottom(-5)) * j) / 12);
    const transom = new THREE.Mesh(new THREE.ShapeGeometry(stern), mat(topsides, { roughness: 0.35 }));
    transom.rotation.y = -Math.PI / 2;
    transom.position.x = -5;

    const white = mat(0xe9e2d0), dark = mat(0x16242a, { roughness: 0.2 }), alloy = mat(0xc9ced0, { roughness: 0.4 }), wire = mat(0x39464b);
    const len = CABIN.x1 - CABIN.x0, mid = (CABIN.x0 + CABIN.x1) / 2;
    hull.add(...deck, transom,
      box(len, CABIN.top - 1, CABIN.half * 2, white, mid, (CABIN.top + 1) / 2),
      box(len * 0.7, 0.16, CABIN.half * 2 + 0.02, dark, mid, 1.32),
      box(2.4, 0.03, 1.5, dark, -3.1, 1.12), // cockpit well
      box(2.4, 0.22, 0.12, white, -3.1, 1.2, 0.8), box(2.4, 0.22, 0.12, white, -3.1, 1.2, -0.8),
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
    g.add(r, this.rudder);
  }

  dispose() {
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
  }

  update(b: Boat, t: number) {
    this.group.position.copy(b.pos);
    this.group.quaternion.copy(b.q);
    // Local +y rotation swings an aft-pointing part towards starboard.
    const fallen = b.parts.rig.health === 0;
    const lee = Math.sign(b.main.angle) || 1;
    this.rig.rotation.x += ((fallen ? lee * 1.65 : 0) - this.rig.rotation.x) * (fallen ? 0.04 : 1);
    this.boom.rotation.y = b.main.angle;
    this.rudder.rotation.y = b.rudder;
    this.vane.rotation.y = Math.PI - b.aw.angle + Math.PI;
    const tack = new THREE.Vector3(), head = new THREE.Vector3();
    for (const [sail, m, part] of [[b.main, this.main, b.parts.main], [b.jib, this.jib, b.parts.jib]] as const) {
      const cut = Math.sqrt(sail.reefs[sail.reef]) * this.size;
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
