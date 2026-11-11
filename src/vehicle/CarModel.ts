/**
 * Procedural vehicle models (no external brands) and Guangzhou licence plates (粤A).
 * Cars: lofted hull with wheel arches and wells, glasshouse with tumblehome, glass
 * and pillars, draped light clusters, grille, bumpers, mirrors, handles, shut lines,
 * lathed wheels with spoked rims (models/Car*.ts). The e-bike ("电鸡") with its rider
 * is built in models/Ebike.ts and models/Rider.ts. Local frame: +X forward, +Y up,
 * +Z right; origin on the ground at the vehicle centre.
 */
import * as THREE from 'three';
import { mulberry32 } from '../shared/math';
import { buildCar, type CabinInfo } from './models/Car';
import { designFor } from './models/CarDesign';
import { addWheel, buildEbike, EBIKE } from './models/Ebike';
import { Part } from './models/Kit';
import type { RiderPose } from './models/Rider';
import { wheelPart } from './models/Wheel';

export type VehicleKind = 'sedan' | 'suv' | 'taxi' | 'mpv' | 'hatch' | 'bus' | 'van' | 'ebike';

export interface VehicleParams {
  kind: VehicleKind;
  length: number;
  width: number;
  height: number;
  clearance: number;
  /** belt line (bottom of the side windows) */
  belt: number;
  /** bonnet height at the windscreen */
  hood: number;
  /** cabin start/end as fraction of half length (-1 rear .. 1 front) */
  cabinRear: number;
  cabinFront: number;
  roofRear: number;
  roofFront: number;
  wheelBase: number;
  wheelRadius: number;
  boxy: number;
}

export const VEHICLES: Record<VehicleKind, VehicleParams> = {
  sedan: { kind: 'sedan', length: 4.75, width: 1.82, height: 1.46, clearance: 0.17, belt: 0.93, hood: 0.82, cabinRear: -0.66, cabinFront: 0.36, roofRear: -0.36, roofFront: 0.06, wheelBase: 2.78, wheelRadius: 0.32, boxy: 0.25 },
  taxi: { kind: 'taxi', length: 4.68, width: 1.78, height: 1.48, clearance: 0.16, belt: 0.92, hood: 0.8, cabinRear: -0.64, cabinFront: 0.36, roofRear: -0.36, roofFront: 0.06, wheelBase: 2.7, wheelRadius: 0.31, boxy: 0.25 },
  hatch: { kind: 'hatch', length: 4.2, width: 1.76, height: 1.5, clearance: 0.16, belt: 0.95, hood: 0.84, cabinRear: -0.9, cabinFront: 0.3, roofRear: -0.78, roofFront: 0.0, wheelBase: 2.6, wheelRadius: 0.31, boxy: 0.35 },
  suv: { kind: 'suv', length: 4.7, width: 1.9, height: 1.72, clearance: 0.21, belt: 1.08, hood: 1.0, cabinRear: -0.88, cabinFront: 0.32, roofRear: -0.8, roofFront: 0.02, wheelBase: 2.8, wheelRadius: 0.36, boxy: 0.6 },
  mpv: { kind: 'mpv', length: 5.0, width: 1.88, height: 1.82, clearance: 0.17, belt: 1.02, hood: 0.95, cabinRear: -0.95, cabinFront: 0.5, roofRear: -0.9, roofFront: 0.22, wheelBase: 3.0, wheelRadius: 0.33, boxy: 0.75 },
  van: { kind: 'van', length: 5.3, width: 1.95, height: 2.2, clearance: 0.18, belt: 1.05, hood: 1.0, cabinRear: -0.98, cabinFront: 0.6, roofRear: -0.98, roofFront: 0.35, wheelBase: 3.2, wheelRadius: 0.34, boxy: 0.95 },
  bus: { kind: 'bus', length: 12, width: 2.5, height: 3.15, clearance: 0.3, belt: 1.25, hood: 1.2, cabinRear: -0.99, cabinFront: 0.995, roofRear: -0.99, roofFront: 0.98, wheelBase: 6.0, wheelRadius: 0.5, boxy: 1 },
  // collision box of the e-bike with its rider (the rider's helmet tops out at the height)
  ebike: { kind: 'ebike', length: 1.84, width: 0.72, height: 1.72, clearance: 0.12, belt: 0.8, hood: 1.0, cabinRear: -1, cabinFront: 1, roofRear: -1, roofFront: 1, wheelBase: 1.28, wheelRadius: 0.24, boxy: 0 },
};

/** A wheel position; `geometry` is set when the wheels are built separately (animated), else null (merged into trim). */
export interface WheelSlot {
  /** hub centre in body space */
  pos: THREE.Vector3;
  /** +1 right (geometry's outer face +Z as built), -1 left (turn the geometry by PI about Y) */
  side: 1 | -1;
  /** front (steered) wheel */
  steer: boolean;
  radius: number;
  /** wheel centred on its hub, axle along Z, outer face +Z (trim attributes) */
  geometry: THREE.BufferGeometry | null;
}

export interface VehicleGeometry {
  body: THREE.BufferGeometry; // paint (white => instance / material colour)
  trim: THREE.BufferGeometry; // glass, tyres, rims, plastics, chrome (vertex colours + aMat: roughness, metalness, emission)
  head: THREE.BufferGeometry; // headlights (vertex colour = relative intensity, DRL lines)
  tail: THREE.BufferGeometry; // tail/brake lights (vertex colour = relative intensity, LED lines)
  ind: THREE.BufferGeometry; // turn indicators (aSide attribute: -1 left, 1 right)
  plate: THREE.BufferGeometry; // licence plate quads (uv mapped); empty for the far LOD
  params: VehicleParams;
  lod: 'near' | 'far';
  wheels: WheelSlot[];
  /** tailpipe tips (body space) for nitro flames; the e-bike's rear hub motor */
  exhausts: THREE.Vector3[];
  /** camera anchors (body space): bonnet camera and driver's / rider's eye */
  cam: { hood: THREE.Vector3; cockpit: THREE.Vector3 };
  /** headlight spot position (body space) */
  headlight: THREE.Vector3;
  /** cockpit anchor points (cars) */
  cabin?: CabinInfo;
  /** e-bike only: delivery box shell (white, tinted), rider (vertex colours) and rider jacket + helmet shell (white, tinted) */
  cargo?: THREE.BufferGeometry;
  rider?: THREE.BufferGeometry;
  riderPaint?: THREE.BufferGeometry;
  riderPose?: RiderPose;
  /** e-bike steering parts (animated builds): turn about `axis` through `pivot` */
  steer?: { body: THREE.BufferGeometry; trim: THREE.BufferGeometry; head: THREE.BufferGeometry; pivot: THREE.Vector3; axis: THREE.Vector3 };
}

export interface BuildOptions {
  /** 'near' (default, detailed) or 'far' (≤ ~1000 triangles) */
  lod?: 'near' | 'far';
  /**
   * Separate moving parts: wheels (then `wheels[i].geometry` is set and trim has no wheels), the
   * e-bike's steering parts (`steer`) and the rider's arms (left out, posed at runtime).
   */
  animated?: boolean;
}

export function buildVehicleGeometry(P: VehicleParams, opts: BuildOptions = {}): VehicleGeometry {
  const lod = opts.lod ?? 'near';
  const animated = !!opts.animated;
  if (P.kind === 'ebike') return buildEbikeGeometry(P, lod, animated);
  const c = buildCar(P, lod, animated);
  const wheel = c.wheel ? c.wheel.build({ color: true }) : null;
  const D = c.design;
  return {
    body: c.body.build(),
    trim: c.trim.build({ color: true }),
    head: c.head.build({ color: true }),
    tail: c.tail.build({ color: true }),
    ind: c.ind.build({ side: true }),
    plate: c.plate.build(),
    params: P,
    lod,
    wheels: c.wheels.map((w) => ({ ...w, geometry: wheel })),
    exhausts: c.exhausts,
    cam: c.cam,
    headlight: new THREE.Vector3(D.L2 - 0.25, (D.head.yIn[0] + D.head.yOut[1]) / 2, 0),
    cabin: c.cabin,
  };
}

function buildEbikeGeometry(P: VehicleParams, lod: 'near' | 'far', animated: boolean): VehicleGeometry {
  const e = buildEbike(lod, animated, !animated);
  let wf: THREE.BufferGeometry | null = null;
  let wr: THREE.BufferGeometry | null = null;
  if (animated) {
    wf = wheelPart(new Part('wheel', true), e.wheelF).build({ color: true });
    wr = wheelPart(new Part('wheel', true), e.wheelR).build({ color: true });
  } else {
    addWheel(e.trim, e.wheelF, EBIKE.axleF);
    addWheel(e.trim, e.wheelR, EBIKE.axleR);
  }
  const pose = e.pose;
  return {
    body: e.body.build(),
    trim: e.trim.build({ color: true }),
    head: e.head.build({ color: true }),
    tail: e.tail.build({ color: true }),
    ind: e.ind.build({ side: true }),
    plate: e.plate.build(),
    params: P,
    lod,
    wheels: [
      { pos: new THREE.Vector3(EBIKE.axleF, EBIKE.wr, 0), side: 1, steer: true, radius: EBIKE.wr, geometry: wf },
      { pos: new THREE.Vector3(EBIKE.axleR, EBIKE.wr, 0), side: 1, steer: false, radius: EBIKE.wr, geometry: wr },
    ],
    exhausts: [new THREE.Vector3(EBIKE.axleR, EBIKE.wr, 0.07)],
    cam: vehicleCams('ebike'),
    headlight: EBIKE.headlight.clone(),
    cargo: e.cargo.build({ color: true }),
    rider: e.rider.build({ color: true }),
    riderPaint: e.riderPaint.build({ color: true }),
    riderPose: pose,
    steer: animated
      ? { body: e.steerBody.build(), trim: e.steerTrim.build({ color: true }), head: e.steerHead.build({ color: true }), pivot: EBIKE.pivot.clone(), axis: EBIKE.axis.clone() }
      : undefined,
  };
}

/**
 * Camera anchors in body space without building the geometry: `hood` just above the bonnet in front
 * of the windscreen (e-bike: above the headlight), `cockpit` at the driver's eye (left-hand drive;
 * e-bike: the rider's eye).
 */
export function vehicleCams(kind: VehicleKind): { hood: THREE.Vector3; cockpit: THREE.Vector3 } {
  if (kind === 'ebike') return { hood: new THREE.Vector3(0.47, 1.16, 0), cockpit: new THREE.Vector3(-0.03, 1.6, 0) };
  const D = designFor(VEHICLES[kind]);
  const hx = D.cowl - 0.15;
  const cx = D.roofF - 0.34;
  return {
    hood: new THREE.Vector3(hx, D.top(hx) + (D.bus ? 0.5 : 0.22), 0),
    cockpit: new THREE.Vector3(cx, D.roof(cx) - D.eye, -Math.min(0.38, D.W2 * 0.42)),
  };
}

/** Tailpipe tips (e-bike: the rear hub motor) without building the geometry; within ~2 cm of `exhausts`. */
export function vehicleExhausts(kind: VehicleKind): THREE.Vector3[] {
  if (kind === 'ebike') return [new THREE.Vector3(EBIKE.axleR, EBIKE.wr, 0.07)];
  const D = designFor(VEHICLES[kind]);
  return D.exhausts.map((z) => new THREE.Vector3(-D.L2, D.bot(-D.L2) + 0.06, z));
}

/**
 * Trim material: vertex colours with per-vertex roughness / metalness / emission from the aMat
 * attribute (glass, chrome, rubber, LEDs in one draw call).
 */
export function trimMaterial(params: THREE.MeshStandardMaterialParameters = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, ...params });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aMat;\nvarying vec3 vMat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMat;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= vMat.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vMat.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vMat.z;');
  };
  m.customProgramCacheKey = () => 'vehicle-trim';
  return m;
}

/** Unlit lens material for head / tail lights; the colour (or instance colour) sets the brightness. */
export function lensMaterial(color: THREE.ColorRepresentation = 0xffffff) {
  return new THREE.MeshBasicMaterial({ color, vertexColors: true, toneMapped: false });
}

/**
 * Amber indicator material. Vertices carry aSide (-1 left / 1 right); the lit
 * state comes from an instanced aInd (x = left, y = right) or uniforms uL / uR.
 */
export function indicatorMaterial(mode: 'instanced' | 'uniform') {
  const uniforms = { uL: { value: 0 }, uR: { value: 0 } };
  const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.25, 0.12), toneMapped: false });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const decl = mode === 'instanced' ? 'attribute vec2 aInd;' : 'uniform float uL;\nuniform float uR;';
    const lit = mode === 'instanced' ? 'vOn = aSide < 0.0 ? aInd.x : aInd.y;' : 'vOn = aSide < 0.0 ? uL : uR;';
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aSide;\n${decl}\nvarying float vOn;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${lit}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vOn;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.06, 1.0, vOn);');
  };
  material.customProgramCacheKey = () => 'indicator-' + mode;
  return { material, uniforms };
}

/* ---------------- licence plates ---------------- */

const PLATE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function randomPlate(seed: number): { text: string; green: boolean } {
  const r = mulberry32(seed);
  const green = r() < 0.32; // new-energy vehicles are common in Guangzhou
  let s = '';
  if (green) {
    s = (r() < 0.8 ? 'D' : 'F') + PLATE_LETTERS[Math.floor(r() * PLATE_LETTERS.length)];
    for (let i = 0; i < 4; i++) s += Math.floor(r() * 10);
  } else {
    for (let i = 0; i < 5; i++) s += r() < 0.3 ? PLATE_LETTERS[Math.floor(r() * PLATE_LETTERS.length)] : Math.floor(r() * 10);
  }
  return { text: '粤A·' + s, green };
}

/** Plate atlas: 8x8 plates on a 1024x512 canvas; returns texture and uv offsets. */
export function plateAtlas(count = 64, seed = 1) {
  const cols = 8;
  const rows = Math.ceil(count / cols);
  const cw = 128;
  const ch = 64;
  const canvas = document.createElement('canvas');
  canvas.width = cols * cw;
  canvas.height = rows * ch;
  const g = canvas.getContext('2d')!;
  const plates: { text: string; green: boolean }[] = [];
  for (let i = 0; i < count; i++) {
    const p = randomPlate(seed * 1000 + i);
    plates.push(p);
    const x = (i % cols) * cw;
    const y = Math.floor(i / cols) * ch;
    drawPlate(g, x, y, cw, ch, p.text, p.green);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, cols, rows, plates };
}

export function drawPlate(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, text: string, green: boolean) {
  if (green) {
    const grad = g.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, '#e9f7ea');
    grad.addColorStop(1, '#3bb26a');
    g.fillStyle = grad;
  } else g.fillStyle = '#1446c4';
  g.fillRect(x + 2, y + 2, w - 4, h - 4);
  g.strokeStyle = green ? '#222' : '#fff';
  g.lineWidth = 2;
  g.strokeRect(x + 5, y + 5, w - 10, h - 10);
  g.fillStyle = green ? '#111' : '#fff';
  g.font = `bold ${Math.round(h * 0.5)}px "Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x + w / 2, y + h / 2 + 1, w - 12);
}

/* ---------------- paint palette ---------------- */

export const PAINT_COLORS = [
  0xf2f2f0, 0xf2f2f0, 0xf2f2f0, 0xdedede, 0x1b1c1e, 0x1b1c1e, 0x2a2d31, 0x7d8288, 0xa9adb2, 0x9aa3ab, 0x23355f, 0x6e1c1c, 0x8a6d4e, 0x3f4b3a, 0xc7c2b6,
];
export const TAXI_COLOR = 0x5aa7e0;

