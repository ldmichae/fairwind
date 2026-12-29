// Islands, harbour buildings and buoys.
import * as THREE from 'three';
import { type Env, newWater } from './sim.ts';
import { HAZE } from './ocean.ts';
import { HEIGHT, MARKS, PORTS, WORLD, seabed } from './world.ts';

// Match the haze on the sea: plain exponential, not three's squared one.
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace('- fogDensity * fogDensity * vFogDepth * vFogDepth', '- fogDensity * vFogDepth');
export const fog = new THREE.FogExp2(0, HAZE.fair);
const FAIR = new THREE.Color().setRGB(0.55, 0.67, 0.72), FOUL = new THREE.Color().setRGB(0.34, 0.4, 0.42), MURK = new THREE.Color().setRGB(0.6, 0.65, 0.67);
const DAY = new THREE.Color(1, 1, 1), NIGHT = new THREE.Color().setRGB(0.045, 0.06, 0.1); // the same as in the sky shader

function terrain() {
  const { x0, z0, cell, nx, nz } = WORLD;
  const id = new Int32Array(nx * nz).fill(-1), pos: number[] = [], col: number[] = [], idx: number[] = [];
  const sand = new THREE.Color(0xb9a679), grass = new THREE.Color(0x5b6b3c), heath = new THREE.Color(0x75694a), rock = new THREE.Color(0x5d5a55), c = new THREE.Color();
  const vertex = (n: number) => {
    if (id[n] >= 0) return id[n];
    const x = x0 + (n % nx) * cell, z = z0 + Math.floor(n / nx) * cell, h = HEIGHT[n];
    const steep = Math.hypot(HEIGHT[n + 1] - HEIGHT[n - 1], HEIGHT[n + nx] - HEIGHT[n - nx]) / (2 * cell);
    c.copy(sand).lerp(grass, THREE.MathUtils.smoothstep(h, 2, 6)).lerp(heath, THREE.MathUtils.smoothstep(h, 40, 90)).lerp(rock, THREE.MathUtils.smoothstep(steep, 0.2, 0.45));
    c.multiplyScalar(0.85 + 0.3 * Math.abs(Math.sin(n * 12.9898) * 43758.5 % 1));
    pos.push(x, h, z);
    col.push(c.r, c.g, c.b);
    return (id[n] = pos.length / 3 - 1);
  };
  for (let j = 1; j < nz - 2; j++)
    for (let i = 1; i < nx - 2; i++) {
      const n = j * nx + i;
      if (Math.max(HEIGHT[n], HEIGHT[n + 1], HEIGHT[n + nx], HEIGHT[n + nx + 1]) < -5) continue;
      const a = vertex(n), b = vertex(n + 1), d = vertex(n + nx), e = vertex(n + nx + 1);
      idx.push(a, d, b, b, d, e);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
}

const mat = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.85 });

function harbours(group: THREE.Group, towers: THREE.Vector3[]) {
  const stone = mat(0x8b867c), roof = mat(0x7a3b2c), white = mat(0xeee8da), red = mat(0xb8402e);
  const walls = [mat(0xd9cdb4), mat(0xc4866a), mat(0x9fb0ad), mat(0xe3d9c2)];
  const box = new THREE.BoxGeometry(1, 1, 1), gable = new THREE.CylinderGeometry(0.01, 0.72, 1, 4, 1).rotateY(Math.PI / 4);
  const put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, turn: number) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.scale.set(sx, sy, sz);
    o.rotation.y = turn;
    group.add(o);
  };
  for (const p of PORTS) {
    const turn = Math.PI / 2 - p.out;
    // (in, side): metres inland from the berth, and along the shore
    const at = (inland: number, side: number) => [p.x - p.ux * inland - p.uz * side, p.z - p.uz * inland + p.ux * side] as const;
    // The quay runs from dry land towards the berth.
    let shore = 0;
    while (seabed.ground(...at(shore, 0)) < 1.5) shore += 2;
    const [qx, qz] = at((shore + 78) / 2, 0);
    put(box, stone, qx, 0, qz, Math.max(10, shore - 70), 4.4, 12, turn);
    const [hx, hz] = at(80, 0);
    put(box, stone, hx, 0, hz, 10, 4.4, 60, turn);
    for (let n = 0; n < 26; n++) {
      const [x, z] = at(shore + 14 + (n % 3) * 26 + ((n * 7) % 5) * 3, (n - 12.5) * 13);
      const y = seabed.ground(x, z);
      if (y < 1.2) continue;
      const w = 8 + (n % 3) * 2, h = 5 + (n % 4);
      put(box, walls[n % 4], x, y + h / 2 - 1.5, z, w, h + 3, 9, turn);
      put(gable, roof, x, y + h + 1.8, z, w + 1, 3.6, 10, turn);
    }
    // Lighthouse on the shore beside the entrance
    let side = 130, inland = 0;
    while (seabed.ground(...at(inland, side)) < 4 && inland < 600) inland += 5;
    const [lx, lz] = at(inland, side), ly = seabed.ground(lx, lz), tube = new THREE.CylinderGeometry(0.8, 1, 1, 16);
    put(tube, white, lx, ly + 11, lz, 3.4, 26, 3.4, 0);
    put(tube, red, lx, ly + 17, lz, 3.1, 5, 3.1, 0);
    put(tube, red, lx, ly + 26, lz, 2.8, 4, 2.8, 0);
    towers.push(new THREE.Vector3(lx, ly + 30, lz));
  }
}

export class Land {
  group = new THREE.Group();
  towers: THREE.Vector3[] = []; // lighthouse lamps, in the order of PORTS
  light = new THREE.Color(); // tint of everything by the hour
  private buoys: THREE.Mesh[];
  private w = newWater();
  private up = new THREE.Vector3(0, 1, 0);
  private n = new THREE.Vector3();

  constructor() {
    this.group.add(terrain());
    harbours(this.group, this.towers);
    const cone = new THREE.ConeGeometry(0.9, 3.2, 12), can = new THREE.CylinderGeometry(0.8, 0.8, 2.6, 12), pole = new THREE.CylinderGeometry(0.5, 0.9, 6, 10), ball = new THREE.SphereGeometry(0.9, 12, 8);
    const look = { red: [can, mat(0xc4342a)], green: [cone, mat(0x1f8a50)], danger: [pole, mat(0xe0b41f)], berth: [ball, mat(0xe8893d)] } as const;
    this.buoys = MARKS.map((m) => {
      const b = new THREE.Mesh(look[m.kind][0], look[m.kind][1]);
      b.position.set(m.x, 0, m.z);
      return b;
    });
    this.group.add(...this.buoys);
  }

  update(env: Env, storm: number, haze: number) {
    for (const b of this.buoys) {
      const w = env.water(b.position.x, b.position.z, this.w);
      b.position.y = w.y + 0.6;
      b.quaternion.setFromUnitVectors(this.up, this.n.set(-w.gx, 1, -w.gz).normalize());
    }
    this.light.lerpColors(DAY, NIGHT, env.dark);
    fog.color.lerpColors(FAIR, FOUL, storm).lerp(MURK, env.murk).multiply(this.light);
    fog.density = haze;
  }
}
