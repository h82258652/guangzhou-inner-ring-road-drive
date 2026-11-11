/**
 * A few small rigid parts drawn as one mesh and posed on the CPU (the e-bike rider's arms and
 * gloves following the handlebar): one draw call instead of one per part.
 */
import * as THREE from 'three';
import { Part } from './models/Kit';

export class PosedParts {
  readonly geometry: THREE.BufferGeometry;
  private readonly restPos: Float32Array;
  private readonly restNrm: Float32Array;
  /** float offsets [start, end) of each part in the position / normal arrays */
  private readonly ranges: [number, number][] = [];

  /**
   * @param parts trim parts in their local frames; `tint` multiplies a part's vertex colours
   * @param bounds a sphere (mesh space) holding the parts in every pose, for frustum culling
   */
  constructor(parts: { part: Part; tint?: THREE.Color }[], bounds: THREE.Sphere) {
    const all = new Part('posed', true);
    for (const { part, tint } of parts) {
      const start = all.vertexCount * 3;
      all.merge(part);
      if (tint)
        for (let i = start; i < all.col.length; i += 3) {
          all.col[i] *= tint.r;
          all.col[i + 1] *= tint.g;
          all.col[i + 2] *= tint.b;
        }
      this.ranges.push([start, all.vertexCount * 3]);
    }
    const g = all.build({ color: true });
    g.deleteAttribute('uv');
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
    pos.setUsage(THREE.DynamicDrawUsage);
    nrm.setUsage(THREE.DynamicDrawUsage);
    this.restPos = (pos.array as Float32Array).slice();
    this.restNrm = (nrm.array as Float32Array).slice();
    g.boundingSphere = bounds.clone();
    this.geometry = g;
  }

  /** Places part i (rigid matrix: rotation and translation). */
  set(i: number, m: THREE.Matrix4) {
    const [start, end] = this.ranges[i];
    const e = m.elements;
    const P = this.geometry.getAttribute('position').array as Float32Array;
    const N = this.geometry.getAttribute('normal').array as Float32Array;
    const rp = this.restPos;
    const rn = this.restNrm;
    for (let k = start; k < end; k += 3) {
      const x = rp[k];
      const y = rp[k + 1];
      const z = rp[k + 2];
      P[k] = e[0] * x + e[4] * y + e[8] * z + e[12];
      P[k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      P[k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const nx = rn[k];
      const ny = rn[k + 1];
      const nz = rn[k + 2];
      N[k] = e[0] * nx + e[4] * ny + e[8] * nz;
      N[k + 1] = e[1] * nx + e[5] * ny + e[9] * nz;
      N[k + 2] = e[2] * nx + e[6] * ny + e[10] * nz;
    }
  }

  /** Uploads the poses set since the last commit. */
  commit() {
    this.geometry.getAttribute('position').needsUpdate = true;
    this.geometry.getAttribute('normal').needsUpdate = true;
  }
}
