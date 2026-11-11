/**
 * Geometry kit for the procedural vehicles: a triangle builder carrying vertex
 * colour, surface finish (roughness / metalness / emission) and indicator side;
 * grids with creased normals and mirrored emission; ray projection onto built
 * surfaces (light lenses, decals, shut lines); smooth profile curves and a few
 * primitives (lathe, tubes, rounded boxes, ellipsoids).
 */
import * as THREE from 'three';

/** Surface finish of a trim part (vertex colour plus aMat = roughness, metalness, emission). */
export interface Finish {
  color: THREE.Color;
  rough: number;
  metal: number;
  emit: number;
}

export function finish(hex: number, rough: number, metal: number, emit = 0): Finish {
  return { color: new THREE.Color(hex), rough, metal, emit };
}

/** A plain linear colour / intensity (light lenses, paint shading) as a finish. */
export function tone(r: number, g = r, b = r): Finish {
  return { color: new THREE.Color().setRGB(r, g, b), rough: 0.5, metal: 0, emit: 0 };
}

export type V3 = THREE.Vector3;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Accumulates indexed triangles; vertex attributes come from the current state (set()). */
export class Part {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly mat: number[] = [];
  readonly sideA: number[] = [];
  readonly idx: number[] = [];
  private cur: Finish = tone(1);
  private side = 0;
  private usedColor = false;
  private usedSide = false;

  constructor(
    readonly name: string,
    /** write the aMat attribute (trim) */
    readonly withMat = false,
  ) {}

  get vertexCount() {
    return this.pos.length / 3;
  }

  get triangles() {
    return this.idx.length / 3;
  }

  /** Current finish (and indicator side) for the following vertices. */
  set(f: Finish | null, side?: number) {
    if (f) {
      this.cur = f;
      if (f.color.r !== 1 || f.color.g !== 1 || f.color.b !== 1) this.usedColor = true;
    }
    if (side !== undefined) {
      this.side = side;
      this.usedSide = true;
    }
    return this;
  }

  get finish() {
    return this.cur;
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, v = 0) {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.uv.push(u, v);
    const c = this.cur.color;
    this.col.push(c.r, c.g, c.b);
    this.mat.push(this.cur.rough, this.cur.metal, this.cur.emit);
    this.sideA.push(this.side);
    return this.pos.length / 3 - 1;
  }

  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  /** a-b-c-d counter-clockwise seen from the front */
  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d);
  }

  /** Appends a three.js geometry (positions, normals, uvs) transformed by m in the current finish. */
  add(g: THREE.BufferGeometry, m?: THREE.Matrix4) {
    const p = g.getAttribute('position');
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const n = g.getAttribute('normal');
    const u = g.getAttribute('uv');
    const nm = m ? new THREE.Matrix3().getNormalMatrix(m) : null;
    const flip = m ? m.determinant() < 0 : false;
    const base = this.vertexCount;
    const a = v3();
    const b = v3();
    for (let i = 0; i < p.count; i++) {
      a.set(p.getX(i), p.getY(i), p.getZ(i));
      b.set(n.getX(i), n.getY(i), n.getZ(i));
      if (m) {
        a.applyMatrix4(m);
        b.applyMatrix3(nm!).normalize();
      }
      this.vertex(a.x, a.y, a.z, b.x, b.y, b.z, u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    const emit = (i0: number, i1: number, i2: number) => (flip ? this.tri(base + i0, base + i2, base + i1) : this.tri(base + i0, base + i1, base + i2));
    if (g.index) for (let i = 0; i < g.index.count; i += 3) emit(g.index.getX(i), g.index.getX(i + 1), g.index.getX(i + 2));
    else for (let i = 0; i < p.count; i += 3) emit(i, i + 1, i + 2);
    g.dispose();
    return this;
  }

  /** Appends another part's triangles (optionally transformed). */
  merge(o: Part, m?: THREE.Matrix4) {
    const nm = m ? new THREE.Matrix3().getNormalMatrix(m) : null;
    const flip = m ? m.determinant() < 0 : false;
    const base = this.vertexCount;
    const a = v3();
    const b = v3();
    for (let i = 0; i < o.vertexCount; i++) {
      a.fromArray(o.pos, i * 3);
      b.fromArray(o.nrm, i * 3);
      if (m) {
        a.applyMatrix4(m);
        b.applyMatrix3(nm!).normalize();
      }
      this.pos.push(a.x, a.y, a.z);
      this.nrm.push(b.x, b.y, b.z);
      this.uv.push(o.uv[i * 2], o.uv[i * 2 + 1]);
      this.col.push(o.col[i * 3], o.col[i * 3 + 1], o.col[i * 3 + 2]);
      this.mat.push(o.mat[i * 3], o.mat[i * 3 + 1], o.mat[i * 3 + 2]);
      this.sideA.push(o.sideA[i]);
    }
    for (let i = 0; i < o.idx.length; i += 3) {
      if (flip) this.idx.push(base + o.idx[i], base + o.idx[i + 2], base + o.idx[i + 1]);
      else this.idx.push(base + o.idx[i], base + o.idx[i + 1], base + o.idx[i + 2]);
    }
    this.usedColor ||= o.usedColor;
    this.usedSide ||= o.usedSide;
    return this;
  }

  build(opts: { color?: boolean; side?: boolean } = {}): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (opts.color ?? this.usedColor) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.withMat) g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 3));
    if (opts.side ?? this.usedSide) g.setAttribute('aSide', new THREE.Float32BufferAttribute(this.sideA, 1));
    const n = this.vertexCount;
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    if (n) {
      g.computeBoundingBox();
      g.computeBoundingSphere();
    }
    return g;
  }
}

/* ---------------- ray surfaces ---------------- */

export interface Hit {
  p: V3;
  n: V3;
}

/**
 * Triangle soup with vertex normals for ray casts (decals and lenses are draped
 * onto the body). Triangles are binned in horizontal slabs (horizontal rays) and
 * in x slabs (vertical rays).
 */
export class Surface {
  private t: number[] = []; // 9 floats per triangle: positions
  private nn: number[] = []; // 9 floats per triangle: vertex normals
  private ySlabs: Map<number, number[]> | null = null;
  private xSlabs: Map<number, number[]> | null = null;
  private static SLAB = 0.04;

  addTri(a: V3, b: V3, c: V3, na: V3, nb: V3, nc: V3) {
    this.t.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    this.nn.push(na.x, na.y, na.z, nb.x, nb.y, nb.z, nc.x, nc.y, nc.z);
    this.ySlabs = null;
    this.xSlabs = null;
  }

  get count() {
    return this.t.length / 9;
  }

  /** Adds all triangles of other surfaces. */
  addFrom(...others: Surface[]) {
    for (const o of others)
      for (let i = 0; i < o.t.length; i++) {
        this.t.push(o.t[i]);
        this.nn.push(o.nn[i]);
      }
    this.ySlabs = null;
    this.xSlabs = null;
    return this;
  }

  private bin(axis: number): Map<number, number[]> {
    const m = new Map<number, number[]>();
    const S = Surface.SLAB;
    for (let i = 0; i < this.count; i++) {
      const a = this.t[i * 9 + axis];
      const b = this.t[i * 9 + 3 + axis];
      const c = this.t[i * 9 + 6 + axis];
      const k0 = Math.floor(Math.min(a, b, c) / S);
      const k1 = Math.floor(Math.max(a, b, c) / S);
      for (let k = k0; k <= k1; k++) {
        let l = m.get(k);
        if (!l) m.set(k, (l = []));
        l.push(i);
      }
    }
    return m;
  }

  /** Nearest hit of the ray o + t d (t > 0); the normal faces the ray origin side. */
  cast(o: V3, d: V3, maxT = 50): Hit | null {
    let list: number[] | undefined;
    if (Math.abs(d.y) < 1e-6) {
      this.ySlabs ??= this.bin(1);
      list = this.ySlabs.get(Math.floor(o.y / Surface.SLAB)) ?? [];
    } else if (Math.abs(d.x) < 1e-6 && Math.abs(d.z) < 1e-6) {
      this.xSlabs ??= this.bin(0);
      list = this.xSlabs.get(Math.floor(o.x / Surface.SLAB)) ?? [];
    }
    const T = this.t;
    let best = maxT;
    let bi = -1;
    let bu = 0;
    let bv = 0;
    const n = list ? list.length : this.count;
    for (let k = 0; k < n; k++) {
      const i = list ? list[k] : k;
      const o9 = i * 9;
      const ax = T[o9];
      const ay = T[o9 + 1];
      const az = T[o9 + 2];
      const e1x = T[o9 + 3] - ax;
      const e1y = T[o9 + 4] - ay;
      const e1z = T[o9 + 5] - az;
      const e2x = T[o9 + 6] - ax;
      const e2y = T[o9 + 7] - ay;
      const e2z = T[o9 + 8] - az;
      const px = d.y * e2z - d.z * e2y;
      const py = d.z * e2x - d.x * e2z;
      const pz = d.x * e2y - d.y * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det;
      const sx = o.x - ax;
      const sy = o.y - ay;
      const sz = o.z - az;
      const u = (sx * px + sy * py + sz * pz) * inv;
      if (u < -1e-6 || u > 1 + 1e-6) continue;
      const qx = sy * e1z - sz * e1y;
      const qy = sz * e1x - sx * e1z;
      const qz = sx * e1y - sy * e1x;
      const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
      if (v < -1e-6 || u + v > 1 + 1e-6) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (t > 1e-6 && t < best) {
        best = t;
        bi = i;
        bu = u;
        bv = v;
      }
    }
    if (bi < 0) return null;
    const N = this.nn;
    const o9 = bi * 9;
    const w = 1 - bu - bv;
    const nrm = v3(
      N[o9] * w + N[o9 + 3] * bu + N[o9 + 6] * bv,
      N[o9 + 1] * w + N[o9 + 4] * bu + N[o9 + 7] * bv,
      N[o9 + 2] * w + N[o9 + 5] * bu + N[o9 + 8] * bv,
    ).normalize();
    if (nrm.dot(d) > 0) nrm.negate();
    return { p: o.clone().addScaledVector(d, best), n: nrm };
  }
}

/* ---------------- grids with creased normals ---------------- */

export interface CellOut {
  part: Part;
  f: Finish | null;
}

export interface GridOpts {
  /** crease angle in degrees: faces meeting at a sharper angle are not smoothed together */
  crease?: number;
  /** also emit the mirror image (z -> -z) */
  mirror?: boolean;
  /** reverse the facing */
  flip?: boolean;
  /** columns wrap around (closed sections) */
  wrap?: boolean;
  /** register the triangles for ray casts (both halves when mirrored) */
  surface?: Surface;
}

/**
 * Emits a grid of points P[r][c]. Cell (r, c) is the quad P[r][c], P[r+1][c], P[r+1][c+1], P[r][c+1],
 * which faces outwards when (P[r+1][c+1] - P[r][c]) x (P[r][c+1] - P[r+1][c]) points out (else use flip).
 * Rows running along +X with columns climbing the +Z side face outwards.
 */
export function grid(P: V3[][], cell: (r: number, c: number) => CellOut | null, opts: GridOpts = {}) {
  const R = P.length;
  const C = P[0].length;
  const wrap = !!opts.wrap;
  const cols = wrap ? C : C - 1;
  const cosCrease = Math.cos(((opts.crease ?? 40) * Math.PI) / 180);
  const fn: (V3 | null)[][] = [];
  const fu: (V3 | null)[][] = [];
  const t1 = v3();
  const t2 = v3();
  for (let r = 0; r < R - 1; r++) {
    const row: (V3 | null)[] = [];
    const rowU: (V3 | null)[] = [];
    for (let c = 0; c < cols; c++) {
      const c1 = (c + 1) % C;
      t1.subVectors(P[r + 1][c1], P[r][c]);
      t2.subVectors(P[r][c1], P[r + 1][c]);
      const n = v3().crossVectors(t1, t2);
      if (opts.flip) n.negate();
      const l = n.length();
      row.push(l > 1e-10 ? n : null);
      rowU.push(l > 1e-10 ? n.clone().divideScalar(l) : null);
    }
    fn.push(row);
    fu.push(rowU);
  }
  const cellAt = (r: number, c: number) => {
    if (r < 0 || r >= R - 1) return -1;
    if (wrap) c = (c + cols) % cols;
    else if (c < 0 || c >= cols) return -1;
    return c;
  };
  const around = [
    [-1, -1],
    [-1, 0],
    [0, -1],
    [0, 0],
  ];
  // normal of vertex (r, c) as seen from cell (cr, cc): neighbouring faces within the crease angle
  const vnormal = (r: number, c: number, cr: number, cc: number, out: V3) => {
    out.set(0, 0, 0);
    const own = fu[cr][cc];
    for (const [dr, dc] of around) {
      const rr = r + dr;
      const c2 = cellAt(rr, c + dc);
      if (c2 < 0) continue;
      const u = fu[rr][c2];
      if (!u) continue;
      if (own && u.dot(own) < cosCrease) continue;
      out.add(fn[rr][c2]!);
    }
    if (out.lengthSq() < 1e-20) out.copy(own ?? v3(0, 1, 0));
    return out.normalize();
  };
  const sides = opts.mirror ? [1, -1] : [1];
  for (const s of sides) {
    const cache = new Map<Part, Map<string, number>>();
    const tmp = v3();
    const emitV = (out: CellOut, r: number, cRaw: number, cr: number, cc: number) => {
      const c = cRaw % C;
      const p = P[r][c];
      vnormal(r, c, cr, cc, tmp);
      const nx = tmp.x;
      const ny = tmp.y;
      const nz = tmp.z * s;
      let m = cache.get(out.part);
      if (!m) cache.set(out.part, (m = new Map()));
      const f = out.f ?? out.part.finish;
      const key = `${r},${c},${Math.round(nx * 500)},${Math.round(ny * 500)},${Math.round(nz * 500)},${f.color.getHex()},${f.rough},${f.metal},${f.emit}`;
      let i = m.get(key);
      if (i === undefined) {
        out.part.set(f);
        i = out.part.vertex(p.x, p.y, p.z * s, nx, ny, nz, cRaw / cols, r / (R - 1));
        m.set(key, i);
      }
      return { i, p, n: v3(nx, ny, nz) };
    };
    const flipW = !!opts.flip !== s < 0;
    for (let r = 0; r < R - 1; r++)
      for (let c = 0; c < cols; c++) {
        if (!fn[r][c]) continue;
        const out = cell(r, c);
        if (!out) continue;
        const a = emitV(out, r, c, r, c);
        const b = emitV(out, r + 1, c, r, c);
        const cc = emitV(out, r + 1, c + 1, r, c);
        const d = emitV(out, r, c + 1, r, c);
        const tri = (x: typeof a, y: typeof a, z: typeof a) => {
          t1.subVectors(y.p, x.p);
          t2.subVectors(z.p, x.p);
          if (t1.cross(t2).lengthSq() < 1e-14) return;
          if (flipW) out.part.tri(x.i, z.i, y.i);
          else out.part.tri(x.i, y.i, z.i);
          if (opts.surface) {
            const m = (q: V3) => v3(q.x, q.y, q.z * s);
            opts.surface.addTri(m(x.p), m(y.p), m(z.p), x.n, y.n, z.n);
          }
        };
        tri(a, b, cc);
        tri(a, cc, d);
      }
  }
}

/* ---------------- draping onto surfaces ---------------- */

export interface Ray {
  o: V3;
  d: V3;
}

/**
 * A patch draped onto a surface: ray(i, j) for grid indices i in [0, nu], j in [0, nv] gives the
 * projection ray; vertices sit `offset` above the hit point and the facing follows the surface.
 * colour(i, j) may vary the finish per vertex. Returns the number of rays that missed.
 */
export function drape(
  part: Part,
  surf: Surface,
  nu: number,
  nv: number,
  ray: (i: number, j: number) => Ray,
  offset: number,
  colour?: (i: number, j: number) => Finish | null,
) {
  let miss = 0;
  const ids: number[][] = [];
  const base = part.finish;
  for (let i = 0; i <= nu; i++) {
    const col: number[] = [];
    for (let j = 0; j <= nv; j++) {
      const r = ray(i, j);
      const h = surf.cast(r.o, r.d);
      if (!h) {
        miss++;
        col.push(-1);
        continue;
      }
      part.set(colour?.(i, j) ?? base);
      col.push(part.vertex(h.p.x + h.n.x * offset, h.p.y + h.n.y * offset, h.p.z + h.n.z * offset, h.n.x, h.n.y, h.n.z, i / nu, j / nv));
    }
    ids.push(col);
  }
  part.set(base);
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      orientTri(part, ids[i][j], ids[i + 1][j], ids[i + 1][j + 1]);
      orientTri(part, ids[i][j], ids[i + 1][j + 1], ids[i][j + 1]);
    }
  return miss;
}

/** Adds triangle x-y-z facing along the vertex normal of x (skips missing / degenerate ones). */
function orientTri(part: Part, x: number, y: number, z: number) {
  if (x < 0 || y < 0 || z < 0) return;
  const P = part.pos;
  const ax = P[y * 3] - P[x * 3];
  const ay = P[y * 3 + 1] - P[x * 3 + 1];
  const az = P[y * 3 + 2] - P[x * 3 + 2];
  const bx = P[z * 3] - P[x * 3];
  const by = P[z * 3 + 1] - P[x * 3 + 1];
  const bz = P[z * 3 + 2] - P[x * 3 + 2];
  const nx = ay * bz - az * by;
  const ny = az * bx - ax * bz;
  const nz = ax * by - ay * bx;
  if (nx * nx + ny * ny + nz * nz < 1e-14) return;
  const N = part.nrm;
  if (nx * N[x * 3] + ny * N[x * 3 + 1] + nz * N[x * 3 + 2] >= 0) part.tri(x, y, z);
  else part.tri(x, z, y);
}

/** Flat convex polygon (fan) with a flat normal facing along `hint`. */
export function facet(part: Part, pts: V3[], hint: V3) {
  const n = v3()
    .subVectors(pts[1], pts[0])
    .cross(v3().subVectors(pts[2], pts[0]));
  if (n.lengthSq() < 1e-16) return;
  n.normalize();
  const rev = n.dot(hint) < 0;
  if (rev) n.negate();
  const ids = pts.map((p) => part.vertex(p.x, p.y, p.z, n.x, n.y, n.z));
  for (let i = 1; i < ids.length - 1; i++) {
    if (rev) part.tri(ids[0], ids[i + 1], ids[i]);
    else part.tri(ids[0], ids[i], ids[i + 1]);
  }
}

/** Flat polygon decal: 2D points mapped to rays; triangulated in 2D, vertices draped onto the surface. */
export function polyDecal(part: Part, surf: Surface, pts: [number, number][], ray: (a: number, b: number) => Ray, offset: number) {
  const contour = pts.map(([a, b]) => new THREE.Vector2(a, b));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const ids = contour.map((q) => {
    const r = ray(q.x, q.y);
    const h = surf.cast(r.o, r.d);
    if (!h) return -1;
    return part.vertex(h.p.x + h.n.x * offset, h.p.y + h.n.y * offset, h.p.z + h.n.z * offset, h.n.x, h.n.y, h.n.z, q.x, q.y);
  });
  for (const [a, b, c] of tris) orientTri(part, ids[a], ids[b], ids[c]);
}

/** Offsets a closed 2D polygon outwards by d (mitred, clamped); either orientation. */
export function offsetPoly(pts: [number, number][], d: number): [number, number][] {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % n];
    area += x0 * y1 - x1 * y0;
  }
  const s = area > 0 ? 1 : -1;
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const [px, py] = pts[(i - 1 + n) % n];
    const [x, y] = pts[i];
    const [nx, ny] = pts[(i + 1) % n];
    // outward edge normals (for a counter-clockwise polygon: (dy, -dx))
    let ax = y - py;
    let ay = -(x - px);
    let la = Math.hypot(ax, ay) || 1;
    ax = (ax / la) * s;
    ay = (ay / la) * s;
    let bx = ny - y;
    let by = -(nx - x);
    la = Math.hypot(bx, by) || 1;
    bx = (bx / la) * s;
    by = (by / la) * s;
    let mx = ax + bx;
    let my = ay + by;
    const lm = Math.hypot(mx, my) || 1;
    mx /= lm;
    my /= lm;
    const cos = Math.max(0.35, mx * ax + my * ay);
    out.push([x + (mx * d) / cos, y + (my * d) / cos]);
  }
  return out;
}

/* ---------------- curves ---------------- */

/**
 * Monotone cubic (Fritsch-Carlson) through points sorted by x; optional fixed slopes.
 * Constant outside the range.
 */
export function curve(points: [number, number][], slopes?: (number | undefined)[]): (x: number) => number {
  const n = points.length;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (i === 0) m[i] = d[0] ?? 0;
    else if (i === n - 1) m[i] = d[n - 2] ?? 0;
    else m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  if (slopes) slopes.forEach((s, i) => s !== undefined && (m[i] = s));
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] > x) hi = mid;
      else lo = mid;
    }
    const h = xs[hi] - xs[lo];
    const t = (x - xs[lo]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[lo] + (t3 - 2 * t2 + t) * h * m[lo] + (-2 * t3 + 3 * t2) * ys[hi] + (t3 - t2) * h * m[hi];
  };
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/* ---------------- primitives ---------------- */

/** Lathe around the Z axis (profile points [radius, z], ordered so that the surface faces outwards) placed by m. */
export function latheZ(part: Part, profile: [number, number][], segs: number, m: THREE.Matrix4, phiStart = 0, phiLength = Math.PI * 2) {
  const pts = profile.map(([r, z]) => new THREE.Vector2(Math.max(r, 1e-4), z));
  const g = new THREE.LatheGeometry(pts, segs, phiStart, phiLength);
  // the lathe turns around Y: map its Y onto Z
  return part.add(g, m.clone().multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
}

/** Tube through points (the radius may vary along the path); ends optionally capped. */
export function tube(part: Part, path: V3[], radius: number | ((t: number) => number), radial = 8, caps = true) {
  const n = path.length;
  const rad = typeof radius === 'number' ? () => radius : radius;
  const tangents: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(n - 1, i + 1)];
    tangents.push(v3().subVectors(b, a).normalize());
  }
  // parallel transport frame
  const nrm = v3(0, 1, 0);
  if (Math.abs(nrm.dot(tangents[0])) > 0.9) nrm.set(1, 0, 0);
  const rows: V3[][] = [];
  const normals: V3[][] = [];
  for (let i = 0; i < n; i++) {
    const t = tangents[i];
    nrm.sub(t.clone().multiplyScalar(nrm.dot(t))).normalize();
    const bin = v3().crossVectors(t, nrm);
    const r = rad(n > 1 ? i / (n - 1) : 0);
    const row: V3[] = [];
    const nr: V3[] = [];
    for (let k = 0; k < radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const dir = nrm.clone().multiplyScalar(Math.cos(a)).addScaledVector(bin, Math.sin(a));
      row.push(path[i].clone().addScaledVector(dir, r));
      nr.push(dir);
    }
    rows.push(row);
    normals.push(nr);
  }
  const ids: number[][] = rows.map((row, i) => row.map((p, k) => part.vertex(p.x, p.y, p.z, normals[i][k].x, normals[i][k].y, normals[i][k].z, k / radial, i / (n - 1))));
  for (let i = 0; i < n - 1; i++)
    for (let k = 0; k < radial; k++) {
      const k1 = (k + 1) % radial;
      part.quad(ids[i][k], ids[i][k1], ids[i + 1][k1], ids[i + 1][k]);
    }
  if (caps)
    for (const [i, s] of [
      [0, -1],
      [n - 1, 1],
    ]) {
      const t = tangents[i].clone().multiplyScalar(s);
      const c = part.vertex(path[i].x, path[i].y, path[i].z, t.x, t.y, t.z);
      const ring = rows[i].map((p) => part.vertex(p.x, p.y, p.z, t.x, t.y, t.z));
      for (let k = 0; k < radial; k++) {
        const k1 = (k + 1) % radial;
        if (s < 0) part.tri(c, ring[k1], ring[k]);
        else part.tri(c, ring[k], ring[k1]);
      }
    }
  return part;
}

/** Capsule-like limb from a to b (radii r0 at a, r1 at b) with rounded ends. */
export function limb(part: Part, a: V3, b: V3, r0: number, r1: number, radial = 8, rings = 2) {
  const dir = v3().subVectors(b, a).normalize();
  const path: V3[] = [];
  const radii: number[] = [];
  for (let k = rings; k >= 1; k--) {
    const ang = (k / (rings + 0.5)) * (Math.PI / 2);
    path.push(a.clone().addScaledVector(dir, -Math.sin(ang) * r0));
    radii.push(Math.cos(ang) * r0);
  }
  path.push(a.clone());
  radii.push(r0);
  path.push(b.clone());
  radii.push(r1);
  for (let k = 1; k <= rings; k++) {
    const ang = (k / (rings + 0.5)) * (Math.PI / 2);
    path.push(b.clone().addScaledVector(dir, Math.sin(ang) * r1));
    radii.push(Math.cos(ang) * r1);
  }
  const n = path.length;
  return tube(part, path, (t) => radii[Math.round(t * (n - 1))], radial, true);
}

/**
 * Rounded box: rounded-rectangle sections in YZ lofted along X with rounded ends.
 * size = full lengths, r = corner radius, m = placement.
 */
export function roundBox(part: Part, size: [number, number, number], r: number, m: THREE.Matrix4, segs = 2) {
  const [lx, ly, lz] = size;
  const rr = Math.max(1e-4, Math.min(r, ly / 2, lz / 2, lx / 2));
  const sec = (hy: number, hz: number, rad: number) => {
    const pts: [number, number][] = [];
    const corner = (cy: number, cz: number, a0: number) => {
      for (let s = 0; s <= segs; s++) {
        const a = a0 + (s / segs) * (Math.PI / 2);
        pts.push([cy + Math.sin(a) * rad, cz + Math.cos(a) * rad]);
      }
    };
    corner(-hy + rad, hz - rad, -Math.PI / 2);
    corner(hy - rad, hz - rad, 0);
    corner(hy - rad, -hz + rad, Math.PI / 2);
    corner(-hy + rad, -hz + rad, Math.PI);
    return pts;
  };
  const xs: [number, number][] = [];
  for (let s = segs; s >= 0; s--) {
    const a = (s / segs) * (Math.PI / 2);
    xs.push([-lx / 2 + rr - rr * Math.sin(a), rr * (1 - Math.cos(a))]);
  }
  for (let s = 0; s <= segs; s++) {
    const a = (s / segs) * (Math.PI / 2);
    xs.push([lx / 2 - rr + rr * Math.sin(a), rr * (1 - Math.cos(a))]);
  }
  const rows: V3[][] = xs.map(([x, k]) => {
    const hy = Math.max(1e-4, ly / 2 - k);
    const hz = Math.max(1e-4, lz / 2 - k);
    return sec(hy, hz, Math.max(1e-5, Math.min(rr - k, hy, hz))).map(([y, z]) => v3(x, y, z).applyMatrix4(m));
  });
  const n = rows[0].length;
  const c0 = v3(-lx / 2, 0, 0).applyMatrix4(m);
  const c1 = v3(lx / 2, 0, 0).applyMatrix4(m);
  rows.unshift(new Array(n).fill(0).map(() => c0.clone()));
  rows.push(new Array(n).fill(0).map(() => c1.clone()));
  grid(rows, () => ({ part, f: null }), { wrap: true, crease: 50, flip: m.determinant() < 0 });
  return part;
}

/** Plain box (12 triangles) placed by m. */
export function box(part: Part, size: [number, number, number], m: THREE.Matrix4) {
  return part.add(new THREE.BoxGeometry(size[0], size[1], size[2]), m);
}

/**
 * Ellipsoid (radii) placed by m; thetaLength < PI cuts it (PI / 2 = upper half). Sphere angles as in
 * three.js: phi around Y (phi = PI points to +X), theta from +Y down.
 */
export function ellipsoid(part: Part, radii: [number, number, number], m: THREE.Matrix4, w = 12, h = 8, thetaLength = Math.PI, thetaStart = 0, phiStart = 0, phiLength = Math.PI * 2) {
  const g = new THREE.SphereGeometry(1, w, h, phiStart, phiLength, thetaStart, thetaLength);
  g.scale(radii[0], radii[1], radii[2]);
  return part.add(g, m);
}

/** Superellipse point: exponent 2 = ellipse, larger = boxier. */
export const sup = (t: number, n: number) => Math.sign(t) * Math.abs(t) ** (2 / n);

/**
 * Closed loft along +X: sections are superellipses in YZ centred at (yc, 0) with half height a and
 * half width b; both ends closed.
 */
export function loftX(part: Part, st: { x: number; yc: number; a: number; b: number; n?: number }[], segs: number, opts: { crease?: number } = {}) {
  const rows: V3[][] = [];
  const ring = (s: (typeof st)[number]) => {
    const row: V3[] = [];
    for (let i = 0; i < segs; i++) {
      const t = (i / segs) * Math.PI * 2;
      row.push(v3(s.x, s.yc + s.a * sup(Math.sin(t), s.n ?? 4), s.b * sup(Math.cos(t), s.n ?? 4)));
    }
    return row;
  };
  const first = st[0];
  const last = st[st.length - 1];
  rows.push(new Array(segs).fill(0).map(() => v3(first.x, first.yc, 0)));
  for (const s of st) rows.push(ring(s));
  rows.push(new Array(segs).fill(0).map(() => v3(last.x, last.yc, 0)));
  grid(rows, () => ({ part, f: null }), { wrap: true, crease: opts.crease ?? 60 });
}

/**
 * Closed loft along +Y: sections are superellipses in XZ centred at (xc, 0) with half depth a (X) and
 * half width b (Z); both ends closed. Optional surface for draping.
 */
export function loftY(part: Part, st: { y: number; xc: number; a: number; b: number; n?: number; bulge?: number }[], segs: number, surface?: Surface) {
  const rows: V3[][] = [];
  const ring = (s: (typeof st)[number]) => {
    const row: V3[] = [];
    for (let i = 0; i < segs; i++) {
      const t = (i / segs) * Math.PI * 2;
      const c = Math.cos(t);
      const zz = sup(Math.sin(t), s.n ?? 4);
      // optional forward bulge of the front face (convex leg shield)
      const bx = c > 0 ? (s.bulge ?? 0) * (1 - zz * zz) : 0;
      row.push(v3(s.xc + s.a * sup(c, s.n ?? 4) + bx, s.y, s.b * zz));
    }
    return row;
  };
  const first = st[0];
  const last = st[st.length - 1];
  rows.push(new Array(segs).fill(0).map(() => v3(first.xc, first.y, 0)));
  for (const s of st) rows.push(ring(s));
  rows.push(new Array(segs).fill(0).map(() => v3(last.xc, last.y, 0)));
  grid(rows, () => ({ part, f: null }), { wrap: true, crease: 60, surface });
}

export const mat = {
  at(x: number, y: number, z: number) {
    return new THREE.Matrix4().makeTranslation(x, y, z);
  },
  /** translation, rotation (Euler XYZ) and scale */
  trs(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    return new THREE.Matrix4().compose(v3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), v3(sx, sy, sz));
  },
  /** m followed by the mirror z -> -z */
  mirrorZ(m: THREE.Matrix4) {
    return new THREE.Matrix4().makeScale(1, 1, -1).multiply(m);
  },
};
