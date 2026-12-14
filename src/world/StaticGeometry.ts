import * as THREE from 'three';

const identity = new THREE.Matrix4();

class Grid {
  cells = new Map<number, number[]>();
  constructor(readonly size: number) {}

  visit({ min, max }: THREE.Box3, action: (key: number, x: number, z: number) => void) {
    const x1 = Math.floor(max.x / this.size);
    const z1 = Math.floor(max.z / this.size);
    for (let x = Math.floor(min.x / this.size); x <= x1; x++) {
      for (let z = Math.floor(min.z / this.size); z <= z1; z++) action(x * 65536 + z, x, z);
    }
  }
}

/** Spatial index of the actual static meshes. Keep ranges into the existing
 * buffers, not a second copy of the city's triangles. */
export class StaticGeometry {
  private fine = new Grid(16);
  private coarse = new Grid(128);
  private meshes: THREE.Mesh[] = [];
  private triangle = new THREE.Triangle();
  private bounds = new THREE.Box3();
  private matrix = new THREE.Matrix4();

  add(root: THREE.Object3D) {
    root.updateWorldMatrix(true, true);
    root.traverse((mesh) => {
      if (!(mesh instanceof THREE.Mesh)) return;
      if (['marking', 'joint', 'green', 'skyline'].includes(mesh.name) || mesh.parent?.name === 'water') return;
      const id = this.meshes.push(mesh) - 1;
      const g = mesh.geometry;
      if (mesh instanceof THREE.InstancedMesh) {
        if (!g.boundingBox) g.computeBoundingBox();
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, this.matrix);
          this.bounds.copy(g.boundingBox!).applyMatrix4(this.matrix.premultiply(mesh.matrixWorld));
          this.register(id, i, 1);
        }
      } else {
        const m = mesh.matrixWorld.equals(identity) ? null : mesh.matrixWorld;
        const count = g.index?.count ?? g.attributes.position.count;
        for (let i = 0; i < count; i += 3) {
          this.read(g, i, m);
          this.register(id, i, 3);
        }
      }
    });
  }

  private register(id: number, start: number, size: number) {
    const { min, max } = this.bounds;
    // Terrain triangles are ~100 m across. Don't replicate them into
    // millions of fine cells in uninhabited parts of the map.
    const grid = Math.max(max.x - min.x, max.z - min.z) > 32 ? this.coarse : this.fine;
    grid.visit(this.bounds, (key) => {
      let runs = grid.cells.get(key);
      if (!runs) grid.cells.set(key, (runs = []));
      const n = runs.length;
      if (n && runs[n - 3] === id && runs[n - 1] === start) runs[n - 1] += size;
      else runs.push(id, start, start + size);
    });
  }

  private read(g: THREE.BufferGeometry, i: number, matrix: THREE.Matrix4 | null) {
    const { a, b, c } = this.triangle;
    const p = g.attributes.position;
    const index = g.index?.array;
    a.fromBufferAttribute(p, index ? index[i] : i);
    b.fromBufferAttribute(p, index ? index[i + 1] : i + 1);
    c.fromBufferAttribute(p, index ? index[i + 2] : i + 2);
    if (matrix) {
      a.applyMatrix4(matrix);
      b.applyMatrix4(matrix);
      c.applyMatrix4(matrix);
    }
    this.bounds.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
  }

  /** The triangle is scratch space, valid only for the duration of the callback. */
  query(box: THREE.Box3, visit: (triangle: THREE.Triangle, mesh: THREE.Mesh) => void) {
    for (const grid of [this.fine, this.coarse]) {
      grid.visit(box, (key, x, z) => {
        const runs = grid.cells.get(key);
        if (!runs) return;
        // Visit an object spanning multiple cells only in the first common cell.
        const candidate = () => box.intersectsBox(this.bounds) &&
          Math.max(box.min.x, this.bounds.min.x) >= x * grid.size &&
          Math.max(box.min.z, this.bounds.min.z) >= z * grid.size;
        for (let k = 0; k < runs.length; k += 3) {
          const mesh = this.meshes[runs[k]];
          const g = mesh.geometry;
          const end = runs[k + 2];
          if (mesh instanceof THREE.InstancedMesh) {
            for (let i = runs[k + 1]; i < end; i++) {
              mesh.getMatrixAt(i, this.matrix);
              this.bounds.copy(g.boundingBox!).applyMatrix4(this.matrix.premultiply(mesh.matrixWorld));
              if (!candidate()) continue;
              const count = g.index?.count ?? g.attributes.position.count;
              for (let j = 0; j < count; j += 3) {
                this.read(g, j, this.matrix);
                if (box.intersectsBox(this.bounds)) visit(this.triangle, mesh);
              }
            }
          } else {
            const m = mesh.matrixWorld.equals(identity) ? null : mesh.matrixWorld;
            for (let i = runs[k + 1]; i < end; i += 3) {
              this.read(g, i, m);
              if (candidate()) visit(this.triangle, mesh);
            }
          }
        }
      });
    }
  }

  /** Free distance for a sphere travelling along the camera arm. Advance
   * to each closest feature's supporting plane, never past first contact. */
  sweep(from: THREE.Vector3, to: THREE.Vector3, radius: number) {
    const dir = to.clone().sub(from);
    let limit = dir.length();
    if (!limit) return 0;
    dir.divideScalar(limit);
    const box = new THREE.Box3().setFromPoints([from, to]).expandByScalar(radius);
    const p = new THREE.Vector3();
    const delta = new THREE.Vector3();
    this.query(box, (face, mesh) => {
      if (!mesh.visible || mesh.parent?.visible === false) return;
      let t = 0;
      for (let i = 0; i < 12 && t < limit; i++) {
        p.copy(from).addScaledVector(dir, t);
        face.closestPointToPoint(p, delta).sub(p);
        const dist = delta.length();
        if (dist <= radius + 0.0001) {
          limit = t;
          return;
        }
        const approach = dir.dot(delta);
        if (approach <= 0) return;
        t += ((dist - radius) * dist) / approach;
      }
    });
    return limit;
  }
}
