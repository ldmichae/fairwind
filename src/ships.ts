// What other vessels look like. Each kind and paint is modelled once, as a single mesh, and shared by every ship like it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Vessel } from './traffic.ts';

const SIZE = { ferry: [44, 11], coaster: [36, 9], barge: [24, 7], trawler: [18, 6], patrol: [16, 5], yacht: [10, 3.2] } as const;
const PAINT: Record<Vessel['kind'], number[]> = {
  ferry: [0x23405c, 0x23405c, 0x23405c, 0x23405c], coaster: [0x6e2a22, 0x25303a, 0x2d4a3e, 0x55504a], barge: [0x3a3f42, 0x5a3b2a, 0x2c3f50, 0x4b4a3a],
  trawler: [0x2f6b57, 0x2b4f7a, 0x8a3527, 0xd9d3c2], patrol: [0x7d8a91, 0x7d8a91, 0x7d8a91, 0x7d8a91], yacht: [0xe9e6dc, 0x20344a, 0x6b2a26, 0x35513f],
};
const WHITE = 0xe6e1d3, GLASS = 0x121c22, STEEL = 0x4a5053, WOOD = 0x8d6a42, SPAR = 0xa9773f, ROPE = 0x2b2f31, ORANGE = 0xcf5a22;
const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
const made = new Map<string, THREE.BufferGeometry>();
const noise = (n: number) => Math.abs(Math.sin(n * 12.9898) * 43758.5) % 1;

class Yard {
  parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0) {
    const flat = g.index ? g.toNonIndexed() : g, n = flat.attributes.position.count, c = new THREE.Color(color), rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) rgb.set([c.r, c.g, c.b], i * 3);
    flat.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    flat.deleteAttribute('uv');
    this.parts.push(flat.translate(x, y, z));
  }
  /** Standing on y. */
  box(l: number, h: number, w: number, color: number, x: number, y: number, z = 0) { this.add(new THREE.BoxGeometry(l, h, w), color, x, y + h / 2, z); }
  rod(a: [number, number, number], b: [number, number, number], r: number, color: number) {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p), m = p.clone().lerp(q, 0.5);
    this.add(new THREE.CylinderGeometry(r * 0.8, r, d.length(), 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())), color, m.x, m.y, m.z);
  }
  /** A deckhouse with a row of windows on each side and across the front, and a roof that overhangs. */
  house(l: number, h: number, w: number, x: number, y: number, color = WHITE) {
    this.box(l, h, w, color, x, y);
    this.box(l + 0.4, 0.14, w + 0.4, color, x, y + h);
    const n = Math.max(2, Math.round(l / 1.5)), m = Math.max(2, Math.round(w / 1.3)), tall = Math.min(0.8, h * 0.35);
    for (let i = 0; i < n; i++) this.box((l / n) * 0.6, tall, w + 0.06, GLASS, x + ((i + 0.5) / n - 0.5) * l, y + h * 0.52);
    for (let i = 0; i < m; i++) this.box(0.1, tall, (w / m) * 0.7, GLASS, x + l / 2, y + h * 0.52, ((i + 0.5) / m - 0.5) * w);
  }
  rail(points: [number, number, number][]) {
    points.forEach((p, i) => {
      this.rod(p, [p[0], p[1] + 0.9, p[2]], 0.035, WHITE);
      const q = points[i + 1];
      if (q) for (const h of [0.45, 0.9]) this.rod([p[0], p[1] + h, p[2]], [q[0], q[1] + h, q[2]], 0.025, WHITE);
    });
  }

  /** A hull with flare, sheer, a painted bottom and some rust. Returns the deck height and half width along it. */
  hull(L: number, B: number, high: number, rise: number, stern: number, paint: number, deck: number) {
    const N = 28;
    const top = (t: number) => high + rise * Math.max(0, t) ** 2 + 0.25 * rise * Math.max(0, -t) ** 2; // t runs from -1 aft to 1 at the stem
    const half = (t: number, y: number) => {
      const f = Math.min(1, Math.max(0, (y + 1.6) / (top(t) + 1.6))); // fuller towards the deck, most of all forward
      const plan = t < 0 ? 1 - (1 - stern) * t ** 2 : 1 - t ** (2 + 1.2 * f);
      return (B / 2) * plan * f ** (0.18 + 0.5 * Math.max(0, t) ** 2);
    };
    const reach = (t: number, y: number) => (t * L) / 2 - (t > 0 ? 0.05 * L * t ** 4 * (1 - Math.min(1, Math.max(0, (y + 1) / (top(t) + 1)))) : 0); // raked stem
    const grid = (rows: number, at: (t: number, j: number) => [number, number, number], color: number, rust = 0) => {
      const pos: number[] = [], idx: number[] = [], rgb: number[] = [], c = new THREE.Color(), brown = new THREE.Color(0x5a3521);
      for (let i = 0; i <= N; i++) for (let j = 0; j <= rows; j++) {
        pos.push(...at((i / N) * 2 - 1, j / rows));
        const n = noise(i * 17 + j * 5 + color);
        c.set(color).multiplyScalar(0.92 + 0.12 * n).lerp(brown, rust * n ** 4 * (1 - j / rows / 1.5));
        rgb.push(c.r, c.g, c.b);
      }
      for (let i = 0; i < N; i++) for (let j = 0; j < rows; j++) { const a = i * (rows + 1) + j; idx.push(a, a + rows + 1, a + 1, a + 1, a + rows + 1, a + rows + 2); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      this.parts.push(g.toNonIndexed());
    };
    const band = (from: (t: number) => number, to: (t: number) => number, color: number, rust = 0) => {
      for (const side of [-1, 1]) grid(5, (t, j) => { const y = from(t) + (to(t) - from(t)) * j; return [reach(t, y), y, side * half(t, y)]; }, color, rust);
      grid(1, (t, j) => { const y = from(-1) + (to(-1) - from(-1)) * j; return [-L / 2, y, t * half(-1, y)]; }, color, rust); // transom
    };
    const line = 0.03 * L ** 0.6;
    band(() => -1.5, () => line, 0x6b2b20);
    band(() => line, () => line * 2, WHITE);
    band(() => line * 2, top, paint, 0.7);
    grid(1, (t, j) => [reach(t, top(t)), top(t) - 0.02 * L ** 0.7, (j * 2 - 1) * half(t, top(t)) * 0.98], deck);
    for (const side of [-1, 1]) for (let i = 0; i < 14; i++) { // capping rail
      const p = (n: number): [number, number, number] => { const t = -1 + n / 7; return [reach(t, top(t)), top(t), side * half(t, top(t))]; };
      this.rod(p(i), p(i + 1), 0.012 * L ** 0.6, WOOD);
    }
    return { top, half: (t: number) => half(t, top(t)) };
  }

  mesh() {
    const g = mergeGeometries(this.parts)!;
    for (const p of this.parts) p.dispose();
    return g;
  }
}

function build(kind: Vessel['kind'], n: number) {
  const y = new Yard(), [L, B] = SIZE[kind], paint = PAINT[kind][n];
  if (kind === 'coaster') {
    const { half } = y.hull(L, B, 2.6, 1.7, 0.72, paint, 0x59605a);
    y.house(7, 2.5, 6.8, -12.3, 2.4);
    y.house(5.4, 2.4, 6, -12, 5);
    y.house(3.4, 2.3, 7, -11.2, 7.5);
    y.add(new THREE.CylinderGeometry(0.75, 0.85, 3.2, 14), paint, -14.2, 8.8);
    y.add(new THREE.CylinderGeometry(0.78, 0.8, 0.6, 14), 0x15181a, -14.2, 10.2);
    for (const x of [-4.4, 5]) { // hatches under tarpaulin
      y.box(7.6, 0.9, 5.4, STEEL, x, 2.3);
      y.box(7.8, 0.3, 5.6, n % 2 ? 0x4d5c48 : 0x6d6550, x, 3.1);
      for (let i = -3; i <= 3; i++) y.box(0.08, 0.06, 5.7, ROPE, x + i * 1.1, 3.38);
    }
    y.rod([0.4, 2.4, 0], [0.4, 12, 0], 0.22, SPAR);
    for (const [x, z] of [[7.6, 1.2], [-7, -1.2]]) { y.rod([0.4, 3.6, 0], [x, 8, z], 0.12, SPAR); y.rod([0.4, 11.6, 0], [x, 8, z], 0.03, ROPE); }
    y.rod([15, 3.6, 0], [15, 7, 0], 0.1, SPAR);
    y.rod([15, 7, 0], [0.4, 11.8, 0], 0.03, ROPE);
    for (const s of [-1, 1]) {
      y.add(new THREE.SphereGeometry(1, 10, 6).scale(2, 0.5, 0.6), ORANGE, -13, 5.8, s * 3.5);
      y.rail([-1, -0.8, -0.6, -0.4].map((t) => [(t * L) / 2, 2.5, s * half(t) * 0.95]));
    }
    y.box(1.6, 0.8, 2, STEEL, 13.5, 3.1);
  } else if (kind === 'ferry') {
    y.hull(L, B, 3.4, 1.4, 0.85, paint, 0x59605a);
    y.house(29, 2.7, 9.2, -3, 3.3);
    y.house(22, 2.5, 8, -3, 6.1);
    y.house(6, 2.4, 8.6, 5, 8.7);
    y.add(new THREE.CylinderGeometry(1.1, 1.4, 4.2, 16).scale(1.5, 1, 1), 0xb8432b, -7, 10.8);
    y.add(new THREE.CylinderGeometry(1.12, 1.15, 0.8, 16).scale(1.5, 1, 1), 0x15181a, -7, 12.8);
    y.rod([4, 11, 0], [4, 16, 0], 0.14, WHITE);
    for (const s of [-1, 1]) {
      for (const x of [-12, -5, 1]) y.add(new THREE.SphereGeometry(1, 10, 6).scale(2.2, 0.55, 0.7), ORANGE, x, 9.4, s * 3.6);
      y.rail(Array.from({ length: 12 }, (_, i) => [-14 + i * 2, 8.7, s * 4.1]));
    }
  } else if (kind === 'barge') {
    y.hull(L, B, 1.3, 0.4, 0.9, paint, WOOD);
    y.house(3, 2.1, 3.4, -9.6, 1.2);
    for (let i = 0; i < 9; i++) for (const s of [-1, 0, 1]) { // crates, or timber
      const h = 0.7 + 1.3 * noise(i * 3 + s + n * 31);
      if (n % 2) y.box(1.45, h, 1.55, [0x9a7447, 0x7f6a4a, 0x6d7a68][(i + s + 4) % 3], -6 + i * 1.6, 1.2, s * 1.65);
      else if (i % 3 === 0) for (let k = 0; k < 3; k++) y.box(4.6, 0.4, 1.5, k % 2 ? 0xb08a55 : 0xa27b48, -4.8 + i * 1.65, 1.2 + k * 0.45, s * 1.65);
    }
    y.rod([-7.4, 1.2, 0], [-7.4, 6, 0], 0.1, SPAR);
  } else if (kind === 'trawler') {
    const { half } = y.hull(L, B, 1.6, 1.5, 0.75, paint, WOOD);
    y.house(4.4, 2.2, 3.4, 1.6, 1.5);
    y.house(2.6, 1.9, 3, 2.2, 3.8);
    y.rod([0.2, 3.7, 0], [0.2, 9.4, 0], 0.13, SPAR);
    y.rod([0.2, 4.4, 0], [-6, 6.8, 0], 0.09, SPAR);
    for (const x of [8.4, -8.6]) y.rod([0.2, 9.2, 0], [x, x > 0 ? 3 : 2, 0], 0.025, ROPE);
    for (const s of [-1, 1]) { y.rod([-7.4, 1.5, s * 2], [-7.4, 4.6, s * 1.6], 0.11, STEEL); y.rod([0.2, 9, 0], [-0.6, 1.6, s * half(0) * 0.95], 0.025, ROPE); }
    y.rod([-7.4, 4.6, -1.6], [-7.4, 4.6, 1.6], 0.11, STEEL);
    y.add(new THREE.CylinderGeometry(0.7, 0.7, 2.4, 14).rotateX(Math.PI / 2), 0x2f6f6a, -5.6, 2.3); // net drum
    for (let i = 0; i < 5; i++) y.box(0.8, 0.45, 0.6, [ORANGE, 0x3a6ea0, WHITE][i % 3], -2.4 - (i % 2) * 1, 1.5 + (i === 4 ? 0.45 : 0), -1.2 + (i >> 1) * 1.1);
    for (let i = 0; i < 6; i++) y.add(new THREE.TorusGeometry(0.32, 0.13, 6, 12), 0x17191a, -6 + i * 2, 1, (i % 2 ? 1 : -1) * B * 0.5); // tyres for fenders
  } else if (kind === 'patrol') {
    y.hull(L, B, 1.6, 1.1, 0.85, paint, STEEL);
    y.house(6, 2, 3.4, 0, 1.5);
    y.house(3, 1.7, 3, 0.8, 3.6);
    y.rod([-0.4, 5.3, 0], [-0.8, 8, 0], 0.1, STEEL);
    y.box(0.25, 0.2, 1.8, WHITE, -0.6, 6.8);
    for (const s of [-1, 1]) y.rail([[-7, 1.6, s * 2], [-5, 1.6, s * 2.2], [-3, 1.6, s * 2.3]]);
  } else {
    y.hull(L, B, 0.85, 0.5, 0.7, paint, WOOD);
    y.box(3.4, 0.5, 1.7, WHITE, 0.5, 0.8);
    for (const x of [-0.5, 0.5, 1.5]) y.box(0.5, 0.18, 1.74, GLASS, x, 1);
    y.box(2.1, 0.05, 1.2, 0x3b2f24, -2.7, 0.88);
    y.rod([1, 0.8, 0], [1, 11, 0], 0.08, n % 2 ? SPAR : 0xb9bec0);
    y.rod([1, 1.9, 0], [-3.4, 2, 0], 0.06, SPAR);
    y.add(new THREE.CapsuleGeometry(0.17, 3.8, 4, 8).rotateZ(Math.PI / 2), [0x284a6e, 0xe2d9c0, 0x7a2f2a, 0x3b5a48][n], -1.2, 2.2); // stowed sail
    for (const x of [4.8, -4.8]) y.rod([1, 10.8, 0], [x, 1.1, 0], 0.015, ROPE);
    for (const s of [-1, 1]) y.rod([1, 8, 0], [0.7, 0.9, s * 1.5], 0.015, ROPE);
  }
  return y.mesh();
}

/** Bow towards +x, waterline at 0. */
export function ship(s: Vessel) {
  const n = s.paint ?? 0, key = s.kind + n;
  let g = made.get(key);
  if (!g) made.set(key, (g = build(s.kind, n)));
  const o = new THREE.Mesh(g, skin), size = s.long / SIZE[s.kind][0];
  o.scale.set(size, size, s.wide / SIZE[s.kind][1]);
  o.castShadow = o.receiveShadow = true;
  return o;
}
