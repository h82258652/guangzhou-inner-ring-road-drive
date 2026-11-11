/**
 * Draped car details: light clusters wrapped round the corners (with DRL / LED
 * lines baked into the lens intensity), indicators, grille, intakes, plates,
 * side windows with black surrounds, pillars and shut lines.
 */
import * as THREE from 'three';
import { F, LF, type CarDesign, type LightSpec, type WinSpec } from './CarDesign';
import { endF, endR, ghKey, hullKey } from './CarBody';
import { drape, lerp, offsetPoly, Part, polyDecal, smooth, Surface, type Finish, type Ray } from './Kit';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Ray towards the body from outside, around the vertical axis inside a rounded corner. */
function cornerRay(D: CarDesign, front: boolean, side: number, phi: number, y: number): Ray {
  const rc = front ? D.rcF : D.rcR;
  const ax = front ? endF(D) - rc : endR(D) + rc;
  const az = (D.Wc - rc) * side;
  const dx = Math.cos(phi) * (front ? 1 : -1);
  const dz = Math.sin(phi) * side;
  return { o: v3(ax + dx * 4, y, az + dz * 4), d: v3(-dx, 0, -dz) };
}

const axisRay = (x: number, y: number, z: number, dx: number, dy: number, dz: number): Ray => ({ o: v3(x - dx * 4, y - dy * 4, z - dz * 4), d: v3(dx, dy, dz) });

export function lightPhiIn(D: CarDesign, front: boolean, L: LightSpec) {
  const rc = front ? D.rcF : D.rcR;
  return Math.atan2(L.zIn - (D.Wc - rc), rc);
}

interface Row {
  v: number;
  f: Finish;
}

/** A band of a light cluster between angles phi0..phi1 (cluster-relative rows v in 0..1). */
function lightBand(part: Part, surf: Surface, D: CarDesign, front: boolean, side: number, L: LightSpec, phi0: number, phi1: number, nu: number, rows: Row[], offset: number, vRange: [number, number] = [0, 1]) {
  const pIn = lightPhiIn(D, front, L);
  const yAt = (phi: number, v: number) => {
    const t = smooth(0, 1, (phi - pIn) / (L.phiOut - pIn));
    const y0 = lerp(L.yIn[0], L.yOut[0], t);
    const y1 = lerp(L.yIn[1], L.yOut[1], t);
    return lerp(y0, y1, lerp(vRange[0], vRange[1], v));
  };
  drape(
    part,
    surf,
    nu,
    rows.length - 1,
    (i, j) => {
      const phi = lerp(phi0, phi1, i / nu);
      return cornerRay(D, front, side, phi, yAt(phi, rows[j].v));
    },
    offset,
    (_i, j) => rows[j].f,
  );
  return yAt;
}

const crisp = (bands: [number, number, Finish][]): Row[] => {
  const rows: Row[] = [];
  for (const [v0, v1, f] of bands) rows.push({ v: v0, f }, { v: v1, f });
  return rows;
};

export function lights(D: CarDesign, near: boolean, hull: Surface, gh: Surface, head: Part, tail: Part, ind: Part, trim: Part) {
  for (const s of [1, -1]) {
    /* front */
    const H = D.head;
    const pIn = lightPhiIn(D, true, H);
    const pSplit = H.phiOut - (D.bus ? 0.18 : 0.24);
    if (near) {
      head.set(LF.housing);
      const drl: [number, number, Finish][] =
        H.line === 'top'
          ? [
              [0, 0.66, LF.housing],
              [0.66, 0.68, LF.inner],
              [0.74, 1, LF.drl],
            ]
          : [
              [0, 0.26, LF.drl],
              [0.32, 1, LF.housing],
            ];
      lightBand(head, hull, D, true, s, H, pIn, pSplit, 9, crisp(drl), 0.004);
      // projector lenses
      for (const t of D.bus ? [0.3, 0.55] : [0.22, 0.48]) {
        const phiC = lerp(pIn, pSplit, t);
        const yc = lerp(lerp(H.yIn[0], H.yOut[0], t), lerp(H.yIn[1], H.yOut[1], t), H.line === 'top' ? 0.36 : 0.62);
        const r = Math.min(0.03, (H.yIn[1] - H.yIn[0]) * 0.32) * (D.bus ? 1.6 : 1);
        const rc = D.rcF;
        const scale = (Math.cos(phiC) ** 2) / rc;
        head.set(LF.lamp);
        drape(head, hull, 10, 1, (i, j) => {
          const a = (i / 10) * Math.PI * 2;
          const rr = j * r;
          return cornerRay(D, true, s, phiC + Math.cos(a) * rr * scale, yc + Math.sin(a) * rr);
        }, 0.0055);
      }
      ind.set(null, s);
      lightBand(ind, hull, D, true, s, H, pSplit, H.phiOut, 3, [{ v: 0, f: LF.drl }, { v: 1, f: LF.drl }], 0.004);
    } else {
      head.set(LF.lamp);
      lightBand(head, hull, D, true, s, H, pIn, pSplit, 2, [{ v: 0, f: LF.lamp }, { v: 1, f: LF.lamp }], 0.008);
      ind.set(null, s);
      lightBand(ind, hull, D, true, s, H, pSplit, H.phiOut, 1, [{ v: 0, f: LF.drl }, { v: 1, f: LF.drl }], 0.008);
    }

    /* rear */
    const T = D.tail;
    const tIn = lightPhiIn(D, false, T);
    if (near) {
      tail.set(LF.tailBase);
      lightBand(
        tail,
        hull,
        D,
        false,
        s,
        T,
        tIn,
        T.phiOut,
        9,
        crisp([
          [0, 0.34, LF.tailBase],
          [0.4, 0.58, LF.tailLed],
          [0.64, 1, LF.tailBase],
        ]),
        0.004,
      );
      // indicator strip and reversing lamp below the cluster
      const gap = D.bus ? 0.3 : 0.075;
      const below: [number, number] = [-gap / (T.yIn[1] - T.yIn[0]), -0.012 / (T.yIn[1] - T.yIn[0])];
      ind.set(null, s);
      lightBand(ind, hull, D, false, s, T, lerp(tIn, T.phiOut, 0.38), lerp(tIn, T.phiOut, 0.97), 4, [{ v: 0, f: LF.drl }, { v: 1, f: LF.drl }], 0.004, below);
      trim.set(F.lens);
      lightBand(trim, hull, D, false, s, T, tIn, lerp(tIn, T.phiOut, 0.34), 3, [{ v: 0, f: F.lens }, { v: 1, f: F.lens }], 0.004, below);
      // red reflector low on the bumper corner
      const ys = hullKey(D, -D.L2).ysill;
      trim.set(F.reflector);
      drape(trim, hull, 3, 1, (i, j) => cornerRay(D, false, s, lerp(0.45, 1.05, i / 3), ys + 0.02 + j * 0.03), 0.004);
    } else {
      tail.set(LF.tailLed);
      lightBand(tail, hull, D, false, s, T, tIn, T.phiOut, 2, [{ v: 0, f: LF.tailBase }, { v: 0.5, f: LF.tailLed }, { v: 1, f: LF.tailBase }], 0.008);
      ind.set(null, s);
      lightBand(ind, hull, D, false, s, T, lerp(tIn, T.phiOut, 0.4), T.phiOut, 1, [{ v: 0, f: LF.drl }, { v: 1, f: LF.drl }], 0.008, [-0.6, -0.15]);
    }
  }
  // full-width rear light bar
  if (D.lightBar !== null) {
    const zb = D.tail.zIn + 0.01;
    tail.set(LF.tailLed);
    drape(tail, hull, near ? 10 : 2, 1, (i, j) => axisRay(-D.L2 - 1, D.lightBar! - 0.011 + j * 0.022, lerp(-zb, zb, i / (near ? 10 : 2)), 1, 0, 0), near ? 0.004 : 0.008);
  }
  // high-mounted brake light at the top of the rear glass
  if (near && !D.bus) {
    const y = D.roof(D.roofR) - 0.07;
    tail.set(LF.tailLed);
    drape(tail, gh, 4, 1, (i, j) => axisRay(-D.L2 - 1, y + j * 0.02, lerp(-0.2, 0.2, i / 4), 1, 0, 0), 0.006);
  }
}

/** Grille, lower intake and bumper surrounds on the front face. */
export function frontFace(D: CarDesign, near: boolean, hull: Surface, trim: Part) {
  const fwd = (y: number, z: number) => axisRay(D.L2 + 1, y, z, -1, 0, 0);
  const I = D.intake;
  if (D.grille) {
    const G = D.grille;
    const zAt = (y: number) => lerp(G.zBot, G.zTop, (y - G.y0) / (G.y1 - G.y0));
    // surround
    trim.set(G.chrome ? F.chrome : F.black);
    drape(trim, hull, near ? 8 : 2, 1, (i, j) => {
      const y = lerp(G.y0 - 0.022, G.y1 + 0.018, j);
      return fwd(y, lerp(-1, 1, i / (near ? 8 : 2)) * (zAt(y) + 0.024));
    }, near ? 0.003 : 0.006);
    if (near) {
      // slats over a dark mesh
      const rows: [number, Finish][] = [];
      const n = G.slats;
      for (let k = 0; k < n; k++) {
        const y0 = lerp(G.y0, G.y1, k / n);
        const y1 = lerp(G.y0, G.y1, (k + 1) / n);
        const h = y1 - y0;
        rows.push([y0, F.mesh], [y0 + h * 0.5, F.mesh], [y0 + h * 0.5, G.chrome ? F.chrome : F.grille], [y1, G.chrome ? F.chrome : F.grille]);
      }
      trim.set(F.mesh);
      drape(trim, hull, 8, rows.length - 1, (i, j) => fwd(rows[j][0], lerp(-1, 1, i / 8) * zAt(rows[j][0])), 0.006, (_i, j) => rows[j][1]);
    }
  }
  // lower intake
  trim.set(F.plastic);
  if (D.lowerBumper === 'paint')
    drape(trim, hull, near ? 8 : 2, 1, (i, j) => fwd(lerp(I.y0 - 0.02, I.y1 + 0.02, j), lerp(-I.z - 0.03, I.z + 0.03, i / (near ? 8 : 2))), near ? 0.003 : 0.006);
  if (near) {
    trim.set(F.mesh);
    drape(trim, hull, 8, 1, (i, j) => fwd(lerp(I.y0, I.y1, j), lerp(-I.z, I.z, i / 8) * (1 - 0.12 * (1 - j))), 0.005);
  }
}

/** Licence plate quad (uv 0..1 reading left to right for a viewer facing it). */
export function plateQuad(b: Part, x: number, y: number, dir: number, w = 0.44, h = 0.14) {
  const z0 = dir > 0 ? w / 2 : -w / 2;
  const z1 = -z0;
  const a = b.vertex(x, y - h / 2, z0, dir, 0, 0, 0, 0);
  const c = b.vertex(x, y - h / 2, z1, dir, 0, 0, 1, 0);
  const d = b.vertex(x, y + h / 2, z1, dir, 0, 0, 1, 1);
  const e = b.vertex(x, y + h / 2, z0, dir, 0, 0, 0, 1);
  b.quad(a, c, d, e);
}

export function plates(D: CarDesign, near: boolean, hull: Surface, plate: Part, trim: Part) {
  for (const [dir, y] of [
    [1, D.plateF],
    [-1, D.plateR],
  ] as [number, number][]) {
    const hit = hull.cast(v3(dir * (D.L2 + 2), y, 0), v3(-dir, 0, 0));
    const x = hit ? hit.p.x : dir * D.L2;
    if (near) {
      // recess / holder behind the plate
      trim.set(F.plastic);
      drape(trim, hull, 4, 1, (i, j) => axisRay(dir * (D.L2 + 1), y - 0.095 + j * 0.19, lerp(-0.27, 0.27, i / 4), -dir, 0, 0), 0.004);
    }
    plateQuad(plate, x + dir * 0.014, y, dir);
  }
}

/* ---------------- side windows ---------------- */

type Poly = [number, number][];

/** Side-view outline of a window between the belt and the roof edge (x0 rear, x1 front). */
export function windowPoly(D: CarDesign, w: WinSpec, m = 0.012): Poly {
  const bot = (x: number) => ghKey(D, x).yB + m;
  const top = (x: number) => ghKey(D, x).yS - m;
  const open = (x: number) => top(x) - bot(x) > 0.015;
  const slant = w.slant ?? 0;
  // the opening closes where the pillar line meets the belt (A pillar / falling roof line)
  let xEnd = w.x1;
  let tapered = false;
  const n = 48;
  let prev = w.x0 + slant;
  for (let i = 1; i <= n; i++) {
    const x = lerp(w.x0 + slant, w.x1, i / n);
    if (!open(x)) {
      let a = prev;
      let b = x;
      for (let k = 0; k < 16; k++) {
        const m2 = (a + b) / 2;
        if (open(m2)) a = m2;
        else b = m2;
      }
      xEnd = a;
      tapered = true;
      break;
    }
    prev = x;
  }
  const pts: Poly = [];
  pts.push([w.x0, bot(w.x0)]);
  const nb = 6;
  for (let i = 1; i <= nb; i++) {
    const x = lerp(w.x0, xEnd, i / nb);
    pts.push([x, bot(x)]);
  }
  if (!tapered) pts.push([xEnd, top(xEnd)]);
  const nt = 14;
  for (let i = nt - 1; i >= 1; i--) {
    const x = lerp(w.x0 + slant, xEnd, i / nt);
    pts.push([x, top(x)]);
  }
  pts.push([w.x0 + slant, top(w.x0 + slant)]);
  return pts;
}

const sideRay = (s: number) => (x: number, y: number): Ray => ({ o: v3(x, y, s * 4), d: v3(0, 0, -s) });

/** Window glass with black (or chrome) surrounds and gloss black pillars, on both sides. */
export function windows(D: CarDesign, gh: Surface, trim: Part) {
  for (const s of [1, -1]) {
    const ray = sideRay(s);
    for (const w of D.windows) {
      const poly = windowPoly(D, w);
      trim.set(D.belt === 'chrome' ? F.chrome : F.black);
      polyDecal(trim, gh, offsetPoly(poly, 0.016), ray, 0.003);
    }
    trim.set(F.black);
    for (const [x0, x1] of D.pillars) {
      const g0 = ghKey(D, x0);
      const g1 = ghKey(D, x1);
      polyDecal(trim, gh, [
        [x0, g0.yB + 0.004],
        [x1, g1.yB + 0.004],
        [x1, g1.yS + g1.pilH * 0.4],
        [x0, g0.yS + g0.pilH * 0.4],
      ], ray, 0.0035);
    }
    trim.set(F.glass);
    for (const w of D.windows) polyDecal(trim, gh, windowPoly(D, w), ray, 0.005);
  }
}

/** Thin dark line along a 2D polyline mapped to rays. */
function line(part: Part, surf: Surface, pts: [number, number][], ray: (a: number, b: number) => Ray, width = 0.005, offset = 0.0025) {
  const n = pts.length;
  part.set(F.gap);
  drape(part, surf, n - 1, 1, (i, j) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    let nx = -(b[1] - a[1]);
    let ny = b[0] - a[0];
    const l = Math.hypot(nx, ny) || 1;
    nx /= l;
    ny /= l;
    const k = (j - 0.5) * width;
    return ray(pts[i][0] + nx * k, pts[i][1] + ny * k);
  }, offset);
}

/** Door, bonnet, boot / tailgate shut lines. */
export function shutLines(D: CarDesign, hull: Surface, trim: Part) {
  const seg = (a: [number, number], b: [number, number], n: number): [number, number][] => {
    const out: [number, number][] = [];
    for (let i = 0; i <= n; i++) out.push([lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)]);
    return out;
  };
  if (D.doors.length) {
    for (const s of [1, -1]) {
      const ray = sideRay(s);
      for (const x of D.doors) {
        const k = hullKey(D, x);
        line(trim, hull, seg([x, k.ysill + 0.012], [x, k.ye - 0.03], 6), ray);
      }
      const x0 = D.doors[0];
      const x1 = D.doors[D.doors.length - 1];
      const pts: [number, number][] = [];
      for (let i = 0; i <= 10; i++) {
        const x = lerp(x1, x0, i / 10);
        pts.push([x, hullKey(D, x).ysill + 0.012]);
      }
      line(trim, hull, pts, ray);
    }
  }
  // bonnet: along both sides from the cowl, across the nose
  const down = (x: number, z: number): Ray => axisRay(x, 6, z, 0, -1, 0);
  const xFront = D.L2 - 0.16;
  const zIn = (x: number) => hullKey(D, x).zt - 0.05;
  for (const s of [1, -1]) {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const x = lerp(D.cowl + 0.03, xFront, i / 8);
      pts.push([x, s * zIn(x)]);
    }
    line(trim, hull, pts, down);
  }
  line(trim, hull, seg([xFront, -zIn(xFront)], [xFront, zIn(xFront)], 10), down);
  // boot lid or tailgate on the rear face
  const back = (z: number, y: number): Ray => axisRay(-D.L2 - 1, y, z, 1, 0, 0);
  const zg = D.Wc - D.rcR + 0.02;
  const yT = D.top(-D.L2) - D.crown - 0.01;
  const y0 = D.plateR - 0.13;
  line(trim, hull, seg([-zg, y0], [zg, y0], 10), back);
  for (const s of [1, -1]) line(trim, hull, seg([s * zg, y0], [s * zg, yT], 4), back);
  if (!D.gate) {
    const xb = D.rearBase - 0.05;
    for (const s of [1, -1]) {
      const pts: [number, number][] = [];
      for (let i = 0; i <= 6; i++) {
        const x = lerp(xb, -D.L2 + 0.06, i / 6);
        pts.push([x, s * Math.min(zIn(x), zg - 0.02)]);
      }
      line(trim, hull, pts, down);
    }
    line(trim, hull, seg([xb, -zIn(xb)], [xb, zIn(xb)], 10), down);
  }
}
