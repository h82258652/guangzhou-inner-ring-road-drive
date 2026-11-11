/**
 * The Guangzhou "电鸡": a step-through electric scooter with leg shield, flat
 * footboard, seat, handlebar fairing with headlight and LCD, front basket,
 * delivery top box (外卖箱), twin red rear shocks, 14" wheels with a rear hub
 * motor, and its rider. Built upright and centred on z = 0 (origin on the
 * ground between the axles). The steering parts (fork, fender, fairing, bars,
 * mirrors, front wheel) can be kept separate to turn about the steering axis.
 */
import * as THREE from 'three';
import { F } from './CarDesign';
import { plateQuad } from './CarDetails';
import { box, drape, ellipsoid, facet, finish, grid, lerp, loftX, loftY, mat, Part, roundBox, Surface, tube, type V3 } from './Kit';
import { buildRider, riderPose, type RiderPose } from './Rider';
import { wheelPart, type WheelOpts } from './Wheel';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const EF = {
  seat: finish(0x161616, 0.62, 0),
  frame: finish(0x1b1c1e, 0.5, 0.3),
  spring: finish(0xc2121a, 0.35, 0.4),
  lcd: finish(0x8fe3ff, 0.2, 0, 0.9),
  lcdFrame: finish(0x0d0e10, 0.4, 0.1),
  basket: finish(0x202224, 0.6, 0.1),
  boxSeam: finish(0x1a1a1a, 0.6, 0),
};

/** Geometry constants shared with the player (lights, cameras, steering). */
export const EBIKE = {
  wr: 0.24,
  axleF: 0.64,
  axleR: -0.64,
  floorY: 0.31,
  seatY: 0.86,
  /** steering axis: through the pivot, leaning back ~26 degrees */
  pivot: v3(0.6, 0.24, 0),
  axis: v3(-0.438, 0.899, 0).normalize(),
  grip: v3(0.2, 1.0, 0.29),
  headlight: v3(0.44, 1.01, 0),
};

export interface EbikeBuild {
  body: Part;
  trim: Part;
  head: Part;
  tail: Part;
  ind: Part;
  plate: Part;
  cargo: Part;
  rider: Part;
  riderPaint: Part;
  /** steering parts (empty when merged) */
  steerBody: Part;
  steerTrim: Part;
  steerHead: Part;
  wheelF: WheelOpts;
  wheelR: WheelOpts;
  pose: RiderPose;
}

/** x of the leg shield front / back surfaces and its half width at height y */
const shield = {
  front: [
    [0.3, 0.385],
    [0.4, 0.435],
    [0.5, 0.5],
    [0.6, 0.5],
    [0.75, 0.43],
    [0.92, 0.34],
  ] as [number, number][],
};

export function buildEbike(lod: 'near' | 'far', separate: boolean, riderArms: boolean): EbikeBuild {
  const near = lod === 'near';
  const body = new Part('body');
  const trim = new Part('trim', true);
  const head = new Part('head');
  const tail = new Part('tail');
  const ind = new Part('ind');
  const plate = new Part('plate');
  const cargo = new Part('cargo', true);
  const steerBody = separate ? new Part('steerBody') : body;
  const steerTrim = separate ? new Part('steerTrim', true) : trim;
  const steerHead = separate ? new Part('steerHead') : head;
  const seg = near ? 16 : 8;

  /* ---- leg shield / front apron (paint) with the floor tunnel ---- */
  const apron = new Surface();
  const fx = (y: number) => {
    const p = shield.front;
    for (let i = 1; i < p.length; i++) if (y <= p[i][0]) return lerp(p[i - 1][1], p[i][1], (y - p[i - 1][0]) / (p[i][0] - p[i - 1][0]));
    return p[p.length - 1][1];
  };
  const ys = near ? [0.27, 0.3, 0.36, 0.42, 0.48, 0.55, 0.62, 0.7, 0.78, 0.86, 0.92, 0.94] : [0.27, 0.42, 0.6, 0.78, 0.94];
  loftY(
    body,
    ys.map((y) => {
      const th = y < 0.5 ? lerp(0.1, 0.13, (y - 0.27) / 0.23) : lerp(0.13, 0.09, (y - 0.5) / 0.44);
      const hw = y < 0.5 ? lerp(0.13, 0.175, (y - 0.27) / 0.23) : y < 0.75 ? lerp(0.175, 0.2, (y - 0.5) / 0.25) : lerp(0.2, 0.17, (y - 0.75) / 0.19);
      return { y, xc: fx(y) - th / 2, a: th / 2, b: hw, n: 5, bulge: y > 0.45 ? 0.025 : 0.01 };
    }),
    seg,
    apron,
  );
  // front indicators on the shield's upper corners
  for (const s of [1, -1]) {
    ind.set(null, s);
    drape(ind, apron, 2, 1, (i, j) => ({ o: v3(1.5, 0.8 + j * 0.04, s * (0.135 + i * 0.022)), d: v3(-1, 0, 0) }), 0.003);
  }

  /* ---- footboard ---- */
  roundBox(body, [0.52, 0.07, 0.32], 0.03, mat.at(0.13, 0.272, 0), near ? 2 : 1);
  trim.set(F.rubber);
  facet(trim, [v3(-0.1, 0.3085, -0.13), v3(0.36, 0.3085, -0.13), v3(0.36, 0.3085, 0.13), v3(-0.1, 0.3085, 0.13)], v3(0, 1, 0));
  if (near) {
    trim.set(F.mesh);
    for (let k = 0; k < 6; k++) {
      const x = lerp(-0.06, 0.32, k / 5);
      facet(trim, [v3(x - 0.012, 0.309, -0.12), v3(x + 0.012, 0.309, -0.12), v3(x + 0.012, 0.309, 0.12), v3(x - 0.012, 0.309, 0.12)], v3(0, 1, 0));
    }
  }

  /* ---- rear body under the seat, seat, grab rail ---- */
  loftX(
    body,
    [
      { x: -0.9, yc: 0.64, a: 0.06, b: 0.07 },
      { x: -0.85, yc: 0.635, a: 0.105, b: 0.11 },
      { x: -0.7, yc: 0.64, a: 0.14, b: 0.145 },
      { x: -0.45, yc: 0.635, a: 0.165, b: 0.16 },
      { x: -0.25, yc: 0.58, a: 0.22, b: 0.16 },
      { x: -0.14, yc: 0.525, a: 0.255, b: 0.155 },
      { x: -0.08, yc: 0.44, a: 0.18, b: 0.15 },
      { x: -0.04, yc: 0.33, a: 0.08, b: 0.145 },
    ].filter((_, i) => near || i % 2 === 0 || i === 7),
    seg,
  );
  trim.set(EF.seat);
  loftX(
    trim,
    [
      { x: -0.67, yc: 0.83, a: 0.035, b: 0.1, n: 6 },
      { x: -0.62, yc: 0.84, a: 0.06, b: 0.125, n: 6 },
      { x: -0.5, yc: 0.835, a: 0.06, b: 0.145, n: 6 },
      { x: -0.38, yc: 0.82, a: 0.05, b: 0.15, n: 6 },
      { x: -0.2, yc: 0.818, a: 0.048, b: 0.15, n: 6 },
      { x: -0.08, yc: 0.805, a: 0.04, b: 0.13, n: 6 },
      { x: -0.03, yc: 0.79, a: 0.02, b: 0.1, n: 6 },
    ].filter((_, i) => near || i % 2 === 0),
    seg,
  );
  trim.set(F.black);
  {
    const path: V3[] = [];
    const n = near ? 12 : 5;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI;
      path.push(v3(-0.5 - 0.3 * Math.sin(a), 0.87 + 0.02 * Math.sin(a), 0.165 * Math.cos(a)));
    }
    tube(trim, path, 0.014, near ? 6 : 4, true);
  }

  /* ---- delivery top box on a rack ---- */
  trim.set(F.black);
  roundBox(trim, [0.36, 0.022, 0.3], 0.008, mat.at(-0.72, 0.9, 0), 1);
  cargo.set(finish(0xffffff, 0.5, 0.05));
  roundBox(cargo, [0.4, 0.4, 0.42], 0.035, mat.at(-0.72, 1.105, 0), near ? 3 : 1);
  if (near) {
    // lid seam and a reflective band at the back
    trim.set(EF.boxSeam);
    roundBox(trim, [0.404, 0.012, 0.424], 0.004, mat.at(-0.72, 1.235, 0), 1);
    trim.set(F.reflector);
    facet(trim, [v3(-0.9215, 1.0, 0.16), v3(-0.9215, 1.0, -0.16), v3(-0.9215, 1.03, -0.16), v3(-0.9215, 1.03, 0.16)], v3(-1, 0, 0));
  }

  /* ---- tail light, rear indicators, mudguard, plate ---- */
  tail.set(null);
  facet(
    tail,
    Array.from({ length: near ? 12 : 6 }, (_, i) => {
      const a = (i / (near ? 12 : 6)) * Math.PI * 2;
      return v3(-0.904, 0.648 + Math.sin(a) * 0.042, Math.cos(a) * 0.058);
    }),
    v3(-1, 0, 0),
  );
  for (const s of [1, -1]) {
    ind.set(null, s);
    roundBox(ind, [0.05, 0.03, 0.035], 0.012, mat.at(-0.87, 0.6, s * 0.1), 1);
  }
  trim.set(F.plastic);
  {
    // rear mudguard arc behind the wheel carrying the plate
    const path: V3[] = [];
    const n = near ? 8 : 3;
    for (let i = 0; i <= n; i++) {
      const a = lerp(Math.PI * 0.42, Math.PI * 0.88, i / n);
      path.push(v3(EBIKE.axleR + Math.cos(a) * 0.27, EBIKE.wr + Math.sin(a) * 0.27, 0));
    }
    tube(trim, path, 0.032, near ? 8 : 4, true);
    roundBox(trim, [0.025, 0.1, 0.26], 0.008, mat.at(-0.893, 0.44, 0), 1);
  }
  plateQuad(plate, -0.9095, 0.44, -1, 0.24, 0.076);

  /* ---- swingarm, rear shocks ---- */
  trim.set(EF.frame);
  roundBox(trim, [0.5, 0.075, 0.05], 0.02, mat.trs(-0.41, 0.27, -0.1, 0, 0, Math.atan2(0.24 - 0.3, -0.64 + 0.18)), near ? 2 : 1);
  roundBox(trim, [0.48, 0.04, 0.028], 0.012, mat.trs(-0.41, 0.27, 0.095, 0, 0, Math.atan2(0.24 - 0.3, -0.64 + 0.18)), 1);
  for (const s of [1, -1]) {
    const a = v3(-0.6, 0.27, s * 0.118);
    const b = v3(-0.74, 0.56, s * 0.125);
    trim.set(F.silver);
    tube(trim, [a, b], 0.011, near ? 6 : 3, true);
    if (!near) continue;
    trim.set(EF.spring);
    const path: V3[] = [];
    const turns = 6;
    const n = turns * 5;
    const dir = v3().subVectors(b, a);
    const len = dir.length();
    dir.normalize();
    const u = v3(0, 0, 1).cross(dir).normalize();
    const w = v3().crossVectors(dir, u);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const ang = t * turns * Math.PI * 2;
      path.push(a.clone().addScaledVector(dir, len * (0.12 + 0.72 * t)).addScaledVector(u, Math.cos(ang) * 0.026).addScaledVector(w, Math.sin(ang) * 0.026));
    }
    tube(trim, path, 0.0065, 4, false);
  }

  /* ---- front basket ---- */
  trim.set(EF.basket);
  {
    const x0 = 0.52;
    const x1 = 0.76;
    const y0 = 0.62;
    const y1 = 0.84;
    const hz = 0.15;
    const t = 0.012;
    box(trim, [x1 - x0, t, 2 * hz], mat.at((x0 + x1) / 2, y0, 0));
    box(trim, [t, y1 - y0, 2 * hz], mat.at(x1, (y0 + y1) / 2, 0));
    box(trim, [t, y1 - y0, 2 * hz], mat.at(x0, (y0 + y1) / 2, 0));
    for (const s of [1, -1]) box(trim, [x1 - x0, y1 - y0, t], mat.at((x0 + x1) / 2, (y0 + y1) / 2, s * hz));
    // rim
    trim.set(F.black);
    tube(trim, [v3(x0, y1, -hz), v3(x1, y1, -hz), v3(x1, y1, hz), v3(x0, y1, hz), v3(x0, y1, -hz)], 0.009, 4, false);
    // brackets to the shield
    tube(trim, [v3(x0, y1 - 0.03, 0), v3(fx(0.82) - 0.02, 0.82, 0)], 0.012, 4, false);
  }

  /* ---- steering: fork, fender, fairing with headlight and LCD, bars, grips, mirrors ---- */
  const ax = EBIKE.axis;
  steerTrim.set(F.silver);
  for (const s of [1, -1]) {
    const lo = v3(EBIKE.axleF, EBIKE.wr, s * 0.058);
    const hi = lo.clone().addScaledVector(ax, 0.36);
    tube(steerTrim, [lo, lo.clone().addScaledVector(ax, 0.2)], 0.021, near ? 8 : 4, true);
    steerTrim.set(F.black);
    tube(steerTrim, [lo.clone().addScaledVector(ax, 0.2), hi], 0.017, near ? 8 : 4, true);
    steerTrim.set(F.silver);
  }
  {
    // front fender over the wheel
    const rows: V3[][] = [];
    const n = near ? 10 : 4;
    for (let i = 0; i <= n; i++) {
      const a = lerp(Math.PI * 0.08, Math.PI * 0.66, i / n);
      const r = 0.275;
      const row: V3[] = [];
      for (const [k, z] of [
        [0, -0.058],
        [0.6, -0.045],
        [1, 0],
        [0.6, 0.045],
        [0, 0.058],
      ]) {
        const rr = r + 0.012 * k - 0.02 * (1 - k);
        row.push(v3(EBIKE.axleF + Math.cos(a) * rr, EBIKE.wr + Math.sin(a) * rr, z));
      }
      rows.push(row);
    }
    grid(rows, () => ({ part: steerBody, f: null }), { crease: 70 });
  }
  // handlebar fairing
  const fm = mat.trs(0.3, 0.985, 0, 0, 0, 0.2);
  roundBox(steerBody, [0.27, 0.15, 0.38], 0.04, fm, near ? 3 : 1);
  {
    const lens = (r: [number, number], off: number) =>
      Array.from({ length: near ? 14 : 6 }, (_, i) => {
        const a = (i / (near ? 14 : 6)) * Math.PI * 2;
        return v3(0.135 + off, Math.sin(a) * r[0], Math.cos(a) * r[1]).applyMatrix4(fm);
      });
    steerHead.set(null);
    facet(steerHead, lens([0.034, 0.11], 0.002), v3(1, 0.2, 0));
    if (near) {
      steerTrim.set(EF.lcdFrame);
      const lcd = (hw: number, hd: number, off: number) => [v3(-0.06 - hd, 0.0751 + off, -hw), v3(-0.06 + hd, 0.0751 + off, -hw), v3(-0.06 + hd, 0.0751 + off, hw), v3(-0.06 - hd, 0.0751 + off, hw)].map((p) => p.applyMatrix4(fm));
      facet(steerTrim, lcd(0.105, 0.05, 0), v3(-0.4, 1, 0));
      steerTrim.set(EF.lcd);
      facet(steerTrim, lcd(0.085, 0.035, 0.002), v3(-0.4, 1, 0));
    }
  }
  const g = EBIKE.grip;
  steerTrim.set(F.black);
  tube(steerTrim, [v3(g.x + 0.02, g.y, -0.26), v3(g.x + 0.04, g.y + 0.01, 0), v3(g.x + 0.02, g.y, 0.26)], 0.013, near ? 6 : 4, false);
  for (const s of [1, -1]) {
    steerTrim.set(F.rubber);
    tube(steerTrim, [v3(g.x, g.y, s * 0.245), v3(g.x, g.y, s * 0.335)], 0.019, near ? 8 : 4, true);
    steerTrim.set(F.silver);
    tube(steerTrim, [v3(g.x + 0.02, g.y + 0.01, s * 0.22), v3(g.x + 0.07, g.y - 0.005, s * 0.27), v3(g.x + 0.065, g.y - 0.01, s * 0.33)], 0.006, 4, true);
    // mirrors on stalks
    steerTrim.set(F.black);
    const base = v3(g.x + 0.03, g.y + 0.04, s * 0.2);
    const top = v3(g.x - 0.02, g.y + 0.27, s * 0.27);
    tube(steerTrim, [base, base.clone().lerp(top, 0.5).add(v3(0, 0, s * 0.02)), top], 0.007, 4, true);
    ellipsoid(steerTrim, [0.022, 0.048, 0.068], mat.at(top.x, top.y + 0.02, top.z), near ? 10 : 6, near ? 6 : 4);
    if (near) {
      steerTrim.set(F.mirror);
      facet(
        steerTrim,
        Array.from({ length: 10 }, (_, i) => {
          const a = (i / 10) * Math.PI * 2;
          return v3(top.x - 0.023, top.y + 0.02 + Math.sin(a) * 0.04, top.z + Math.cos(a) * 0.058);
        }),
        v3(-1, 0, 0),
      );
    }
  }

  /* ---- rider ---- */
  const pose = riderPose(EBIKE.grip, EBIKE.floorY, EBIKE.seatY);
  const { skin, paint } = buildRider(pose, riderArms, near);

  return {
    body,
    trim,
    head,
    tail,
    ind,
    plate,
    cargo,
    rider: skin,
    riderPaint: paint,
    steerBody,
    steerTrim,
    steerHead,
    wheelF: { r: EBIKE.wr, width: 0.08, rim: 0.165, style: 'scooter', lod },
    wheelR: { r: EBIKE.wr, width: 0.085, rim: 0.165, style: 'scooter', lod, motor: true },
    pose,
  };
}

/** Merges a wheel at its hub position into a part. */
export function addWheel(part: Part, o: WheelOpts, x: number) {
  wheelPart(part, o, mat.at(x, EBIKE.wr, 0));
}
