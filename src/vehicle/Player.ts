/**
 * The player's car or e-bike (also the race rivals): dynamics + road tracking + the
 * visual model with lights, turning wheels, a cockpit (cars) or a rider whose arms
 * follow the handlebar (e-bike).
 */
import * as THREE from 'three';
import { VehicleDynamics, type Controls, type VehicleSpec } from './Dynamics';
import { RoadTracker, type CollisionInfo } from './RoadTracker';
import type { Edge, RoadNetwork } from '../road/Network';
import { buildVehicleGeometry, drawPlate, lensMaterial, randomPlate, trimMaterial, vehicleCams, vehicleExhausts, VEHICLES, type VehicleGeometry, type VehicleKind } from './CarModel';
import { lightsMaterial, mergeLights, mergeTrim } from './InstancedVehicles';
import { buildInterior } from './models/Interior';
import { Part } from './models/Kit';
import { elbowPole, foreArmPart, glovePart, limbQuaternion, solveJoint, upperArmPart, wristFor, type RiderPose } from './models/Rider';
import { PosedParts } from './PosedParts';
import { clamp, lerp, smoothstep } from '../shared/math';

export interface PlayerOptions {
  /** false: physics only (no meshes, textures or lights; for tests) */
  visual?: boolean;
  /** false: no headlight spot (AI-driven vehicles) */
  headlight?: boolean;
  /** false: no cockpit (AI-driven cars) */
  interior?: boolean;
  /** e-bike: colour of the rider's jacket and helmet shell */
  riderColor?: number;
  /** e-bike: colour of the delivery top box (default: the rider's colour) */
  boxColor?: number;
}

/** the rider of an e-bike wears delivery yellow unless told otherwise */
const RIDER_COLOR = 0xf2c200;
/** steering wheel turn per radian of road wheel angle */
const STEERING_RATIO = 12;
/** at most this wheel rotation per frame (rad): faster, the spokes would strobe backwards */
const MAX_SPIN_STEP = 0.55;
/** the most an e-bike leans into a corner (rad) */
const MAX_LEAN = 0.6;
/** the lean is drawn a little deeper than physics says: at e-bike speeds it is shallow */
const LEAN_GAIN = 1.15;
/** an e-bike's resting height is tabulated for rolls of -ROLL_N..ROLL_N steps of ROLL_STEP (rad) */
export const ROLL_STEP = 0.05;
export const ROLL_N = 30;
/** most roll of the body (rad): a bike lying on its side */
const MAX_ROLL = ROLL_N * ROLL_STEP;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const ONE = new THREE.Vector3(1, 1, 1);
/** a left wheel: the geometry's outer face (+Z) turned outwards */
const FLIP = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, Math.PI);
const _q = new THREE.Quaternion();
const _spin = new THREE.Quaternion();
const _m = new THREE.Matrix4();

interface WheelRig {
  /** hub in body space */
  pos: THREE.Vector3;
  side: number;
  /** steered car wheel (turns about Y) */
  steer: boolean;
  radius: number;
  angle: number;
  /** e-bike: the wheel's node, rolling about Z; null: car wheels are instances of one mesh */
  spin: THREE.Object3D | null;
}

type MeshSpec = [THREE.BufferGeometry | undefined, THREE.Material, boolean];

export class Player {
  readonly dyn: VehicleDynamics;
  readonly tracker: RoadTracker;
  readonly contactStart = { x: 0, z: 0 };
  readonly group = new THREE.Group();
  readonly body = new THREE.Group();
  readonly kind: VehicleKind;
  y = 0;
  pitch = 0;
  roll = 0;
  /** extra roll of the body (rad, positive = to the right), e.g. an e-bike going down; set by the owner */
  lean = 0;
  /** an e-bike's lean into the corner (rad, positive = right), from its speed and yaw rate */
  ride = 0;
  /** e-bike: how far the body has to rise when rolled (see ROLL_STEP) to rest on its lowest point */
  private rollLift: Float32Array | null = null;
  private bounce = 0;
  private bounceV = 0;
  readonly headlight: THREE.SpotLight;
  /** head and tail lights and indicators: one mesh, lit by uniforms */
  private lights = lightsMaterial('uniform');
  /** the e-bike's headlight lens (in the handlebar fairing, turning with the bars) */
  private headMat: THREE.MeshBasicMaterial;
  readonly plate: string;
  braking = false;
  lightsOn = false;
  readonly halfLength: number;
  readonly halfWidth: number;
  lastCollision: CollisionInfo = { impact: 0, side: 0, scraping: false };
  /** -1 left, 1 right, 0 off */
  signal: -1 | 0 | 1 = 0;
  /** both sides flashing */
  hazard = false;
  private blink = 0;
  interior: THREE.Group;
  /** tailpipe tips in body space (nitro flames); the e-bike's rear hub motor */
  readonly exhausts: THREE.Vector3[];
  /** camera anchors in body space: bonnet camera (e-bike: above the headlight) and the driver's (rider's) eye */
  readonly cams: { hood: THREE.Vector3; cockpit: THREE.Vector3 };
  /** the e-bike's rider (null for cars); its arms follow the handlebar */
  readonly rider: THREE.Group | null = null;
  /** the rider's legs, body and helmeted head (hide it in a first-person view; the arms stay on the bars) */
  readonly riderTorso: THREE.Group | null = null;
  private wheels: WheelRig[] = [];
  /** car wheels: one instance per wheel */
  private wheelMesh: THREE.InstancedMesh | null = null;
  private steeringWheel: THREE.Object3D | null = null;
  /** e-bike steering head: turns about steerAxis (through its position, the pivot) */
  private steerNode: THREE.Object3D | null = null;
  private steerAxis = new THREE.Vector3(0, 1, 0);
  private pose: RiderPose | null = null;
  /** the rider's arms and gloves (right side first: upper arm, forearm, glove), posed on the CPU */
  private arms: PosedParts | null = null;
  private posedSteer = NaN;

  /**
   * opts.visual = false builds physics only (no meshes, textures or lights; for
   * tests); opts.headlight / opts.interior = false leave out the spot light and
   * the cockpit (AI-driven vehicles); opts.riderColor / boxColor dress an e-bike's rider.
   */
  constructor(
    readonly net: RoadNetwork,
    spec: VehicleSpec,
    kind: VehicleKind,
    paint: number,
    edge: Edge,
    s: number,
    opts: PlayerOptions = {},
  ) {
    this.dyn = new VehicleDynamics(spec);
    this.tracker = new RoadTracker(net, edge, s);
    this.kind = kind;
    const params = VEHICLES[kind];
    this.halfLength = params.length / 2;
    this.halfWidth = params.width / 2;
    this.headMat = lensMaterial(new THREE.Color(0.85, 0.85, 0.8));
    const p = randomPlate(Math.floor(Math.random() * 1e6));
    this.plate = p.text;
    const bike = kind === 'ebike';
    this.headlight = new THREE.SpotLight(0xfff4e0, 0, 140, bike ? 0.46 : 0.52, 0.45, 1.4);
    this.interior = new THREE.Group();
    this.group.add(this.body);
    if (opts.visual === false) {
      this.exhausts = vehicleExhausts(kind);
      this.cams = vehicleCams(kind);
    } else {
      const geo = buildVehicleGeometry(params, { animated: true });
      this.exhausts = geo.exhausts;
      this.cams = geo.cam;
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 80;
      drawPlate(c.getContext('2d')!, 0, 0, 256, 80, p.text, p.green);
      const plateTex = new THREE.CanvasTexture(c);
      plateTex.colorSpace = THREE.SRGBColorSpace;
      const plateMat = new THREE.MeshBasicMaterial({ map: plateTex });
      const trim = trimMaterial();
      if (bike) {
        const r = this.buildBike(geo, paint, plateMat, trim, opts);
        this.rider = r.rider;
        this.riderTorso = r.torso;
        this.rollLift = rollLiftTable(this.body, this.arms?.geometry);
      } else this.buildCar(geo, paint, plateMat, trim, opts);
    }
    this.placeAt(edge, s, 0, 0);
  }

  private addMeshes(parent: THREE.Object3D, list: MeshSpec[]) {
    for (const [g, m, shadow] of list) {
      if (!g || !g.index || !g.index.count) continue;
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }

  /** Car wheels: one instanced mesh (one draw call), each instance posed in poseWheels(). */
  private addCarWheels(geo: VehicleGeometry) {
    const slots = geo.wheels.filter((w) => w.geometry);
    if (!slots.length) return;
    // a material of its own: shared with plain meshes, the program would switch every frame
    const mesh = new THREE.InstancedMesh(slots[0].geometry!, trimMaterial(), slots.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.body.add(mesh);
    this.wheelMesh = mesh;
    for (const w of slots) this.wheels.push({ pos: w.pos.clone(), side: w.side, steer: w.steer, radius: w.radius, angle: 0, spin: null });
    this.poseWheels(0, 0);
    mesh.computeBoundingSphere();
    mesh.boundingSphere!.radius += 0.1;
  }

  /** E-bike wheels as separate meshes: the front one on the steering head. */
  private addBikeWheels(geo: VehicleGeometry, trim: THREE.Material, steerHead: THREE.Object3D) {
    for (const w of geo.wheels) {
      if (!w.geometry) continue;
      const spin = new THREE.Group();
      spin.position.copy(w.pos);
      const mesh = new THREE.Mesh(w.geometry, trim);
      if (w.side < 0) mesh.rotation.y = Math.PI;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      spin.add(mesh);
      (w.steer ? steerHead : this.body).add(spin);
      this.wheels.push({ pos: w.pos, side: w.side, steer: false, radius: w.radius, angle: 0, spin });
    }
  }

  private buildCar(geo: VehicleGeometry, paint: number, plateMat: THREE.Material, trim: THREE.Material, opts: PlayerOptions) {
    const paintMat = new THREE.MeshPhysicalMaterial({ color: paint, roughness: 0.32, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.08 });
    this.addMeshes(this.body, [
      [geo.body, paintMat, true],
      [geo.trim, trim, true],
      [mergeLights(geo.head, geo.tail, geo.ind), this.lights.material, false],
      [geo.plate, plateMat, false],
    ]);
    this.addCarWheels(geo);
    if (opts.interior !== false && geo.cabin) {
      const it = buildInterior(geo.cabin, geo.cam.cockpit);
      const shell = new THREE.Mesh(it.shell, trim);
      shell.receiveShadow = true;
      const column = new THREE.Group();
      column.position.copy(it.wheelPos);
      column.rotation.z = it.wheelTilt;
      const wheel = new THREE.Mesh(it.wheel, trim);
      wheel.name = 'wheel';
      wheel.receiveShadow = true;
      column.add(wheel);
      this.interior.add(shell, column);
      this.interior.visible = false;
      this.body.add(this.interior);
      this.steeringWheel = wheel;
    }
    if (opts.headlight !== false) {
      this.headlight.position.copy(geo.headlight);
      this.headlight.target.position.set(30, -1.5, 0);
      this.group.add(this.headlight, this.headlight.target);
    }
  }

  private buildBike(geo: VehicleGeometry, paint: number, plateMat: THREE.Material, trim: THREE.Material, opts: PlayerOptions) {
    const paintMat = new THREE.MeshPhysicalMaterial({ color: paint, roughness: 0.36, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.1 });
    // the rider's jacket and helmet and the top box are white geometry: their colours are baked in
    const riderColor = new THREE.Color(opts.riderColor ?? RIDER_COLOR);
    const boxColor = opts.boxColor === undefined ? riderColor : new THREE.Color(opts.boxColor);
    this.addMeshes(this.body, [
      [geo.body, paintMat, true],
      [mergeTrim([{ g: geo.trim }, ...(geo.cargo ? [{ g: geo.cargo, tint: boxColor }] : [])]), trim, true],
      [mergeLights(geo.head, geo.tail, geo.ind), this.lights.material, false],
      [geo.plate, plateMat, false],
    ]);
    // steering head: fork, fender, fairing with the headlight and dash, bars, mirrors and the front wheel
    const st = geo.steer!;
    const steer = new THREE.Group();
    steer.position.copy(st.pivot);
    const head = new THREE.Group();
    head.position.copy(st.pivot).negate();
    steer.add(head);
    this.body.add(steer);
    this.addMeshes(head, [
      [st.body, paintMat, true],
      [st.trim, trim, true],
      [st.head, this.headMat, false],
    ]);
    this.steerNode = steer;
    this.steerAxis.copy(st.axis);
    this.addBikeWheels(geo, trim, head);
    // rider: legs, body and head in one mesh; the arms and gloves (one more) reach for the grips every frame
    const rider = new THREE.Group();
    const torso = new THREE.Group();
    rider.add(torso);
    this.addMeshes(torso, [[mergeTrim([{ g: geo.rider! }, { g: geo.riderPaint!, tint: riderColor }]), trim, true]]);
    const pose = geo.riderPose!;
    this.pose = pose;
    const parts: { part: Part; tint?: THREE.Color }[] = [];
    for (const side of [1, -1]) {
      parts.push({ part: upperArmPart(new Part('upperArm', true), pose.upper), tint: riderColor });
      parts.push({ part: foreArmPart(new Part('foreArm', true), pose.fore), tint: riderColor });
      parts.push({ part: glovePart(new Part('glove', true), side) });
    }
    // bounds for any pose: an arm (with its glove) stays within upper + fore (+ 0.15) of its shoulder
    const centre = new THREE.Vector3((pose.shoulder.x + pose.grip.x) / 2, (pose.shoulder.y + pose.grip.y) / 2, 0);
    const reach = centre.distanceTo(pose.shoulder) + pose.upper + pose.fore + 0.15;
    this.arms = new PosedParts(parts, new THREE.Sphere(centre, reach));
    this.addMeshes(rider, [[this.arms.geometry, trim, true]]);
    this.body.add(rider);
    if (opts.headlight !== false) {
      // in the handlebar fairing: the beam turns with the bars. The spot itself sits just
      // ahead of the front basket, otherwise the beam's edge floodlights the basket rim.
      this.headlight.position.copy(geo.headlight).setX(0.8);
      this.headlight.target.position.set(30, -1.2, 0);
      head.add(this.headlight, this.headlight.target);
    }
    return { rider, torso };
  }

  placeAt(edge: Edge, s: number, d: number, speed: number) {
    const f = { x: 0, y: 0, z: 0, tx: 1, tz: 0, nx: 0, nz: 1, grade: 0 };
    edge.frame(s, d, f);
    this.dyn.x = f.x;
    this.dyn.z = f.z;
    this.contactStart.x = f.x;
    this.contactStart.z = f.z;
    this.dyn.psi = Math.atan2(f.tz, f.tx);
    this.dyn.vx = speed;
    this.dyn.vy = 0;
    this.dyn.r = 0;
    this.dyn.steer = 0;
    this.dyn.gear = 1;
    this.tracker.edge = edge;
    this.tracker.s = s;
    this.tracker.d = d;
    this.tracker.terminal = null;
    this.lastCollision = { impact: 0, side: 0, scraping: false };
    this.y = f.y;
    this.ride = 0;
    this.syncVisual(0);
  }

  get speedKmh() {
    return this.dyn.vx * 3.6;
  }

  step(dt: number, controls: Controls) {
    const t = this.tracker;
    const e = t.edge;
    const i = e.idx(t.s);
    const roadHeading = Math.atan2(e.tz[i], e.tx[i]);
    const grade = e.gradeAt(t.s) * Math.cos(this.dyn.psi - roadHeading);
    this.dyn.step(dt, controls, grade);
    const info = this.constrainToRoad();
    if (t.terminal) {
      // the ramp ends at a surface street: stop gently
      this.dyn.vx *= 0.9;
      this.dyn.vy *= 0.9;
    }
    this.lastCollision = info;
    this.braking = controls.brake > 0.05 && this.dyn.gear !== -1;
    return info;
  }

  /** Reproject after integration or after a vehicle contact moved the body. */
  constrainToRoad() {
    const dyn = this.dyn;
    const body = {
      x: dyn.x,
      z: dyn.z,
      psi: dyn.psi,
      halfWidth: this.halfWidth,
      halfLength: this.halfLength,
      yawRate: dyn.r,
      getVel: () => dyn.worldVelocity(),
      setVel: (vx: number, vz: number) => dyn.setWorldVelocity(vx, vz),
    };
    const info = this.tracker.update(body);
    dyn.x = body.x;
    dyn.z = body.z;
    dyn.psi = body.psi;
    dyn.r = body.yawRate;
    return info;
  }

  /** Visual update (after physics). */
  syncVisual(dt: number) {
    const t = this.tracker;
    const targetY = t.edge.yAt(t.s);
    this.y = targetY;
    // suspension: pitch from acceleration, roll from lateral acceleration, small bumps
    const k = clamp(dt * 6, 0, 1);
    const dyn = this.dyn;
    this.pitch = lerp(this.pitch, clamp(dyn.ax * 0.005, -0.035, 0.035), k);
    if (this.kind === 'ebike') {
      // two wheels lean into the corner instead: tan(lean) = lateral acceleration / g (none while going down)
      const lean = Math.atan((dyn.vx * dyn.r) / 9.81) * LEAN_GAIN * smoothstep(0.5, 3, Math.abs(dyn.vx));
      this.ride = lerp(this.ride, this.lean ? 0 : clamp(lean, -MAX_LEAN, MAX_LEAN), clamp(dt * 7, 0, 1));
    } else this.roll = lerp(this.roll, clamp(-dyn.ay * 0.006, -0.05, 0.05), k);
    this.bounceV += (-this.bounce * 160 - this.bounceV * 14) * dt;
    this.bounce += this.bounceV * dt;
    const e = t.edge;
    const i = e.idx(t.s);
    const roadHeading = Math.atan2(e.tz[i], e.tx[i]);
    const gradePitch = Math.atan(e.gradeAt(t.s) * Math.cos(dyn.psi - roadHeading));
    const roll = clamp(this.roll + this.ride + this.lean, -MAX_ROLL, MAX_ROLL);
    this.group.position.set(dyn.x, this.y, dyn.z);
    this.group.rotation.set(0, -dyn.psi, 0);
    this.body.rotation.set(roll, 0, gradePitch + this.pitch, 'YXZ');
    this.body.position.y = this.bounce + this.liftAt(roll);
    // wheels roll with the speed, the front ones steer (the e-bike's turn with its bars)
    const steer = this.dyn.steer;
    this.poseWheels(dt, steer);
    if (this.steerNode) this.poseBike(steer);
    const u = this.lights.uniforms;
    u.uTail.value.setRGB(this.braking ? 2.2 : this.lightsOn ? 0.9 : 0.35, 0.02, 0.02);
    if (this.lightsOn) u.uHead.value.setRGB(2.4, 2.35, 2.2);
    else u.uHead.value.setRGB(0.85, 0.85, 0.8);
    this.headMat.color.copy(u.uHead.value);
    this.headlight.intensity = this.lightsOn ? 900 : 0;
    this.blink += dt;
    const on = Math.floor(this.blink * 2.6) % 2 === 0 ? 1 : 0;
    u.uL.value = this.hazard || this.signal < 0 ? on : 0;
    u.uR.value = this.hazard || this.signal > 0 ? on : 0;
  }

  /** Rolls the wheels by the distance travelled; steered car wheels turn about their hubs. */
  private poseWheels(dt: number, steer: number) {
    const mesh = this.wheelMesh;
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      w.angle = (w.angle - clamp((this.dyn.vx / w.radius) * dt, -MAX_SPIN_STEP, MAX_SPIN_STEP)) % (Math.PI * 2);
      if (w.spin) w.spin.rotation.z = w.angle;
      else if (mesh) {
        _q.setFromAxisAngle(Y_AXIS, w.steer ? -steer : 0).multiply(_spin.setFromAxisAngle(Z_AXIS, w.angle));
        if (w.side < 0) _q.multiply(FLIP);
        mesh.setMatrixAt(i, _m.compose(w.pos, _q, ONE));
      }
    }
    if (mesh) mesh.instanceMatrix.needsUpdate = true;
  }

  /** E-bike: turns the steering head about its axis and puts the rider's hands on the grips. */
  private poseBike(steer: number) {
    if (steer === this.posedSteer) return;
    this.posedSteer = steer;
    const node = this.steerNode!;
    const q = node.quaternion.setFromAxisAngle(this.steerAxis, -steer);
    const pivot = node.position;
    const pose = this.pose;
    const arms = this.arms;
    if (!pose || !arms) return;
    const onBars = (p: THREE.Vector3) => p.sub(pivot).applyQuaternion(q).add(pivot);
    let k = 0;
    for (const s of [1, -1]) {
      const grip = new THREE.Vector3(pose.grip.x, pose.grip.y, s * pose.grip.z);
      const wrist = onBars(wristFor(grip, s));
      onBars(grip);
      const shoulder = new THREE.Vector3(pose.shoulder.x, pose.shoulder.y, s * pose.shoulder.z);
      const elbow = solveJoint(shoulder, wrist, pose.upper, pose.fore, elbowPole(shoulder, s));
      arms.set(k++, _m.compose(shoulder, limbQuaternion(shoulder, elbow, _q), ONE));
      arms.set(k++, _m.compose(elbow, limbQuaternion(elbow, wrist, _q), ONE));
      arms.set(k++, _m.compose(grip, q, ONE));
    }
    arms.commit();
  }

  /** How far the rolled body rises to rest on its lowest point (a bike on its side lies on its bars, not in the road). */
  private liftAt(roll: number) {
    const t = this.rollLift;
    if (!t || !roll) return 0;
    const x = roll / ROLL_STEP + ROLL_N;
    const i = clamp(Math.floor(x), 0, 2 * ROLL_N - 1);
    return lerp(t[i], t[i + 1], clamp(x - i, 0, 1));
  }

  kick(amount: number) {
    this.bounceV -= amount;
  }

  /** Steering wheel follows the steering angle (cockpit view). */
  updateInterior() {
    if (this.steeringWheel) this.steeringWheel.rotation.x = this.dyn.steer * STEERING_RATIO;
  }
}

/**
 * How far a two-wheeler rolled over about its tyre line has to rise to rest on its lowest point
 * rather than sink into the road; index i is a roll of (i - ROLL_N) * ROLL_STEP rad. Only the
 * lowest point of each 1 cm slice across the vehicle can touch the road first.
 */
export function rollLiftTable(body: THREE.Object3D, skip: THREE.BufferGeometry | undefined): Float32Array {
  const BINS = 240;
  const lowY = new Float32Array(BINS).fill(Infinity);
  const lowZ = new Float32Array(BINS);
  body.updateMatrixWorld(true);
  const inv = body.matrixWorld.clone().invert();
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  body.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || o.geometry === skip) return;
    const pos = o.geometry.getAttribute('position');
    if (!pos) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      const b = clamp(Math.floor(v.z * 100 + BINS / 2), 0, BINS - 1);
      if (v.y < lowY[b]) {
        lowY[b] = v.y;
        lowZ[b] = v.z;
      }
    }
  });
  const lift = new Float32Array(2 * ROLL_N + 1);
  for (let k = -ROLL_N; k <= ROLL_N; k++) {
    const c = Math.cos(k * ROLL_STEP);
    const s = Math.sin(k * ROLL_STEP);
    let lo = Infinity;
    for (let b = 0; b < BINS; b++) if (lowY[b] < Infinity) lo = Math.min(lo, lowY[b] * c - lowZ[b] * s);
    lift[k + ROLL_N] = lo < Infinity ? -lo : 0;
  }
  const upright = lift[ROLL_N];
  for (let i = 0; i < lift.length; i++) lift[i] = Math.max(0, lift[i] - upright);
  return lift;
}
