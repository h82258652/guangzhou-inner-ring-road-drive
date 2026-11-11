/**
 * Car add-ons: mirrors, door handles, exhaust tips, roof rails, the taxi roof
 * sign, spoilers and the city-bus specifics (doors, window band, destination
 * display, roof pods, rear grille, mirrors on arms).
 */
import * as THREE from 'three';
import { F, type CarDesign } from './CarDesign';
import { ghKey, hullKey } from './CarBody';
import { box, drape, facet, grid, lerp, mat, Part, polyDecal, roundBox, Surface, tube, type Ray } from './Kit';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const axisRay = (x: number, y: number, z: number, dx: number, dy: number, dz: number): Ray => ({ o: v3(x - dx * 4, y - dy * 4, z - dz * 4), d: v3(dx, dy, dz) });

/** Door mirrors (housing in paint or black, mirror glass, side repeater). */
export function mirrors(D: CarDesign, near: boolean, hull: Surface, gh: Surface, body: Part, trim: Part, ind: Part) {
  if (D.bus) return busMirrors(D, near, trim);
  for (const s of [1, -1]) {
    const x = D.mirror.x;
    const y = D.mirror.y;
    const hit = gh.cast(v3(x, y, s * 4), v3(0, 0, -s)) ?? hull.cast(v3(x, y, s * 4), v3(0, 0, -s));
    const zb = hit ? Math.abs(hit.p.z) : D.Wc - 0.1;
    const zc = zb + 0.12;
    const housing = D.mirror.black ? trim.set(F.black) : body;
    if (!near) {
      box(housing, [0.1, 0.11, 0.2], mat.at(x - 0.02, y + 0.06, s * zc));
      continue;
    }
    roundBox(housing, [0.11, 0.115, 0.205], 0.045, mat.at(x - 0.02, y + 0.06, s * zc), 2);
    trim.set(F.black);
    box(trim, [0.07, 0.035, 0.1], mat.at(x - 0.0, y + 0.02, s * (zb + 0.04)));
    // mirror glass facing backwards
    trim.set(F.mirror);
    const xb = x - 0.02 - 0.0555;
    facet(trim, [v3(xb, y + 0.02, s * (zc - 0.085)), v3(xb, y + 0.02, s * (zc + 0.085)), v3(xb, y + 0.1, s * (zc + 0.085)), v3(xb, y + 0.1, s * (zc - 0.085))], v3(-1, 0, 0));
    // side repeater on the outer front edge
    ind.set(null, s);
    const xf = x - 0.02 + 0.0485;
    facet(ind, [v3(xf, y + 0.022, s * (zc + 0.03)), v3(xf, y + 0.022, s * (zc + 0.1)), v3(xf - 0.02, y + 0.03, s * (zc + 0.104)), v3(xf - 0.02, y + 0.03, s * (zc + 0.03))], v3(0.6, -0.2, s * 0.8));
  }
}

function busMirrors(D: CarDesign, near: boolean, trim: Part) {
  trim.set(F.black);
  for (const s of [1, -1]) {
    const a = v3(D.L2 - 0.12, D.H - 0.35, s * (D.W2 - 0.08));
    const b = v3(D.L2 - 0.02, D.H - 0.55, s * (D.W2 + 0.12));
    const c = v3(D.L2 - 0.04, D.mirror.y + 0.25, s * (D.W2 + 0.16));
    tube(trim, [a, b, c], 0.022, near ? 6 : 3, false);
    if (near) roundBox(trim, [0.06, 0.34, 0.17], 0.03, mat.at(c.x - 0.02, D.mirror.y, s * (D.W2 + 0.16)), 1);
    else box(trim, [0.06, 0.34, 0.17], mat.at(c.x - 0.02, D.mirror.y, s * (D.W2 + 0.16)));
    if (near) {
      trim.set(F.mirror);
      const xb = c.x - 0.051;
      facet(trim, [v3(xb, D.mirror.y - 0.15, s * (D.W2 + 0.09)), v3(xb, D.mirror.y - 0.15, s * (D.W2 + 0.23)), v3(xb, D.mirror.y + 0.15, s * (D.W2 + 0.23)), v3(xb, D.mirror.y + 0.15, s * (D.W2 + 0.09))], v3(-1, 0, 0));
      trim.set(F.black);
    }
  }
}

export function handles(D: CarDesign, hull: Surface, trim: Part) {
  for (const s of [1, -1])
    for (const x of D.handles) {
      const y = hullKey(D, x).ye - 0.085;
      const hit = hull.cast(v3(x, y, s * 4), v3(0, 0, -s));
      if (!hit) continue;
      trim.set(D.handleChrome ? F.chrome : F.black);
      box(trim, [0.15, 0.026, 0.03], mat.at(x, y, hit.p.z + s * 0.004));
    }
}

/** Exhaust tips under the rear bumper; returns the tip ends (flame anchors). */
export function exhausts(D: CarDesign, near: boolean, hull: Surface, trim: Part): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const y = D.bot(-D.L2) + 0.06;
  for (const z of D.exhausts) {
    const hit = hull.cast(v3(-D.L2 - 2, y, z), v3(1, 0, 0));
    const x = (hit ? hit.p.x : -D.L2) + 0.04;
    const tip = v3(x - 0.062, y, z);
    out.push(tip);
    if (!near) continue;
    trim.set(F.chrome);
    tube(trim, [v3(x, y, z), tip], 0.034, 10, false);
    trim.set(F.under);
    facet(
      trim,
      Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2;
        return v3(tip.x + 0.008, y + Math.cos(a) * 0.028, z + Math.sin(a) * 0.028);
      }),
      v3(-1, 0, 0),
    );
  }
  return out;
}

/** Roof rails along the roof edges (SUV). */
export function roofRails(D: CarDesign, near: boolean, trim: Part) {
  const x0 = D.roofF - 0.12;
  const x1 = D.roofR + 0.14;
  const n = near ? 8 : 2;
  trim.set(F.rail);
  for (const s of [1, -1]) {
    const roofAt = (x: number, k: number) => {
      const g = ghKey(D, x);
      return g.yc - g.crownR * k * k;
    };
    const path: THREE.Vector3[] = [];
    for (let i = 0; i <= n; i++) {
      const x = lerp(x1, x0, i / n);
      const g = ghKey(D, x);
      const z = g.z4 * 0.8;
      path.push(v3(x, roofAt(x, 0.8) + 0.045, s * z));
    }
    tube(trim, path, 0.017, near ? 6 : 3, true);
    if (near)
      for (const t of [0.04, 0.5, 0.96]) {
        const x = lerp(x1, x0, t);
        const g = ghKey(D, x);
        box(trim, [0.07, 0.05, 0.035], mat.at(x, roofAt(x, 0.8) + 0.02, s * g.z4 * 0.8));
      }
  }
}

/* "TAXI" in a 3x5 pixel font */
const GLYPHS: Record<string, string[]> = {
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
};

/** Guangzhou taxi roof light: a white lightbox with TAXI on both faces. */
export function taxiSign(D: CarDesign, near: boolean, trim: Part) {
  const xc = (D.roofF + D.roofR) / 2 + 0.02;
  const y0 = D.roof(xc) - 0.004;
  const h = 0.19;
  const lx = 0.24;
  const lz = 0.7;
  trim.set(F.black);
  roundBox(trim, [lx + 0.02, 0.03, lz + 0.02], 0.01, mat.at(xc, y0 + 0.015, 0), 1);
  trim.set(F.signWhite);
  // trapezoid prism: faces lean inwards towards the top
  const shape = new THREE.Shape();
  shape.moveTo(-lx / 2, 0);
  shape.lineTo(lx / 2, 0);
  shape.lineTo(lx / 2 - 0.035, h);
  shape.lineTo(-lx / 2 + 0.035, h);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: lz, bevelEnabled: near, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -lz / 2);
  trim.add(g, mat.at(xc, y0 + 0.03, 0));
  if (!near) return;
  // letters on the front and back faces
  trim.set(F.signBlue);
  const word = 'TAXI';
  const px = 0.032;
  const width = word.length * 4 * px - px;
  for (const dir of [1, -1]) {
    for (let k = 0; k < word.length; k++) {
      const gl = GLYPHS[word[k]];
      for (let r = 0; r < 5; r++)
        for (let c = 0; c < 3; c++) {
          if (gl[r][c] !== '#') continue;
          // u along the face, left to right for the viewer
          const u = -width / 2 + (k * 4 + c) * px;
          const yy = y0 + 0.03 + h * 0.18 + (4 - r) * px * 0.75;
          const t = (yy - (y0 + 0.03)) / h;
          const xFace = xc + dir * (lx / 2 + 0.0085 - 0.035 * t + 0.004);
          const z0 = dir > 0 ? -u : u;
          const z1 = dir > 0 ? -(u + px * 0.92) : u + px * 0.92;
          const ya = yy;
          const yb = yy + px * 0.7;
          const lean = 0.035 / h;
          facet(trim, [v3(xFace, ya, z0), v3(xFace, ya, z1), v3(xFace - dir * lean * (yb - ya), yb, z1), v3(xFace - dir * lean * (yb - ya), yb, z0)], v3(dir, lean, 0));
        }
    }
  }
}

/**
 * A wing across the car following the transverse crown: profile [x, y] points (closed, ordered
 * back-top, front-top, front-bottom, back-bottom), y dropping by crown * (z / zw)^2 towards the sides.
 */
function wing(part: Part, profile: [number, number][], hw: number, zw: number, crown: number, nz: number) {
  const rows: THREE.Vector3[][] = [];
  const cx = profile.reduce((a, p) => a + p[0], 0) / profile.length;
  const cy = profile.reduce((a, p) => a + p[1], 0) / profile.length;
  const drop = (z: number) => crown * (z / zw) ** 2;
  rows.push(profile.map(() => v3(cx, cy - drop(hw), -hw)));
  for (let i = 0; i <= nz; i++) {
    const z = lerp(-hw, hw, i / nz);
    rows.push(profile.map(([x, y]) => v3(x, y - drop(z), z)));
  }
  rows.push(profile.map(() => v3(cx, cy - drop(hw), hw)));
  // rows run along +Z: the profile order above faces outwards
  const P = rows.map((r) => r.map((p) => v3(p.z, p.y, -p.x)));
  // build in a rotated frame (rows along +X) and rotate back: (x, y, z) -> (-z, y, x)
  const tmp = new Part('wing');
  grid(P, () => ({ part: tmp, f: null }), { wrap: true, crease: 50 });
  part.merge(tmp, new THREE.Matrix4().makeRotationY(-Math.PI / 2));
}

export function spoiler(D: CarDesign, near: boolean, body: Part) {
  const nz = near ? 6 : 2;
  if (D.spoiler === 'lip') {
    const x0 = -D.L2 + 0.2;
    const x1 = -D.L2 + 0.075;
    const k0 = hullKey(D, x0);
    const k1 = hullKey(D, x1);
    wing(body, [
      [x1, k1.yt + 0.022],
      [x0, k0.yt + 0.003],
      [x0, k0.yt - 0.01],
      [x1, k1.yt - 0.01],
    ], k1.zt - 0.08, k1.zt, k1.crown, nz);
  } else if (D.spoiler === 'roof') {
    const xa = D.roofR + 0.1;
    const xb = D.roofR - 0.13;
    const g = ghKey(D, D.roofR);
    const y = D.roof(xa);
    wing(body, [
      [xb, y - 0.006],
      [xa, y + 0.004],
      [xa, y - 0.02],
      [xb, y - 0.022],
    ], g.z4 - 0.02, g.z4, g.crownR, nz);
  }
}

/* ---------------- city bus ---------------- */

export function busDetails(D: CarDesign, near: boolean, hull: Surface, gh: Surface, trim: Part) {
  const all = new Surface().addFrom(hull, gh);
  const front = D.L2 - 0.55;
  const rear = -D.L2 + 0.4;
  const doors: [number, number][] = [
    [D.axles[0] + D.arch + 0.25, D.axles[0] + D.arch + 1.3],
    [-0.6, 0.6],
  ];
  // window band with panes split by thin pillars; doors on the right (kerb) side
  for (const s of [1, -1]) {
    const ray = (x: number, y: number): Ray => ({ o: v3(x, y, s * 4), d: v3(0, 0, -s) });
    const segs: [number, number][] = [];
    let x = rear;
    const cuts = s > 0 ? doors : [];
    const ranges: [number, number][] = [];
    for (const c of cuts) {
      ranges.push([x, c[0] - 0.08]);
      x = c[1] + 0.08;
    }
    ranges.push([x, front]);
    for (const [a, b] of ranges) {
      if (b - a < 0.3) continue;
      const n = Math.max(1, Math.round((b - a) / 1.3));
      for (let k = 0; k < n; k++) segs.push([lerp(a, b, k / n), lerp(a, b, (k + 1) / n)]);
    }
    const yB = (xx: number) => ghKey(D, xx).yB + 0.03;
    const yT = (xx: number) => ghKey(D, xx).yS - 0.03;
    trim.set(F.black);
    for (const [a, b] of ranges) if (b - a >= 0.3) polyDecal(trim, gh, [[a - 0.04, yB(a) - 0.03], [b + 0.04, yB(b) - 0.03], [b + 0.04, yT(b) + 0.04], [a - 0.04, yT(a) + 0.04]], ray, 0.003);
    if (near) {
      trim.set(F.glass);
      for (const [a, b] of segs) polyDecal(trim, gh, [[a + 0.025, yB(a)], [b - 0.025, yB(b)], [b - 0.025, yT(b)], [a + 0.025, yT(a)]], ray, 0.005);
    }
    for (const [a, b] of cuts) {
      const y0 = D.bot(a) + 0.1;
      const y1 = ghKey(D, a).yS - 0.05;
      trim.set(F.black);
      polyDecal(trim, all, [[a, y0], [b, y0], [b, y1], [a, y1]], ray, 0.003);
      if (!near) continue;
      trim.set(F.glass);
      const m = (a + b) / 2;
      for (const [p, q] of [
        [a + 0.05, m - 0.025],
        [m + 0.025, b - 0.05],
      ])
        polyDecal(trim, all, [[p, y0 + 0.1], [q, y0 + 0.1], [q, y1 - 0.06], [p, y1 - 0.06]], ray, 0.005);
    }
  }
  // destination display above the windscreen
  trim.set(F.led);
  const yd = D.H - 0.27;
  drape(trim, gh, near ? 6 : 1, 1, (i, j) => axisRay(D.L2 + 1, yd + j * 0.13, lerp(-0.72, 0.72, i / (near ? 6 : 1)), -1, 0, 0), near ? 0.006 : 0.01, near ? (i) => (i % 2 ? F.led : F.ledDim) : undefined);
  // roof pods (air conditioning, batteries)
  trim.set(F.greyRoof);
  const roofY = D.roof(0);
  if (near) {
    roundBox(trim, [3.0, 0.15, 1.65], 0.07, mat.at(1.6, roofY + 0.055, 0), 1);
    roundBox(trim, [2.4, 0.12, 1.5], 0.06, mat.at(-3.4, roofY + 0.04, 0), 1);
  } else {
    box(trim, [3.0, 0.15, 1.65], mat.at(1.6, roofY + 0.055, 0));
    box(trim, [2.4, 0.12, 1.5], mat.at(-3.4, roofY + 0.04, 0));
  }
  if (!near) return;
  // rear: window and grille
  trim.set(F.glass);
  const yr = D.H - 0.75;
  drape(trim, gh, 2, 1, (i, j) => axisRay(-D.L2 - 1, yr + j * 0.4, lerp(-0.8, 0.8, i / 2), 1, 0, 0), 0.006);
  trim.set(F.mesh);
  drape(trim, hull, 4, 6, (i, j) => axisRay(-D.L2 - 1, 0.62 + j * 0.06, lerp(-0.85, 0.85, i / 4), 1, 0, 0), 0.004, (_i, j) => (j % 2 ? F.mesh : F.plastic));
}
