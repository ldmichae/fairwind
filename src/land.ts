// Islands, harbour buildings and buoys.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Env, newWater } from './sim.ts';
import { HAZE, SPECKS, specks } from './ocean.ts';
import { HEIGHT, MARKS, PORTS, WORLD, rough, seabed } from './world.ts';

// Match the haze on the sea: plain exponential, not three's squared one.
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace('- fogDensity * fogDensity * vFogDepth * vFogDepth', '- fogDensity * vFogDepth');
export const fog = new THREE.FogExp2(0, HAZE.fair);
const FAIR = new THREE.Color().setRGB(0.55, 0.67, 0.72), FOUL = new THREE.Color().setRGB(0.34, 0.4, 0.42), MURK = new THREE.Color().setRGB(0.6, 0.65, 0.67);

const { smoothstep } = THREE.MathUtils;
/** 0..1, the same every time, so the woods stay where you remember them. */
const chance = (n: number) => Math.abs(Math.sin(n * 12.9898) * 43758.5) % 1;
const steepness = (n: number) => Math.hypot(HEIGHT[n + 1] - HEIGHT[n - 1], HEIGHT[n + WORLD.nx] - HEIGHT[n - WORLD.nx]) / (2 * WORLD.cell);
/** 0..1, how wooded a cell is: in patches, off the beaches, the tops and the crags, and clear of the villages. */
function wooded(n: number, x: number, z: number) {
  const h = HEIGHT[n];
  if (h < 4 || PORTS.some((p) => Math.hypot(x - p.x, z - p.z) < 260)) return 0;
  return smoothstep(rough(x / 170 + 9, z / 170), 0.5, 0.58) * smoothstep(h, 4, 9) * (1 - smoothstep(h, 55, 85)) * (1 - smoothstep(steepness(n), 0.4, 0.6));
}

const rgb = (hex: number) => `vec3(${new THREE.Color(hex).toArray().map((v) => v.toFixed(4))})`;
/** Grass, heath, rock and beach, worked out for each pixel. The mesh is far too coarse to carry them. */
function ground() {
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = (s) => {
    s.uniforms.specks = { value: specks };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wood; varying float vWood, vSlope; varying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position; vWood = wood; vSlope = length(normal.xz) / normal.y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        uniform sampler2D specks; varying float vWood, vSlope; varying vec3 vAt;
        // -.5 to .5, fading out before it gets finer than the pixels, or the hills would shimmer.
        float speck(vec2 p) {
          vec2 i = floor(p), f = fract(p), w = fwidth(p); f = f * f * (3. - 2. * f);
          return (texture2D(specks, (i + f + .5) / ${SPECKS}.).r - .5) * (1. - smoothstep(.4, 1.2, max(w.x, w.y)));
        }
        float bumps(vec2 p) { return speck(p / 31.) * 9. + speck(p.yx / 11.) * 3.5 + speck(p / 3.7) * .8; }`)
      .replace('#include <color_fragment>', /* glsl */ `
        float broad = speck(vAt.xz / 90.) + .5 * speck(vAt.zx / 37.), mid = speck(vAt.xz / 13.) + .5 * speck(vAt.zx / 5.), fine = speck(vAt.xz / 1.9) + .5 * speck(vAt.zx / .6);
        float h = vAt.y + mid * 3.;
        vec3 turf = mix(${rgb(0x4f6632)}, ${rgb(0x87884a)}, smoothstep(-.25, .35, broad + mid * .3));
        turf = mix(turf, ${rgb(0x6e5c43)}, smoothstep(35., 85., h + broad * 50.));
        turf = mix(turf, ${rgb(0x2c3d20)}, vWood * .85);
        vec3 c = mix(${rgb(0xc2b083)}, turf, smoothstep(2.2, 4.5, h));
        vec3 rock = ${rgb(0x77726a)} * (1. + .9 * speck(vec2(vAt.y * .8 + broad * 6., (vAt.x + vAt.z) / 23.)) + .7 * mid);
        c = mix(c, rock, smoothstep(.34, .52, vSlope + mid * .3 + fine * .12));
        c *= 1. + mid * .35 + fine * .4;
        c *= mix(.5, 1., smoothstep(.3, 1.3, vAt.y + fine * .5)); // wet by the waves
        diffuseColor.rgb *= c;`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        float b0 = bumps(vAt.xz);
        vec2 tilt = vec2(bumps(vAt.xz + vec2(1., 0.)), bumps(vAt.xz + vec2(0., 1.))) - b0;
        tilt *= .8 * smoothstep(1.5, 8., vAt.y); // beaches are smooth
        normal = normalize(normal - (viewMatrix * vec4(tilt.x, 0., tilt.y, 0.)).xyz);`);
  };
  return m;
}

function terrain() {
  const { x0, z0, cell, nx, nz } = WORLD;
  const id = new Int32Array(nx * nz).fill(-1), pos: number[] = [], wood: number[] = [], idx: number[] = [];
  const vertex = (n: number) => {
    if (id[n] >= 0) return id[n];
    const x = x0 + (n % nx) * cell, z = z0 + Math.floor(n / nx) * cell;
    pos.push(x, HEIGHT[n], z);
    wood.push(wooded(n, x, z));
    return (id[n] = wood.length - 1);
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
  g.setAttribute('wood', new THREE.Float32BufferAttribute(wood, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, ground());
}

/** A tree 1 m tall from a few simple shapes, darker towards the ground. */
function tree(parts: THREE.BufferGeometry[]) {
  const g = mergeGeometries(parts), y = g.attributes.position;
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: y.count * 3 }, (_, i) => 0.35 + 0.9 * y.getY(Math.floor(i / 3))), 3));
  return g;
}

/** Trees, in square tiles so that the ones out of view cost nothing. */
function woods(group: THREE.Group, towers: THREE.Vector3[]) {
  const { x0, z0, cell, nx, nz } = WORLD, TILE = 60; // cells
  const pine = tree([[0.24, 0.5, 0.3], [0.18, 0.45, 0.56], [0.11, 0.36, 0.82]].map(([r, tall, y], i) => new THREE.ConeGeometry(r, tall, 6, 1, true).rotateY(i).translate(0, y, 0)));
  const oak = tree([[0.36, 0, 0.5, 0], [0.27, 0.26, 0.36, 0.1], [0.25, -0.2, 0.4, 0.2], [0.24, -0.05, 0.38, -0.27]].map(([r, x, y, z], i) => new THREE.IcosahedronGeometry(r).rotateX(i * 2).translate(x, y, z)));
  const leaf = new THREE.MeshLambertMaterial({ vertexColors: true });
  const at = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), size = new THREE.Vector3(), c = new THREE.Color();
  for (let J = 1; J < nz - 1; J += TILE) for (let I = 1; I < nx - 1; I += TILE) {
    const trees: [number[], number[]] = [[], []]; // pines, oaks
    for (let j = J; j < Math.min(nz - 1, J + TILE); j++) for (let i = I; i < Math.min(nx - 1, I + TILE); i++) {
      const n = j * nx + i, x = x0 + i * cell, z = z0 + j * cell;
      if (chance(n) >= wooded(n, x, z) || towers.some((t) => Math.hypot(x - t.x, z - t.z) < 25)) continue;
      trees[rough(x / 240, z / 240 + 5) + 0.3 * chance(n + 0.7) > 0.65 ? 0 : 1].push(n);
    }
    trees.forEach((cells, kind) => {
      if (!cells.length) return;
      const m = new THREE.InstancedMesh(kind ? oak : pine, leaf, cells.length);
      cells.forEach((n, k) => {
        const x = x0 + ((n % nx) + chance(n + 0.1) - 0.5) * cell, z = z0 + (Math.floor(n / nx) + chance(n + 0.2) - 0.5) * cell, tall = (kind ? 6 : 9) + 5 * chance(n + 0.3), wide = kind ? tall * (1.1 + 0.5 * chance(n + 0.4)) : tall;
        at.compose(p.set(x, seabed.ground(x, z) - 0.5, z), turn.setFromAxisAngle(up, 7 * chance(n + 0.5)), size.set(wide, tall, wide));
        m.setMatrixAt(k, at);
        m.setColorAt(k, c.set(kind ? 0x4a5f2c : 0x2f4a2e).multiplyScalar(0.75 + 0.5 * chance(n + 0.6)));
      });
      group.add(m);
    });
  }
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
  private buoys: THREE.Mesh[];
  private w = newWater();
  private up = new THREE.Vector3(0, 1, 0);
  private n = new THREE.Vector3();

  constructor() {
    this.group.add(terrain());
    harbours(this.group, this.towers);
    woods(this.group, this.towers);
    const cone = new THREE.ConeGeometry(0.9, 3.2, 12), can = new THREE.CylinderGeometry(0.8, 0.8, 2.6, 12), pole = new THREE.CylinderGeometry(0.5, 0.9, 6, 10), ball = new THREE.SphereGeometry(0.9, 12, 8);
    const look = { red: [can, mat(0xc4342a)], green: [cone, mat(0x1f8a50)], danger: [pole, mat(0xe0b41f)], berth: [ball, mat(0xe8893d)] } as const;
    this.buoys = MARKS.map((m) => {
      const b = new THREE.Mesh(look[m.kind][0], look[m.kind][1]);
      b.position.set(m.x, 0, m.z);
      return b;
    });
    this.group.add(...this.buoys);
  }

  update(env: Env, storm: number, haze: number, tint: THREE.Color) {
    for (const b of this.buoys) {
      const w = env.water(b.position.x, b.position.z, this.w);
      b.position.y = w.y + 0.6;
      b.quaternion.setFromUnitVectors(this.up, this.n.set(-w.gx, 1, -w.gz).normalize());
    }
    fog.color.lerpColors(FAIR, FOUL, storm).lerp(MURK, env.murk).multiply(tint);
    fog.density = haze;
  }
}
