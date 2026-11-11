/**
 * Left-hand-drive cockpit of the player's car (seen in the cockpit camera only),
 * fitted to the body: dashboard with instrument and centre screens, air vents,
 * A pillars, windscreen header, roof lining, sun visors, rear-view mirror, door
 * cards, passenger and rear seats. The steering wheel is separate (it turns).
 */
import * as THREE from 'three';
import type { CabinInfo } from './Car';
import { box, facet, finish, lerp, mat, Part, roundBox, tube, type V3 } from './Kit';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// a little emission stands in for the light bouncing around the cabin (it is in the roof's shadow)
const IF = {
  dash: finish(0x2a2b2e, 0.82, 0, 0.3),
  dashTop: finish(0x18191b, 0.92, 0, 0.3),
  soft: finish(0x3a3936, 0.88, 0, 0.3),
  trim: finish(0x55575b, 0.45, 0.35),
  lining: finish(0x8f8b84, 0.95, 0, 0.13),
  pillar: finish(0x7a766f, 0.93, 0, 0.13),
  seat: finish(0x2c2c2f, 0.86, 0, 0.3),
  vent: finish(0x0c0c0d, 0.7, 0),
  frame: finish(0x0b0c0e, 0.35, 0.1),
  screen: finish(0x1f3f66, 0.25, 0, 0.45),
  gauge: finish(0x9fe6ff, 0.3, 0, 1.2),
  mirror: finish(0xa4adb6, 0.05, 1),
  leather: finish(0x1b1b1d, 0.62, 0),
  spoke: finish(0x3b3d41, 0.4, 0.5),
};

export interface InteriorBuild {
  /** everything fixed to the body */
  shell: THREE.BufferGeometry;
  /** steering wheel in its own frame: column axis along +X (away from the driver), rim in the YZ plane */
  wheel: THREE.BufferGeometry;
  /** steering wheel hub (body space) and column tilt (rotation about Z) */
  wheelPos: THREE.Vector3;
  wheelTilt: number;
}

/** Builds the cockpit for a car's cabin; `eye` is the driver's eye (body space, z < 0). */
export function buildInterior(c: CabinInfo, eye: V3): InteriorBuild {
  const p = new Part('interior', true);
  const { x: ex, y: ey, z: ez } = eye;
  const cw = c.cowl;
  const rf = c.roofFront;
  const belt = c.belt;
  const zIn = c.zBelt - 0.06;
  // windscreen (centre line): x of the glass at height y
  const glassX = (y: number) => rf.x + ((rf.y - y) * (cw.x - rf.x)) / Math.max(0.05, rf.y - cw.y);

  /* ---- dashboard: a side profile extruded across the cabin ---- */
  const xb = Math.min(ex + 0.84, cw.x - 0.14);
  const yt = belt + 0.07;
  const yLow = Math.max(0.42, belt - 0.42);
  const prof: [number, number][] = [
    [cw.x - 0.01, cw.y - 0.03],
    [xb + 0.035, yt],
    [xb + 0.005, yt - 0.012],
    [xb - 0.018, yt - 0.04],
    [xb - 0.03, belt - 0.1],
    [xb + 0.03, belt - 0.27],
    [xb + 0.09, yLow],
    [cw.x - 0.06, yLow],
  ];
  const shape = new THREE.Shape(prof.map(([x, y]) => new THREE.Vector2(x, y)));
  p.set(IF.dash);
  p.add(new THREE.ExtrudeGeometry(shape, { depth: 2 * zIn, bevelEnabled: false, curveSegments: 1 }), mat.at(0, 0, -zIn));
  // darker, matt top (no reflections in the windscreen)
  p.set(IF.dashTop);
  facet(p, [v3(cw.x - 0.012, cw.y - 0.028, -zIn + 0.01), v3(cw.x - 0.012, cw.y - 0.028, zIn - 0.01), v3(xb + 0.04, yt + 0.002, zIn - 0.01), v3(xb + 0.04, yt + 0.002, -zIn + 0.01)], v3(0, 1, 0));
  // the face of the dash below its rounded top edge: x at height y (belt - 0.1 .. yt - 0.04)
  const faceX = (y: number) => xb - 0.03 + ((y - belt + 0.1) / (yt - 0.04 - belt + 0.1)) * 0.012;
  // trim strips across the face (either side of the instruments), air vents
  p.set(IF.trim);
  const ys = belt - 0.035;
  for (const [z0, z1] of [
    [-zIn + 0.02, ez - 0.17],
    [ez + 0.17, zIn - 0.02],
  ])
    if (z1 > z0) box(p, [0.012, 0.022, z1 - z0], mat.at(faceX(ys) - 0.002, ys, (z0 + z1) / 2));
  p.set(IF.vent);
  for (const z of [ez - 0.25, 0.13, -0.13, -ez + 0.25]) if (Math.abs(z) < zIn - 0.08) box(p, [0.02, 0.045, 0.13], mat.at(faceX(belt - 0.085) - 0.004, belt - 0.085, z));

  /* ---- instrument binnacle and screen in front of the driver ---- */
  p.set(IF.dashTop);
  roundBox(p, [0.13, 0.05, 0.36], 0.02, mat.at(xb + 0.01, yt + 0.012, ez), 2);
  const sy0 = belt - 0.08;
  const sy1 = belt + 0.022;
  const screenQuad = (inset: number, off: number, hw: number) => [
    v3(faceX(sy0 + inset) - off, sy0 + inset, ez - hw),
    v3(faceX(sy0 + inset) - off, sy0 + inset, ez + hw),
    v3(faceX(sy1 - inset) - off, sy1 - inset, ez + hw),
    v3(faceX(sy1 - inset) - off, sy1 - inset, ez - hw),
  ];
  p.set(IF.frame);
  facet(p, screenQuad(0, 0.006, 0.16), v3(-1, 0.1, 0));
  p.set(IF.screen);
  facet(p, screenQuad(0.008, 0.008, 0.15), v3(-1, 0.1, 0));
  // two dials
  p.set(IF.gauge);
  const gy = (sy0 + sy1) / 2;
  for (const dz of [-0.075, 0.075]) {
    const ring: V3[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = lerp(-0.8, Math.PI + 0.8, i / 12);
      const y = gy + Math.sin(a) * 0.036;
      ring.push(v3(faceX(y) - 0.0105, y, ez + dz + Math.cos(a) * 0.036));
    }
    tube(p, ring, 0.003, 3, false);
  }

  /* ---- centre touch screen standing on the dash ---- */
  {
    const m = mat.trs(xb + 0.01, yt + 0.08, 0, 0, 0, 0.22);
    p.set(IF.frame);
    roundBox(p, [0.02, 0.165, 0.28], 0.008, m, 1);
    p.set(IF.screen);
    facet(p, [v3(-0.0105, -0.072, -0.13), v3(-0.0105, -0.072, 0.13), v3(-0.0105, 0.072, 0.13), v3(-0.0105, 0.072, -0.13)].map((q) => q.applyMatrix4(m)), v3(-1, 0.2, 0));
    // centre stack below
    p.set(IF.dash);
    box(p, [0.3, Math.max(0.1, belt - 0.12 - yLow), 0.24], mat.at(xb + 0.06, (belt - 0.12 + yLow) / 2, 0));
  }

  /* ---- A pillars, windscreen header, roof lining, visors, mirror ---- */
  p.set(IF.pillar);
  for (const s of [1, -1]) {
    const a = v3(cw.x - 0.035, cw.y - 0.01, s * (c.zA0 - 0.05));
    const b = v3(rf.x + 0.01, rf.y - 0.075, s * (c.zA1 - 0.05));
    roundBox(p, [a.distanceTo(b) + 0.06, 0.075, 0.1], 0.03, along(a, b, s), 2);
  }
  const zR = c.zA1 - 0.02;
  {
    // windscreen header: a band of trim lying along the top of the glass, just inside it
    const dir = v3(cw.x - rf.x, cw.y - rf.y, 0).normalize();
    const o = rf.clone().addScaledVector(dir, 0.06).add(v3(dir.y, -dir.x, 0).multiplyScalar(0.022));
    roundBox(p, [0.1, 0.03, 2 * zR], 0.012, mat.trs(o.x, o.y, 0, 0, 0, Math.atan2(dir.y, dir.x)), 2);
  }
  // the lining hugs the roof skin right up to the glass: the game camera's near plane (0.3 m)
  // clips anything closer, so a lower lining would leave sky showing at the top of the view
  p.set(IF.lining);
  const xr = c.roofRear.x + 0.05;
  const lineY = (x: number) => Math.min(c.roofAt(x), c.roofY) - 0.028;
  const xl = glassX(lineY(rf.x)) - 0.012;
  for (let i = 0, n = 6; i < n; i++) {
    const x0 = lerp(xr, xl, i / n);
    const x1 = lerp(xr, xl, (i + 1) / n);
    facet(p, [v3(x0, lineY(x0), -zR), v3(x1, lineY(x1), -zR), v3(x1, lineY(x1), zR), v3(x0, lineY(x0), zR)], v3(0, -1, 0));
  }
  const yl = lineY(rf.x - 0.15);
  // C (D) pillars framing the rear window, parcel shelf / luggage cover below it
  p.set(IF.pillar);
  const rb = c.rearBase;
  const rr = c.roofRear;
  for (const s of [1, -1]) {
    const a = v3(rr.x + 0.02, rr.y - 0.075, s * (c.zC1 - 0.05));
    const b = v3(rb.x + 0.04, rb.y + 0.01, s * (c.zC0 - 0.06));
    roundBox(p, [a.distanceTo(b) + 0.06, 0.075, 0.12], 0.03, along(a, b, s), 2);
  }
  p.set(IF.seat);
  box(p, [0.4, 0.02, 2 * (c.zC0 - 0.07)], mat.at(rb.x + 0.22, rb.y - 0.02, 0));
  p.set(IF.soft);
  for (const z of [ez, -ez]) roundBox(p, [0.17, 0.02, 0.32], 0.008, mat.trs(rf.x - 0.15, yl - 0.025, z, 0, 0, -0.08), 1);
  {
    const my = rf.y - 0.16;
    const mx = glassX(my) - 0.07;
    p.set(IF.dashTop);
    tube(p, [v3(glassX(rf.y - 0.06) - 0.012, rf.y - 0.06, 0), v3(mx + 0.01, my + 0.03, 0)], 0.009, 5, true);
    const m = mat.trs(mx, my, 0, 0, -0.18, 0);
    roundBox(p, [0.035, 0.068, 0.25], 0.016, m, 2);
    p.set(IF.mirror);
    facet(p, [v3(-0.0182, -0.026, -0.112), v3(-0.0182, -0.026, 0.112), v3(-0.0182, 0.026, 0.112), v3(-0.0182, 0.026, -0.112)].map((q) => q.applyMatrix4(m)), v3(-1, 0, 0));
  }

  /* ---- floor, door cards with sills and armrests ---- */
  const xf = cw.x - 0.06;
  const xd = Math.max(c.roofRear.x - 0.2, ex - 1.3);
  const hip = ey - 0.68;
  const yd = Math.max(0.3, hip - 0.25);
  p.set(IF.seat);
  box(p, [xf - xd, 0.03, 2 * zIn], mat.at((xf + xd) / 2, yd, 0));
  for (const s of [1, -1]) {
    const z = s * (c.zBelt - 0.035);
    p.set(IF.dash);
    box(p, [xf - xd, belt - yd, 0.05], mat.at((xf + xd) / 2, (belt + yd) / 2, z));
    p.set(IF.dashTop);
    roundBox(p, [xf - xd, 0.04, 0.075], 0.018, mat.at((xf + xd) / 2, belt, s * (c.zBelt - 0.045)), 1);
    p.set(IF.soft);
    roundBox(p, [0.42, 0.045, 0.075], 0.02, mat.at(ex + 0.05, belt - 0.2, s * (c.zBelt - 0.085)), 1);
    p.set(IF.trim);
    box(p, [0.1, 0.03, 0.014], mat.at(ex + 0.42, belt - 0.11, s * (c.zBelt - 0.066)));
  }

  /* ---- passenger seat and rear bench (the driver's own seat is behind the camera) ---- */
  p.set(IF.seat);
  const sz = -ez;
  roundBox(p, [0.5, 0.12, 0.5], 0.05, mat.at(ex + 0.06, hip, sz), 2);
  roundBox(p, [0.13, 0.62, 0.5], 0.06, mat.trs(ex - 0.2, hip + 0.33, sz, 0, 0, 0.22), 2);
  roundBox(p, [0.11, 0.17, 0.26], 0.045, mat.trs(ex - 0.3, ey + 0.02, sz, 0, 0, 0.22), 2);
  {
    const xBack = ex - 1.0;
    const top = Math.min(ey - 0.04, c.roofAt(xBack - 0.12) - 0.16);
    const h = Math.max(0.3, top - hip);
    const w = 2 * (zIn - 0.06);
    roundBox(p, [0.13, h, w], 0.06, mat.trs(xBack, hip + h / 2, 0, 0, 0, 0.25), 2);
    roundBox(p, [0.48, 0.12, w], 0.05, mat.at(xBack + 0.3, hip + 0.02, 0), 2);
  }

  /* ---- steering wheel: rim, three spokes, hub, column ---- */
  const w = new Part('steeringWheel', true);
  const R = 0.18;
  w.set(IF.leather);
  w.add(new THREE.TorusGeometry(R, 0.017, 8, 32), new THREE.Matrix4().makeRotationY(Math.PI / 2));
  w.set(IF.spoke);
  for (const a of [0, Math.PI, -Math.PI / 2]) {
    const d = v3(0, Math.sin(a), Math.cos(a));
    tube(w, [v3(0.03, 0, 0).addScaledVector(d, 0.045), v3(0.004, 0, 0).addScaledVector(d, R - 0.012)], 0.012, 6, false);
  }
  w.set(IF.leather);
  roundBox(w, [0.06, 0.1, 0.13], 0.026, mat.at(0.03, -0.006, 0), 2);
  w.set(IF.dashTop);
  tube(w, [v3(0.05, 0, 0), v3(0.34, 0, 0)], 0.034, 8, false);
  const hub = v3(ex + 0.5, Math.min(ey - 0.3, yt + 0.0), ez);

  return { shell: p.build({ color: true }), wheel: w.build({ color: true }), wheelPos: hub, wheelTilt: -0.42 };
}

/** Placement for a box from a to b (its X axis), its Z axis turned towards side s. */
function along(a: V3, b: V3, s: number) {
  const x = v3().subVectors(b, a).normalize();
  const z = v3(0, 0, s);
  z.addScaledVector(x, -z.dot(x)).normalize();
  const y = v3().crossVectors(z, x);
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  m.setPosition(a.clone().lerp(b, 0.5));
  return m;
}
