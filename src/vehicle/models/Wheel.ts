/**
 * Wheels: lathed tyres with rounded sidewalls, styled rims (spokes, hub caps,
 * steel wheels), brake discs and the e-bike hub motor; a light drum for the far LOD.
 * Local frame: centred on the hub, axle along Z, outer face towards +Z.
 */
import * as THREE from 'three';
import { facet, finish, latheZ, Part, type Finish } from './Kit';

export type WheelStyle = 'vspoke' | 'spoke5' | 'spoke6' | 'hubcap' | 'steel' | 'bus' | 'scooter';

export const WF = {
  tyre: finish(0x141414, 0.9, 0),
  wall: finish(0x1b1b1c, 0.82, 0),
  rim: finish(0xc3c7cc, 0.25, 0.85),
  gunmetal: finish(0x55595f, 0.3, 0.8),
  barrel: finish(0x232427, 0.6, 0.4),
  disc: finish(0x5a5c60, 0.42, 0.85),
  hubcap: finish(0xc8cbcf, 0.4, 0.5),
  steel: finish(0x2b2d30, 0.55, 0.45),
  nut: finish(0xa4a7ab, 0.3, 0.9),
  slot: finish(0x0d0e0f, 0.85, 0),
  motor: finish(0x3a3c40, 0.45, 0.6),
};

export interface WheelOpts {
  r: number;
  width: number;
  /** rim lip radius */
  rim: number;
  style: WheelStyle;
  lod: 'near' | 'far';
  rimFinish?: Finish;
  /** e-bike rear hub motor */
  motor?: boolean;
}

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Appends a wheel to `part`, placed by m (identity: hub at the origin, outer face +Z). */
export function wheelPart(part: Part, o: WheelOpts, m: THREE.Matrix4 = new THREE.Matrix4()): Part {
  const local = new Part('wheel', true);
  if (o.lod === 'near') nearWheel(local, o);
  else farWheel(local, o);
  part.merge(local, m);
  return part;
}

function farWheel(p: Part, o: WheelOpts) {
  const R = o.r;
  const w = o.width / 2;
  const segs = 8;
  p.set(WF.tyre);
  latheZ(p, [
    [R, -w * 0.8],
    [R, w * 0.8],
    [o.rim, w],
  ], segs, new THREE.Matrix4());
  p.set(o.rimFinish ?? rimFinish(o.style));
  latheZ(p, [
    [o.rim, w],
    [0.001, w - 0.02],
  ], segs, new THREE.Matrix4());
}

function rimFinish(style: WheelStyle): Finish {
  switch (style) {
    case 'spoke6':
      return WF.gunmetal;
    case 'hubcap':
      return WF.hubcap;
    case 'steel':
      return WF.steel;
    case 'bus':
      return WF.hubcap;
    default:
      return WF.rim;
  }
}

function nearWheel(p: Part, o: WheelOpts) {
  const R = o.r;
  const w = o.width / 2;
  const rr = o.rim;
  const big = R > 0.4;
  const segs = big ? 20 : 16;
  const I = new THREE.Matrix4();
  // tyre: inner bead -> inner sidewall -> tread -> rounded outer shoulder -> bulging sidewall -> bead
  p.set(WF.tyre);
  latheZ(p, [
    [R - 0.03, -w],
    [R, -w + 0.03],
    [R, w - 0.03],
    [R - 0.014, w - 0.006],
  ], segs, I);
  p.set(WF.wall);
  latheZ(p, [
    [R - 0.014, w - 0.006],
    [rr + (R - rr) * 0.45, w + 0.004],
    [rr + 0.004, w - 0.008],
  ], segs, I);
  const rf = o.rimFinish ?? rimFinish(o.style);
  // back plate (seen through the spokes) and brake disc
  p.set(WF.barrel);
  latheZ(p, [
    [rr + 0.004, w - 0.06],
    [0.001, w - 0.09],
  ], segs, I);
  if (o.style !== 'hubcap' && o.style !== 'steel' && o.style !== 'bus') {
    p.set(WF.disc);
    latheZ(p, [
      [rr - 0.035, w - 0.07],
      [0.075, w - 0.07],
    ], segs, I);
  }
  // rim lip
  p.set(rf);
  latheZ(p, [
    [rr + 0.005, w - 0.008],
    [rr - 0.02, w - 0.006],
  ], segs, I);
  switch (o.style) {
    case 'vspoke':
      spokes(p, 5, rr, w, { pair: 0.16, w0: 0.012, w1: 0.016, f: rf });
      break;
    case 'spoke5':
      spokes(p, 5, rr, w, { w0: 0.026, w1: 0.036, f: rf });
      break;
    case 'spoke6':
      spokes(p, 6, rr, w, { w0: 0.022, w1: 0.03, f: rf });
      break;
    case 'scooter':
      spokes(p, 6, rr, w, { w0: 0.012, w1: 0.016, f: rf, hub: 0.05 });
      break;
    case 'hubcap':
      hubcap(p, rr, w, segs);
      break;
    case 'steel':
    case 'bus':
      steelWheel(p, rr, w, segs, o.style === 'bus');
      break;
  }
  if (o.style !== 'hubcap' && o.style !== 'steel' && o.style !== 'bus') {
    // centre cap
    p.set(rf);
    latheZ(p, [
      [0.065, w - 0.036],
      [0.001, w - 0.026],
    ], 10, I);
  }
  if (o.motor) {
    // rear hub motor drum filling the small rim
    p.set(WF.motor);
    latheZ(p, [
      [0.118, -0.05],
      [0.122, -0.035],
      [0.122, 0.035],
      [0.116, 0.048],
      [0.04, 0.052],
      [0.001, 0.05],
    ], 16, I);
  }
}

/** Radial spokes from the hub to the rim lip; `pair` splits each into a V. */
function spokes(p: Part, n: number, rr: number, w: number, s: { w0: number; w1: number; f: Finish; pair?: number; hub?: number }) {
  p.set(s.f);
  const r0 = s.hub ?? 0.06;
  const r1 = rr - 0.018;
  const zh = w - 0.036;
  const zr = w - 0.012;
  const t = 0.022;
  const arms: number[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + Math.PI / 2;
    if (s.pair) arms.push(a - s.pair / 2, a + s.pair / 2);
    else arms.push(a);
  }
  for (const a of arms) {
    const u = v3(Math.cos(a), Math.sin(a), 0);
    const v = v3(-Math.sin(a), Math.cos(a), 0);
    // V spokes meet at the hub
    const hubShift = s.pair ? (arms.indexOf(a) % 2 === 0 ? 1 : -1) * (s.pair / 2) * r0 : 0;
    const P = (r: number, side: number, wd: number, z: number, shift = 0) =>
      u
        .clone()
        .multiplyScalar(r)
        .addScaledVector(v, side * wd + shift)
        .setZ(z);
    const hl = P(r0, -1, s.w0, zh, hubShift);
    const hr = P(r0, 1, s.w0, zh, hubShift);
    const rl = P(r1, -1, s.w1, zr);
    const rrr = P(r1, 1, s.w1, zr);
    facet(p, [hl, rl, rrr, hr], v3(0, 0, 1));
    const back = (q: THREE.Vector3) => q.clone().setZ(q.z - t);
    facet(p, [hr, rrr, back(rrr), back(hr)], v.clone());
    facet(p, [hl, back(hl), back(rl), rl], v.clone().negate());
  }
}

function hubcap(p: Part, rr: number, w: number, segs: number) {
  const I = new THREE.Matrix4();
  p.set(WF.hubcap);
  latheZ(p, [
    [rr - 0.012, w - 0.006],
    [rr - 0.04, w - 0.002],
    [0.1, w - 0.01],
    [0.05, w - 0.016],
    [0.001, w - 0.014],
  ], segs, I);
  // slots
  p.set(WF.slot);
  const n = 8;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const u = v3(Math.cos(a), Math.sin(a), 0);
    const v = v3(-Math.sin(a), Math.cos(a), 0);
    const r0 = 0.11;
    const r1 = rr - 0.05;
    const z = (r: number) => w - 0.002 - (r < 0.1 ? 0.008 : 0.008 * (1 - (r - 0.1) / (rr - 0.14))) + 0.003;
    const q = (r: number, s: number) => u.clone().multiplyScalar(r).addScaledVector(v, s).setZ(z(r));
    facet(p, [q(r0, -0.012), q(r1, -0.02), q(r1, 0.02), q(r0, 0.012)], v3(0, 0, 1));
  }
}

function steelWheel(p: Part, rr: number, w: number, segs: number, bus: boolean) {
  const I = new THREE.Matrix4();
  p.set(bus ? WF.hubcap : WF.steel);
  latheZ(p, [
    [rr - 0.02, w - 0.01],
    [rr - 0.05, w - 0.04],
    [rr * 0.55, w - 0.05],
    [0.001, w - 0.03],
  ], segs, I);
  // ventilation holes / wheel nuts
  const n = bus ? 10 : 6;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    if (bus) {
      p.set(WF.nut);
      latheZ(p, [
        [0.018, w - 0.02],
        [0.016, w - 0.008],
        [0.001, w - 0.006],
      ], 6, new THREE.Matrix4().makeTranslation(Math.cos(a) * rr * 0.34, Math.sin(a) * rr * 0.34, 0));
    } else {
      p.set(WF.slot);
      const c = v3(Math.cos(a) * rr * 0.7, Math.sin(a) * rr * 0.7, w - 0.041);
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 6; i++) {
        const b = (i / 6) * Math.PI * 2;
        pts.push(c.clone().add(v3(Math.cos(b) * 0.025, Math.sin(b) * 0.025, 0.002)));
      }
      facet(p, pts, v3(0, 0, 1));
    }
  }
  // centre cap
  p.set(WF.nut);
  latheZ(p, [
    [bus ? 0.09 : 0.05, w - 0.03],
    [bus ? 0.07 : 0.035, w - (bus ? 0.0 : 0.02)],
    [0.001, w + (bus ? 0.02 : -0.016)],
  ], bus ? 12 : 8, I);
}
