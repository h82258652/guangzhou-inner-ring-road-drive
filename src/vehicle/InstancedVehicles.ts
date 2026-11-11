/**
 * Instanced rendering of one vehicle model (one kind at one level of detail) in few draw calls:
 * the painted body and the trim merged into one shell (a per-vertex paint mask takes the
 * per-instance paint colour), head / tail lights and indicators merged into one unlit lights
 * mesh, and the licence plates (detailed model only). The meshes share one instance matrix
 * buffer and upload only the instances in use. The merge helpers and the lights material
 * ('uniform' mode) also serve the player's vehicle.
 */
import * as THREE from 'three';
import type { VehicleGeometry } from './CarModel';

/** roughness / metalness of the traffic paint */
const PAINT_FINISH = [0.33, 0.45, 0] as const;
/** indicator amber (linear, > 1 for bloom) */
const AMBER = [2.6, 1.25, 0.12] as const;

/** Body (paint mask 1, white, PAINT_FINISH) and trim (paint mask 0) as one geometry. */
export function mergeShell(body: THREE.BufferGeometry, trim: THREE.BufferGeometry): THREE.BufferGeometry {
  return merge([
    { g: body, color: () => [1, 1, 1], mat: () => PAINT_FINISH, extra: 1 },
    { g: trim, color: attr3(trim, 'color', 1), mat: attr3(trim, 'aMat', 0.6, 0, 0), extra: 0 },
  ], 'aPaint');
}

/** Trim geometries (vertex colours, aMat) as one; `tint` multiplies a part's vertex colours (e.g. a white shell). */
export function mergeTrim(parts: { g: THREE.BufferGeometry; tint?: THREE.Color }[]): THREE.BufferGeometry {
  return merge(
    parts.map(({ g, tint }) => {
      const c = attr3(g, 'color', 1);
      const color = tint ? (i: number): Triple => {
        const [r, gr, b] = c(i);
        return [r * tint.r, gr * tint.g, b * tint.b];
      } : c;
      return { g, color, mat: attr3(g, 'aMat', 1, 0, 0), extra: 0 };
    }),
  );
}

/** Head lights (aLight 0), tail lights (1) and indicators (2, with aSide) as one geometry. */
export function mergeLights(head: THREE.BufferGeometry, tail: THREE.BufferGeometry, ind: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = merge([
    { g: head, color: attr3(head, 'color', 1), extra: 0 },
    { g: tail, color: attr3(tail, 'color', 1), extra: 1 },
    { g: ind, color: () => [1, 1, 1], extra: 2 },
  ], 'aLight');
  const side = new Float32Array(g.getAttribute('position').count);
  const s = ind.getAttribute('aSide');
  if (s) side.set(s.array as Float32Array, side.length - s.count);
  g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  return g;
}

type Triple = readonly [number, number, number];

function attr3(g: THREE.BufferGeometry, name: string, x: number, y = x, z = x): (i: number) => Triple {
  const a = g.getAttribute(name);
  return a ? (i) => [a.getX(i), a.getY(i), a.getZ(i)] : () => [x, y, z];
}

function merge(parts: { g: THREE.BufferGeometry; color: (i: number) => Triple; mat?: (i: number) => Triple; extra: number }[], extraName?: string) {
  let nv = 0;
  let ni = 0;
  for (const { g } of parts) {
    nv += g.getAttribute('position')?.count ?? 0;
    ni += g.index?.count ?? 0;
  }
  const pos = new Float32Array(nv * 3);
  const nrm = new Float32Array(nv * 3);
  const col = new Float32Array(nv * 3);
  const mat = parts.some((p) => p.mat) ? new Float32Array(nv * 3) : null;
  const extra = new Float32Array(nv);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0;
  let k = 0;
  for (const p of parts) {
    const P = p.g.getAttribute('position');
    if (!P || !p.g.index) continue;
    const N = p.g.getAttribute('normal');
    for (let i = 0; i < P.count; i++) {
      const o = (v + i) * 3;
      pos[o] = P.getX(i);
      pos[o + 1] = P.getY(i);
      pos[o + 2] = P.getZ(i);
      if (N) {
        nrm[o] = N.getX(i);
        nrm[o + 1] = N.getY(i);
        nrm[o + 2] = N.getZ(i);
      } else nrm[o + 1] = 1;
      col.set(p.color(i), o);
      if (mat) mat.set(p.mat ? p.mat(i) : [1, 0, 0], o);
      extra[v + i] = p.extra;
    }
    const I = p.g.index;
    for (let j = 0; j < I.count; j++) idx[k + j] = I.getX(j) + v;
    v += P.count;
    k += I.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (mat) g.setAttribute('aMat', new THREE.BufferAttribute(mat, 3));
  if (extraName) g.setAttribute(extraName, new THREE.BufferAttribute(extra, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  if (nv) {
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }
  return g;
}

/** Shell material: trim finish per vertex (aMat: roughness, metalness, emission); painted vertices take the instance colour. */
export function shellMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aMat;\nattribute float aPaint;\nvarying vec3 vMat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat;')
      .replace(
        '#include <color_vertex>',
        'vColor = vec4(color, 1.0);\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb *= mix(vec3(1.0), instanceColor.rgb, aPaint);\n#endif',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMat;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= vMat.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vMat.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vMat.z;');
  };
  m.customProgramCacheKey = () => 'vehicle-shell';
  return m;
}

/**
 * Unlit lights material for mergeLights() geometry: head lights take uHead; tail lights the
 * instanced aTail colour ('uniform' mode: uTail) and the indicators flash amber with the
 * instanced aInd, x = left, y = right ('uniform' mode: uL, uR). Vertex colours scale them.
 */
export function lightsMaterial(mode: 'instanced' | 'uniform' = 'instanced') {
  const uniforms = {
    uHead: { value: new THREE.Color(1, 1, 1) },
    uTail: { value: new THREE.Color(1, 0, 0) },
    uL: { value: 0 },
    uR: { value: 0 },
  };
  const inst = mode === 'instanced';
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, toneMapped: false });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const decl = inst ? 'attribute vec3 aTail;\nattribute vec2 aInd;' : 'uniform vec3 uTail;\nuniform float uL;\nuniform float uR;';
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aLight;\nattribute float aSide;\n${decl}\nuniform vec3 uHead;`)
      .replace(
        '#include <color_vertex>',
        [
          'vColor = vec4(color, 1.0);',
          'if (aLight < 0.5) vColor.rgb *= uHead;',
          `else if (aLight < 1.5) vColor.rgb *= ${inst ? 'aTail' : 'uTail'};`,
          `else vColor.rgb *= vec3(${AMBER.join(', ')}) * mix(0.06, 1.0, aSide < 0.0 ? ${inst ? 'aInd.x : aInd.y' : 'uL : uR'});`,
        ].join('\n'),
      );
  };
  m.customProgramCacheKey = () => 'vehicle-lights-' + mode;
  return { material: m, uniforms };
}

export interface InstancedVehicleMaterials {
  shell: THREE.Material;
  lights: THREE.Material;
  /** plate atlas material reading the instanced aPlate uv offset */
  plate: THREE.Material;
}

/** Instanced meshes of one vehicle model; fill with set() each frame, then commit(). */
export class VehicleInstances {
  readonly shell: THREE.InstancedMesh;
  readonly lights: THREE.InstancedMesh;
  readonly plate: THREE.InstancedMesh | null = null;
  /** instances written this frame */
  count = 0;
  private matrix: THREE.InstancedBufferAttribute;
  private paint: THREE.InstancedBufferAttribute;
  private tail: THREE.InstancedBufferAttribute;
  private ind: THREE.InstancedBufferAttribute;
  private plateUv: THREE.InstancedBufferAttribute | null = null;

  constructor(
    geo: VehicleGeometry,
    mats: InstancedVehicleMaterials,
    readonly max: number,
  ) {
    const dyn = <T extends THREE.BufferAttribute>(a: T) => a.setUsage(THREE.DynamicDrawUsage) as T;
    const inst = (n: number) => dyn(new THREE.InstancedBufferAttribute(new Float32Array(max * n), n));
    this.matrix = inst(16);
    this.paint = inst(3);
    const mk = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(g, m, max);
      mesh.instanceMatrix = this.matrix;
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      return mesh;
    };
    this.shell = mk(mergeShell(geo.body, geo.trim), mats.shell);
    this.shell.instanceColor = this.paint;
    this.shell.castShadow = true;
    this.shell.receiveShadow = true;
    const lights = mergeLights(geo.head, geo.tail, geo.ind);
    this.tail = inst(3);
    this.ind = inst(2);
    lights.setAttribute('aTail', this.tail);
    lights.setAttribute('aInd', this.ind);
    this.lights = mk(lights, mats.lights);
    if (geo.plate.index?.count) {
      const plate = geo.plate.clone();
      this.plateUv = inst(2);
      plate.setAttribute('aPlate', this.plateUv);
      this.plate = mk(plate, mats.plate);
    }
  }

  get meshes(): THREE.InstancedMesh[] {
    return this.plate ? [this.shell, this.lights, this.plate] : [this.shell, this.lights];
  }

  /** Writes the next instance; false when full. */
  add(matrix: THREE.Matrix4, paint: THREE.Color, tail: THREE.Color, indL: number, indR: number, plateU: number, plateV: number) {
    const i = this.count;
    if (i >= this.max) return false;
    this.count++;
    matrix.toArray(this.matrix.array, i * 16);
    paint.toArray(this.paint.array, i * 3);
    tail.toArray(this.tail.array, i * 3);
    this.ind.array[i * 2] = indL;
    this.ind.array[i * 2 + 1] = indR;
    if (this.plateUv) {
      this.plateUv.array[i * 2] = plateU;
      this.plateUv.array[i * 2 + 1] = plateV;
    }
    return true;
  }

  /** Draws the instances written since the last commit (uploading only those). */
  commit() {
    const n = this.count;
    for (const m of this.meshes) {
      m.count = n;
      m.visible = n > 0;
    }
    if (n) for (const a of [this.matrix, this.paint, this.tail, this.ind, this.plateUv]) if (a) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
    this.count = 0;
  }
}
