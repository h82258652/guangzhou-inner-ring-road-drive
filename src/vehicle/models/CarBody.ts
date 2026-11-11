/**
 * Car body surfaces: the lower hull (lofted sections with wheel arches and
 * wells, rounded plan-view corners and slightly bulged end faces) and the
 * glasshouse (tumblehome sides, windscreen, roof, rear glass). Both are emitted
 * as mirrored grids and kept as ray surfaces for the draped details.
 */
import * as THREE from 'three';
import { F, type CarDesign } from './CarDesign';
import { grid, lerp, Part, smooth, Surface, type Finish, type V3 } from './Kit';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** x of the last hull stations (the bulged end faces reach +-L2). */
export const endF = (D: CarDesign) => D.L2 - D.bulgeF;
export const endR = (D: CarDesign) => -(D.L2 - D.bulgeR);

/** Plan-view half width at the shoulder (rounded corners at both ends). */
export function planW(D: CarDesign, x: number) {
  const W = D.Wc;
  const f = endF(D) - D.rcF;
  const r = endR(D) + D.rcR;
  if (x > f) {
    const dx = Math.min(D.rcF, x - f);
    return W - D.rcF + Math.sqrt(Math.max(0, D.rcF * D.rcF - dx * dx));
  }
  if (x < r) {
    const dx = Math.min(D.rcR, r - x);
    return W - D.rcR + Math.sqrt(Math.max(0, D.rcR * D.rcR - dx * dx));
  }
  return W;
}

/** Transverse crown of the bonnet / deck, flattening where the plan narrows at the ends. */
export function crownAt(D: CarDesign, x: number) {
  const zt = planW(D, x) - D.inset - 0.03;
  const k = Math.min(1, Math.max(0, zt / (D.Wc - D.inset - 0.03)));
  return D.crown * k * Math.sqrt(k);
}

/** Height of the wheel-arch cut at x (-Infinity outside the arches). */
export function archY(D: CarDesign, x: number) {
  let y = -Infinity;
  for (const xa of D.axles) {
    const dx = Math.abs(x - xa);
    if (dx <= D.arch + 1e-6) y = Math.max(y, D.wr + D.archLift + Math.sqrt(Math.max(0, D.arch * D.arch - dx * dx)));
  }
  return y;
}

/** 0..1 bump around the arches (fender flares). */
function flareAt(D: CarDesign, x: number) {
  let f = 0;
  for (const xa of D.axles) f = Math.max(f, 1 - smooth(D.arch - 0.04, D.arch + 0.16, Math.abs(x - xa)));
  return f;
}

/** Key heights of the hull section at x. */
export function hullKey(D: CarDesign, x: number) {
  const w = planW(D, x);
  const yb = D.bot(x);
  const yt = D.top(x);
  const crown = crownAt(D, x);
  const ye = yt - crown;
  const zt = w - D.inset - 0.03;
  const ysh = Math.min(yt - D.shoulderDrop, ye - 0.06);
  const ysill = Math.max(yb + 0.06, Math.min(yb + D.sillH, ysh - 0.04));
  return { w, yb, yt, ye, zt, ysh, ysill, crown };
}

/** Right half of the hull section at x: points (y, z) from the bottom centre up the side to the top centre. */
export function hullSection(D: CarDesign, x: number, near: boolean): [number, number][] {
  const { w, yb, yt, ye, zt, ysh, ysill, crown } = hullKey(D, x);
  const ya = archY(D, x);
  const fl = D.flare * flareAt(D, x);
  const up = (y: number, min: number) => Math.max(y, min);
  const zw = Math.max(0.02, w - 0.34);
  // under the glasshouse the deck is left open (a narrow lip under the glass): the cabin is seen from the cockpit
  const open = near && !D.bus && x > D.rearBase + 0.02 && x < D.cowl - 0.02;
  if (!near)
    return [
      [yb, 0],
      [yb, zw],
      [up(yb, ya), zw],
      [up(yb + 0.03, ya + 0.02), w - 0.03 + fl * 0.5],
      [up(ysh, ya + 0.06), w + fl * 0.25],
      [ye, zt],
      [yt, 0],
    ];
  return [
    [yb, 0],
    [yb, zw],
    [up(yb, ya), zw],
    [up(yb, ya), w - 0.12],
    [up(yb + 0.025, ya + 0.004), w - 0.045],
    [up(yb + 0.06, ya + 0.016), w - 0.018 + fl * 0.7],
    [up(ysill, ya + 0.04), w - 0.01 + fl],
    [up(ysh, ya + 0.1), w + fl * 0.25],
    [lerp(ysh, ye, 0.55), w - D.inset * 0.45],
    [ye - 0.022, w - D.inset * 0.9],
    [ye, zt],
    open ? [ye - 0.004, zt - 0.025] : [yt - crown * 0.3, zt * 0.55],
    open ? [ye - 0.012, zt - 0.03] : [yt, 0],
  ];
}

/** Section stations along the hull: dense at the rounded ends and around the arches. */
function hullStations(D: CarDesign, near: boolean): number[] {
  const xs: number[] = [];
  const nc = near ? 5 : 2;
  for (let i = nc; i >= 0; i--) xs.push(endR(D) + D.rcR - D.rcR * Math.sin((i / nc) * (Math.PI / 2)));
  for (let i = 0; i <= nc; i++) xs.push(endF(D) - D.rcF + D.rcF * Math.sin((i / nc) * (Math.PI / 2)));
  const na = near ? 9 : 4;
  for (const xa of D.axles) {
    for (let i = 0; i <= na; i++) xs.push(xa + D.arch * Math.cos((i / na) * Math.PI));
    xs.push(xa - D.arch - 0.004, xa + D.arch + 0.004);
  }
  xs.sort((a, b) => a - b);
  const out: number[] = [];
  const step = near ? (D.bus ? 0.9 : 0.24) : D.bus ? 2.5 : 0.8;
  for (const x of xs) {
    const last = out[out.length - 1];
    if (last !== undefined && x - last < 0.0015) continue;
    if (last !== undefined && x - last > step) {
      const n = Math.ceil((x - last) / step);
      for (let k = 1; k < n; k++) out.push(last + ((x - last) * k) / n);
    }
    out.push(x);
  }
  return out;
}

/** Key values of the glasshouse section at x. */
export function ghKey(D: CarDesign, x: number) {
  const w = planW(D, x);
  const zt = w - D.inset - 0.03;
  const crown = crownAt(D, x);
  const ye = D.top(x) - crown;
  const yc = Math.max(D.roof(x), D.top(x) - 0.004);
  const crownR = lerp(crown, D.roofCrown, smooth(0, 0.2, yc - ye));
  const ya = Math.max(ye, yc - crownR);
  const hA = ya - ye;
  const beltH = Math.min(0.022, hA * 0.25);
  const pilH = Math.min(D.pillarH, hA * 0.45);
  const k = pilH / D.pillarH;
  const zg0 = zt - 0.012;
  const yB = ye + beltH;
  const zB = zg0 - 0.012 * Math.min(1, hA / 0.05);
  const zAt = (y: number) => zB - (y - yB) * D.tumble;
  const yS = Math.max(yB, ya - pilH);
  const z4 = zAt(ya) - 0.03 * k;
  return { w, zt, ye, yc, crownR, ya, yB, zB, yS, z4, pilH, k, zg0, zAt };
}

function ghSection(D: CarDesign, x: number, near: boolean): [number, number][] {
  const g = ghKey(D, x);
  if (!near)
    return [
      [g.ye - 0.006, g.zg0],
      [g.yB, g.zB],
      [g.ya, g.z4],
      [g.yc - g.crownR * 0.3, g.z4 * 0.55],
      [g.yc, 0],
    ];
  const y3 = g.yS + g.pilH * 0.62;
  return [
    [g.ye - 0.006, g.zg0],
    [g.yB, g.zB],
    [g.yS, g.zAt(g.yS)],
    [y3, g.zAt(y3) - 0.012 * g.k],
    [g.ya, g.z4],
    [g.yc - g.crownR * 0.88, g.z4 * 0.94],
    [g.yc - g.crownR * 0.4, g.z4 * 0.63],
    [g.yc - g.crownR * 0.09, g.z4 * 0.3],
    [g.yc, 0],
  ];
}

function ghStations(D: CarDesign, near: boolean): number[] {
  const nz = near ? 6 : 2;
  const xs = [D.rearBase, D.roofR, D.roofF, D.cowl];
  for (let i = 1; i < nz; i++) {
    // denser towards the roof, where the glass curves into it
    const t = Math.sin(((i / nz) * Math.PI) / 2);
    xs.push(lerp(D.cowl, D.roofF, t), lerp(D.rearBase, D.roofR, t));
  }
  const step = near ? (D.bus ? 1 : 0.3) : D.bus ? 4 : 1;
  const n = Math.max(1, Math.ceil((D.roofF - D.roofR) / step));
  for (let k = 1; k < n; k++) xs.push(lerp(D.roofR, D.roofF, k / n));
  xs.sort((a, b) => a - b);
  return xs.filter((x, i) => i === 0 || x - xs[i - 1] > 0.002);
}

export interface BodySurfaces {
  hull: Surface;
  gh: Surface;
}

/** Emits hull and glasshouse into body (paint) and trim. */
export function buildBody(D: CarDesign, near: boolean, body: Part, trim: Part): BodySurfaces {
  const hull = new Surface();
  const gh = new Surface();
  const paint: Finish | null = null;
  const skirt = D.skirt === 'black' ? F.plastic : null;
  const lower = D.lowerBumper === 'black' ? F.plastic : null;
  const pick = (f: Finish | null) => (f ? { part: trim, f } : { part: body, f: paint });

  /* ---- hull ---- */
  const xs = hullStations(D, near);
  const secs = xs.map((x) => hullSection(D, x, near));
  const J = near ? 2 : 1;
  const rows: V3[][] = [];
  const rowX: number[] = [];
  const xR = endR(D);
  const xF = endF(D);
  for (let j = 0; j < J; j++) {
    const s = j / J;
    rows.push(secs[0].map(([y, z]) => v3(xR - D.bulgeR * (1 - s * s), y, z * s)));
    rowX.push(xR);
  }
  xs.forEach((x, k) => {
    rows.push(secs[k].map(([y, z]) => v3(x, y, z)));
    rowX.push(x);
  });
  for (let j = 1; j <= J; j++) {
    const s = 1 - j / J;
    rows.push(secs[secs.length - 1].map(([y, z]) => v3(xF + D.bulgeF * (1 - s * s), y, z * s)));
    rowX.push(xF);
  }
  const nBody = J + xs.length - 1;
  const xf = D.axles[0] + D.arch + 0.08;
  const xr = D.axles[D.axles.length - 1] - D.arch - 0.08;
  // black plastic band around the arch edges (SUV cladding)
  const clad = (r: number, c: number) => {
    if (!D.cladding) return false;
    const x = (rows[r][c].x + rows[r + 1][c + 1].x) / 2;
    const y = (rows[r][c].y + rows[r + 1][c + 1].y) / 2;
    return D.axles.some((a) => Math.hypot(x - a, y - D.wr - D.archLift) < D.arch + 0.075);
  };
  grid(
    rows,
    (r, c) => {
      const face = r < J || r >= nBody;
      if (face) {
        if (c <= (near ? 3 : 2)) return { part: trim, f: F.plastic };
        if (near && c <= 5) return pick(lower);
        return pick(null);
      }
      const x = (rowX[r] + rowX[r + 1]) / 2;
      const inArch = archY(D, x) > -Infinity;
      const ends = x > xf || x < xr;
      if (c <= 2) return { part: trim, f: F.under };
      if (near) {
        if (c === 3) return { part: trim, f: inArch ? F.under : (skirt ?? F.under) };
        if (c <= 7 && clad(r, c)) return { part: trim, f: F.plastic };
        if (c <= 5) return pick(ends ? (lower ?? skirt) : skirt);
        return pick(null);
      }
      if (c === 3 && clad(r, c)) return { part: trim, f: F.plastic };
      return pick(null);
    },
    { mirror: true, crease: 50, surface: hull },
  );

  /* ---- glasshouse ---- */
  const gx = ghStations(D, near);
  const grows = gx.map((x) => ghSection(D, x, near).map(([y, z]) => v3(x, y, z)));
  const beltF = D.belt === 'chrome' ? F.chrome : F.black;
  const roofF = D.roofFinish === 'white' ? F.white : D.roofFinish === 'black' ? F.black : null;
  const displayY = D.H - 0.36;
  grid(
    grows,
    (r, c) => {
      const x = (gx[r] + gx[r + 1]) / 2;
      const zone = x > D.roofF + 1e-4 ? 'front' : x < D.roofR - 1e-4 ? 'rear' : 'roof';
      if (c === 0) return { part: trim, f: beltF };
      if (near) {
        if (c <= 3) return pick(null);
      } else if (c === 1) return { part: trim, f: F.glass };
      if (zone === 'roof') return pick(roofF);
      if (D.bus) {
        const y = (grows[r][c].y + grows[r + 1][c + 1].y) / 2;
        if (zone === 'rear') return { part: trim, f: y > D.H - 0.9 ? F.glass : F.black };
        if (y > displayY) return { part: trim, f: F.black };
      }
      // black frit along the pillars
      if (near && c === 4) return { part: trim, f: F.black };
      return { part: trim, f: F.glass };
    },
    { mirror: true, crease: 50, surface: gh },
  );
  return { hull, gh };
}
