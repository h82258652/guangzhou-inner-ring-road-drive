/**
 * Assembles a procedural car (sedan, taxi, hatchback, SUV, MPV, van, city bus)
 * at a level of detail: body surfaces, draped details, add-ons and wheels.
 */
import * as THREE from 'three';
import type { VehicleParams } from '../CarModel';
import { designFor, type CarDesign } from './CarDesign';
import { buildBody, ghKey, hullKey } from './CarBody';
import { frontFace, lights, plates, shutLines, windows } from './CarDetails';
import { busDetails, exhausts, handles, mirrors, roofRails, spoiler, taxiSign } from './CarExtras';
import { mat, Part } from './Kit';
import { wheelPart } from './Wheel';

export interface WheelSlot {
  /** hub centre (body space) */
  pos: THREE.Vector3;
  /** +1 right (outer face +Z), -1 left */
  side: 1 | -1;
  steer: boolean;
  radius: number;
}

/** Interior anchor points for the cockpit (body space; z of the left-hand side is negative). */
export interface CabinInfo {
  /** windscreen base and top (centre line) */
  cowl: THREE.Vector3;
  roofFront: THREE.Vector3;
  /** top and base of the rear window (centre line) */
  roofRear: THREE.Vector3;
  rearBase: THREE.Vector3;
  /** A pillar half widths at the cowl and at the roof; C (D) pillar half widths at the rear window base and the roof */
  zA0: number;
  zA1: number;
  zC0: number;
  zC1: number;
  /** belt line height and the side glass half width there (at the driver) */
  belt: number;
  zBelt: number;
  /** roof height above the driver */
  roofY: number;
  /** roof / glass height on the centre line at x */
  roofAt: (x: number) => number;
}

export interface CarBuild {
  design: CarDesign;
  body: Part;
  trim: Part;
  head: Part;
  tail: Part;
  ind: Part;
  plate: Part;
  /** one wheel (hub at the origin) when the wheels are separate, else null (merged into trim) */
  wheel: Part | null;
  wheels: WheelSlot[];
  exhausts: THREE.Vector3[];
  cam: { hood: THREE.Vector3; cockpit: THREE.Vector3 };
  cabin: CabinInfo;
}

export function buildCar(P: VehicleParams, lod: 'near' | 'far', separateWheels: boolean): CarBuild {
  const D = designFor(P);
  const near = lod === 'near';
  const body = new Part('body');
  const trim = new Part('trim', true);
  const head = new Part('head');
  const tail = new Part('tail');
  const ind = new Part('ind');
  const plate = new Part('plate');
  const { hull, gh } = buildBody(D, near, body, trim);
  lights(D, near, hull, gh, head, tail, ind, trim);
  frontFace(D, near, hull, trim);
  if (near) {
    plates(D, near, hull, plate, trim);
    if (!D.bus) {
      windows(D, gh, trim);
      shutLines(D, hull, trim);
      handles(D, hull, trim);
    }
  }
  mirrors(D, near, hull, gh, body, trim, ind);
  const ex = exhausts(D, near, hull, trim);
  if (D.rails) roofRails(D, near, trim);
  if (D.sign) taxiSign(D, near, trim);
  if (D.spoiler) spoiler(D, near, body);
  if (D.bus) busDetails(D, near, hull, gh, trim);

  // wheels
  const wheels: WheelSlot[] = [];
  const zc = D.Wc - D.wheelInset - D.tyreW / 2;
  D.axles.forEach((x, i) =>
    ([1, -1] as const).forEach((side) => wheels.push({ pos: new THREE.Vector3(x, D.wr, side * zc), side, steer: i === 0, radius: D.wr })),
  );
  const wopts = { r: D.wr, width: D.tyreW, rim: D.rim, style: D.wheel, lod };
  let wheel: Part | null = null;
  if (separateWheels) wheel = wheelPart(new Part('wheel', true), wopts);
  else
    for (const w of wheels) {
      const m = mat.at(w.pos.x, w.pos.y, w.pos.z);
      if (w.side < 0) m.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
      wheelPart(trim, wopts, m);
    }

  const hx = D.cowl - 0.15;
  const cockX = D.roofF - 0.34;
  const g0 = ghKey(D, D.cowl - 0.02);
  const g1 = ghKey(D, D.roofF);
  const gm = ghKey(D, cockX);
  return {
    design: D,
    body,
    trim,
    head,
    tail,
    ind,
    plate,
    wheel,
    wheels,
    exhausts: ex,
    cam: {
      hood: new THREE.Vector3(hx, D.top(hx) + (D.bus ? 0.5 : 0.22), 0),
      cockpit: new THREE.Vector3(cockX, D.roof(cockX) - D.eye, -Math.min(0.38, D.W2 * 0.42)),
    },
    cabin: {
      cowl: new THREE.Vector3(D.cowl, D.top(D.cowl), 0),
      roofFront: new THREE.Vector3(D.roofF, D.roof(D.roofF), 0),
      roofRear: new THREE.Vector3(D.roofR, D.roof(D.roofR), 0),
      rearBase: new THREE.Vector3(D.rearBase, hullKey(D, D.rearBase).ye, 0),
      zA0: g0.z4,
      zA1: g1.z4,
      zC0: ghKey(D, D.rearBase + 0.02).z4,
      zC1: ghKey(D, D.roofR).z4,
      belt: hullKey(D, cockX).ye,
      zBelt: gm.zB,
      roofY: D.roof(cockX),
      roofAt: (x) => Math.max(D.roof(x), D.top(x)),
    },
  };
}
