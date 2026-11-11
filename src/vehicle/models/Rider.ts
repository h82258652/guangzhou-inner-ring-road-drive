/**
 * The e-bike rider: helmet (一盔), jacket, trousers, gloves and trainers, seated
 * with the feet on the footboard and the hands on the grips. Limbs are posed
 * with two-bone IK so that the arms can follow the handlebar at runtime.
 * Two parts: `skin` (vertex colours: face, trousers, shoes, gloves, visor) and
 * `paint` (jacket and helmet shell in white, tinted by a material colour).
 */
import * as THREE from 'three';
import { box, ellipsoid, finish, grid, limb, mat, Part, roundBox, type V3 } from './Kit';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export const RF = {
  skin: finish(0xc79a7c, 0.7, 0),
  trousers: finish(0x2a3140, 0.85, 0),
  shoe: finish(0xd9d9d6, 0.7, 0),
  sole: finish(0x2a2a2a, 0.9, 0),
  glove: finish(0x18191b, 0.75, 0),
  visor: finish(0x1a232d, 0.06, 0.4),
  strap: finish(0x111111, 0.8, 0),
  hair: finish(0x15110e, 0.9, 0),
  jacket: finish(0xffffff, 0.78, 0),
  shell: finish(0xffffff, 0.28, 0.1),
  stripe: finish(0xd8d8d8, 0.35, 0.3),
};

/** Seated pose: joint positions in bike space (right side; mirror z for the left). */
export interface RiderPose {
  hip: V3;
  ankle: V3;
  toe: V3;
  pelvis: V3;
  chest: V3;
  shoulder: V3;
  neck: V3;
  head: V3;
  /** grip centre (right hand) */
  grip: V3;
  thigh: number;
  shin: number;
  upper: number;
  fore: number;
}

export function riderPose(grip: V3, floorY: number, seatY: number): RiderPose {
  const hipX = -0.25;
  return {
    hip: v3(hipX, seatY + 0.07, 0.1),
    ankle: v3(0.15, floorY + 0.085, 0.145),
    toe: v3(0.31, floorY + 0.03, 0.15),
    pelvis: v3(hipX, seatY + 0.1, 0),
    chest: v3(hipX + 0.06, seatY + 0.42, 0),
    shoulder: v3(hipX + 0.1, seatY + 0.56, 0.19),
    neck: v3(hipX + 0.11, seatY + 0.62, 0),
    head: v3(hipX + 0.13, seatY + 0.72, 0),
    grip: grip.clone(),
    thigh: 0.44,
    shin: 0.43,
    upper: 0.3,
    fore: 0.27,
  };
}

/** Two-bone IK: the joint between a (root) and b (end) for bone lengths l1, l2, bending towards `pole`. */
export function solveJoint(a: V3, b: V3, l1: number, l2: number, pole: V3): V3 {
  const ab = v3().subVectors(b, a);
  let d = ab.length();
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4);
  const dir = ab.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const p = v3().subVectors(pole, a);
  p.addScaledVector(dir, -p.dot(dir));
  if (p.lengthSq() < 1e-10) p.set(0, 1, 0);
  p.normalize();
  return a.clone().addScaledVector(dir, x).addScaledVector(p, h);
}

/** Wrist position for a grip (the hand wraps the grip slightly behind and above its centre). */
export function wristFor(grip: V3, side: number) {
  return grip.clone().add(v3(-0.055, 0.03, -side * 0.035));
}

/** Pole for the elbows: outwards and down. */
export function elbowPole(shoulder: V3, side: number) {
  return shoulder.clone().add(v3(-0.15, -0.6, side * 0.35));
}

/** Upper arm (sleeve) along +Y from the shoulder (origin) to the elbow at y = len. */
export function upperArmPart(part: Part, len: number) {
  part.set(RF.jacket);
  limb(part, v3(0, 0, 0), v3(0, len, 0), 0.058, 0.048, 9, 2);
  return part;
}

/** Forearm (sleeve) along +Y from the elbow to the wrist at y = len. */
export function foreArmPart(part: Part, len: number) {
  part.set(RF.jacket);
  limb(part, v3(0, 0, 0), v3(0, len - 0.02, 0), 0.047, 0.04, 9, 2);
  return part;
}

/** Glove around a grip: local frame at the grip centre, grip axis along Z, fingers wrapping towards +X. */
export function glovePart(part: Part, side: number) {
  part.set(RF.glove);
  roundBox(part, [0.09, 0.08, 0.1], 0.035, mat.at(-0.012, 0.012, 0), 1);
  box(part, [0.05, 0.045, 0.07], mat.trs(-0.06, 0.035, -side * 0.025, 0, 0, 0.5));
  return part;
}

/** Torso: elliptic sections lofted along the spine (pelvis -> chest -> shoulders), closed at both ends. */
function torso(part: Part, pose: RiderPose) {
  const spine = [
    { c: pose.pelvis.clone().add(v3(0.0, -0.06, 0)), a: 0.115, b: 0.15 },
    { c: pose.pelvis.clone().add(v3(0.01, 0.02, 0)), a: 0.125, b: 0.17 },
    { c: pose.pelvis.clone().lerp(pose.chest, 0.5), a: 0.115, b: 0.155 },
    { c: pose.chest.clone(), a: 0.125, b: 0.18 },
    { c: pose.chest.clone().lerp(pose.neck, 0.55), a: 0.11, b: 0.205 },
    { c: pose.neck.clone().add(v3(-0.01, -0.03, 0)), a: 0.085, b: 0.165 },
    { c: pose.neck.clone().add(v3(0.0, 0.0, 0)), a: 0.055, b: 0.07 },
  ];
  const n = 14;
  const rows: V3[][] = [];
  const bottom = spine[0].c.clone().add(v3(0, -0.02, 0));
  rows.push(new Array(n).fill(0).map(() => bottom.clone()));
  for (const s of spine) {
    const row: V3[] = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      const c = Math.cos(t);
      const sn = Math.sin(t);
      // squarish section: x depth (front +), z width
      const ex = Math.sign(c) * Math.abs(c) ** 0.8;
      const ez = Math.sign(sn) * Math.abs(sn) ** 0.75;
      row.push(v3(s.c.x + ex * s.a, s.c.y, s.c.z + ez * s.b));
    }
    rows.push(row);
  }
  const top = spine[spine.length - 1].c.clone().add(v3(0, 0.02, 0));
  rows.push(new Array(n).fill(0).map(() => top.clone()));
  grid(rows, () => ({ part, f: null }), { wrap: true, crease: 70 });
}

export interface RiderParts {
  skin: Part;
  paint: Part;
}

/** Builds the rider; with arms = false the arms and gloves are left out (posed at runtime). */
export function buildRider(pose: RiderPose, arms: boolean, near: boolean): RiderParts {
  const skin = new Part('rider', true);
  const paint = new Part('riderPaint', true);
  const radial = near ? 9 : 6;
  // legs
  for (const s of [1, -1]) {
    const m = (p: V3) => v3(p.x, p.y, p.z * s);
    const hip = m(pose.hip);
    const ankle = m(pose.ankle);
    const knee = solveJoint(hip, ankle, pose.thigh, pose.shin, hip.clone().add(v3(0.6, 0.5, s * 0.08)));
    skin.set(RF.trousers);
    limb(skin, hip, knee, 0.085, 0.06, radial, 2);
    limb(skin, knee, ankle, 0.058, 0.045, radial, 2);
    // trainers: from heel to toe on the footboard
    const toe = m(pose.toe);
    const heel = ankle.clone().add(v3(-0.06, -0.06, 0));
    const len = toe.distanceTo(heel) + 0.06;
    const mid = heel.clone().lerp(toe, 0.5);
    const ang = Math.atan2(toe.y - heel.y, toe.x - heel.x);
    skin.set(RF.shoe);
    roundBox(skin, [len, 0.07, 0.1], 0.03, mat.trs(mid.x, mid.y + 0.012, mid.z, 0, 0, ang), near ? 2 : 1);
    skin.set(RF.sole);
    box(skin, [len + 0.006, 0.022, 0.104], mat.trs(mid.x, mid.y - 0.025, mid.z, 0, 0, ang));
  }
  // torso and neck
  paint.set(RF.jacket);
  torso(paint, pose);
  skin.set(RF.skin);
  limb(skin, pose.neck.clone().add(v3(0, -0.02, 0)), pose.head.clone().add(v3(-0.01, -0.06, 0)), 0.045, 0.045, radial, 1);
  // head with face, helmet shell, visor and chin strap
  ellipsoid(skin, [0.095, 0.11, 0.085], mat.at(pose.head.x, pose.head.y, pose.head.z), near ? 12 : 8, near ? 8 : 6);
  paint.set(RF.shell);
  ellipsoid(paint, [0.142, 0.135, 0.125], mat.trs(pose.head.x - 0.012, pose.head.y + 0.015, pose.head.z, 0, 0, 0.12), near ? 16 : 9, near ? 7 : 5, Math.PI * 0.56);
  // visor: a band of the shell's front below the brim
  skin.set(RF.visor);
  ellipsoid(skin, [0.146, 0.14, 0.13], mat.trs(pose.head.x - 0.008, pose.head.y + 0.012, pose.head.z, 0, 0, 0.12), near ? 10 : 5, near ? 3 : 2, Math.PI * 0.2, Math.PI * 0.5, Math.PI - 0.95, 1.9);
  if (near) {
    skin.set(RF.strap);
    for (const s of [1, -1]) limb(skin, v3(pose.head.x - 0.02, pose.head.y - 0.02, s * 0.085), v3(pose.head.x + 0.02, pose.head.y - 0.12, s * 0.04), 0.006, 0.006, 4, 0);
  }
  if (arms)
    for (const s of [1, -1]) {
      const m = (p: V3) => v3(p.x, p.y, p.z * s);
      const sh = m(pose.shoulder);
      const grip = m(pose.grip);
      const wrist = wristFor(grip, s);
      const elbow = solveJoint(sh, wrist, pose.upper, pose.fore, elbowPole(sh, s));
      placeLimb(paint, sh, elbow, (p) => upperArmPart(p, pose.upper));
      placeLimb(paint, elbow, wrist, (p) => foreArmPart(p, pose.fore));
      const g = new Part('glove', true);
      glovePart(g, s);
      skin.merge(g, mat.at(grip.x, grip.y, grip.z));
    }
  return { skin, paint };
}

/** Orientation taking +Y to the direction a -> b. */
export function limbQuaternion(a: V3, b: V3, out = new THREE.Quaternion()) {
  return out.setFromUnitVectors(v3(0, 1, 0), v3().subVectors(b, a).normalize());
}

function placeLimb(part: Part, a: V3, b: V3, build: (p: Part) => Part) {
  const p = build(new Part('limb', true));
  const m = new THREE.Matrix4().compose(a, limbQuaternion(a, b), v3(1, 1, 1));
  part.merge(p, m);
}
