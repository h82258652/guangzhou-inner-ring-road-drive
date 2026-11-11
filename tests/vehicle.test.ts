import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildVehicleGeometry, vehicleCams, vehicleExhausts, VEHICLES, type VehicleGeometry, type VehicleKind } from '../src/vehicle/CarModel';
import { Player, rollLiftTable, ROLL_N, ROLL_STEP } from '../src/vehicle/Player';
import { EBIKE, SEDAN } from '../src/vehicle/Dynamics';
import { BikeFall } from '../src/vehicle/BikeFall';
import { loadNetwork } from './helpers';

const KINDS = Object.keys(VEHICLES) as VehicleKind[];
const CARS = KINDS.filter((k) => k !== 'ebike');

const cache = new Map<string, VehicleGeometry>();
function geometry(kind: VehicleKind, lod: 'near' | 'far' = 'near', animated = false) {
  const key = `${kind}/${lod}/${animated}`;
  if (!cache.has(key)) cache.set(key, buildVehicleGeometry(VEHICLES[kind], { lod, animated }));
  return cache.get(key)!;
}

const parts = (g: VehicleGeometry) => [g.body, g.trim, g.head, g.tail, g.ind, g.plate, g.cargo, g.rider, g.riderPaint].filter((p): p is THREE.BufferGeometry => !!p);
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count / 3 : g.getAttribute('position').count / 3);
const triangles = (g: VehicleGeometry) => parts(g).reduce((a, p) => a + tris(p), 0);
function bounds(list: THREE.BufferGeometry[]) {
  const box = new THREE.Box3();
  for (const p of list) {
    if (!p.getAttribute('position').count) continue;
    p.computeBoundingBox();
    box.union(p.boundingBox!);
  }
  return box;
}

describe('licence plates', () => {
  for (const kind of KINDS) {
    it(`read left-to-right and face outwards on the ${kind}`, () => {
      const g = geometry(kind).plate;
      const pos = g.getAttribute('position');
      const uv = g.getAttribute('uv');
      const idx = g.index!;
      const p = (i: number) => new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
      const up = new THREE.Vector3(0, 1, 0);
      let plates = 0;
      for (let t = 0; t < idx.count; t += 6) {
        // first triangle of each plate quad gives the visible side
        const [a, b, c] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
        const normal = p(b).sub(p(a)).cross(p(c).sub(p(a))).normalize();
        const front = p(a).x > 0;
        // the visible side points away from the vehicle: forwards for the front plate, backwards for the rear one
        expect(normal.x).toBeCloseTo(front ? 1 : -1, 5);
        // a viewer facing the plate looks along -normal; their right-hand side is (-normal) x up
        const right = normal.clone().negate().cross(up);
        const verts = [...new Set([0, 1, 2, 3, 4, 5].map((k) => idx.getX(t + k)))];
        const u0 = verts.find((i) => uv.getX(i) === 0 && uv.getY(i) === 0)!;
        const u1 = verts.find((i) => uv.getX(i) === 1 && uv.getY(i) === 0)!;
        expect(p(u1).sub(p(u0)).dot(right)).toBeGreaterThan(kind === 'ebike' ? 0.2 : 0.4);
        // text upright: v grows upwards
        const v1 = verts.find((i) => uv.getX(i) === 0 && uv.getY(i) === 1)!;
        expect(p(v1).y).toBeGreaterThan(p(u0).y);
        plates++;
      }
      // cars carry a front and a rear plate, the e-bike a rear one only
      expect(plates).toBe(kind === 'ebike' ? 1 : 2);
      if (kind === 'ebike') expect(p(idx.getX(0)).x).toBeLessThan(-0.8);
    });
  }

  it('are left out of the far LOD', () => {
    for (const kind of CARS) expect(geometry(kind, 'far').plate.index!.count).toBe(0);
  });
});

describe('vehicle models', () => {
  for (const kind of KINDS) {
    it(`${kind}: near / far triangle budgets`, () => {
      const near = triangles(geometry(kind));
      // the bus and the e-bike (with its rider) may use a little more than a car
      expect(near).toBeLessThanOrEqual(kind === 'bus' || kind === 'ebike' ? 7000 : 6000);
      expect(near).toBeGreaterThan(3000);
      // the far model is what the traffic draws beyond ~75 m (the e-bike never appears in traffic)
      if (kind !== 'ebike') expect(triangles(geometry(kind, 'far'))).toBeLessThanOrEqual(1000);
    });

    it(`${kind}: fits its length, width and height`, () => {
      const P = VEHICLES[kind];
      for (const lod of ['near', 'far'] as const) {
        const g = geometry(kind, lod);
        const box = bounds(parts(g));
        expect(box.max.x - box.min.x).toBeCloseTo(P.length, 1);
        expect(Math.abs(box.max.x + box.min.x)).toBeLessThan(0.05);
        // standing on the ground (tyres touch y = 0)
        expect(box.min.y).toBeGreaterThan(-0.005);
        expect(box.min.y).toBeLessThan(0.005);
        // the body (paint) shell reaches the roof; a taxi sign, SUV roof rails and the bus's roof pods sit on top
        const bodyTop = bounds([g.body]).max.y;
        if (kind !== 'ebike' && kind !== 'bus') expect(Math.abs(bodyTop - P.height)).toBeLessThan(0.04);
        expect(box.max.y).toBeGreaterThan(P.height - 0.04);
        expect(box.max.y).toBeLessThan(P.height + (kind === 'taxi' ? 0.25 : 0.03));
        // symmetric; only the mirrors stick out of the collision width (a bus's on long arms)
        expect(Math.abs(box.max.z + box.min.z)).toBeLessThan(0.01);
        expect(box.max.z).toBeLessThan(P.width / 2 + (kind === 'bus' ? 0.26 : 0.14));
        expect(box.max.z).toBeGreaterThan(P.width / 2 - (kind === 'ebike' ? 0.05 : 0.02));
      }
    });

    it(`${kind}: wheels, lights, exhausts and camera anchors`, () => {
      const P = VEHICLES[kind];
      const g = geometry(kind, 'near', true);
      const car = kind !== 'ebike';
      expect(g.wheels).toHaveLength(car ? 4 : 2);
      expect(g.wheels.filter((w) => w.steer)).toHaveLength(car ? 2 : 1);
      for (const w of g.wheels) {
        expect(w.radius).toBeCloseTo(P.wheelRadius, 3);
        expect(w.pos.y).toBeCloseTo(P.wheelRadius, 3);
        // separate wheel geometry centred on its hub, rolling on the ground
        const wb = bounds([w.geometry!]);
        expect(wb.max.y).toBeCloseTo(P.wheelRadius, 2);
        expect(wb.min.y).toBeCloseTo(-P.wheelRadius, 2);
        expect(Math.abs(w.pos.z) + Math.max(wb.max.z, -wb.min.z)).toBeLessThan(P.width / 2 + 0.01);
      }
      const axles = [...new Set(g.wheels.map((w) => w.pos.x.toFixed(3)))].map(Number);
      expect(Math.max(...axles) - Math.min(...axles)).toBeCloseTo(P.wheelBase, 2);
      // the animated build leaves the wheels out of the trim
      expect(tris(g.trim)).toBeLessThan(tris(geometry(kind).trim));
      // (the e-bike's headlight turns with the bars)
      for (const lamp of [car ? g.head : g.steer!.head, g.tail]) expect(tris(lamp)).toBeGreaterThan(0);
      // indicators on both sides
      const side = g.ind.getAttribute('aSide');
      const sides = new Set<number>();
      for (let i = 0; i < side.count; i++) sides.add(side.getX(i));
      expect([...sides].sort()).toEqual([-1, 1]);
      // exhaust tips at the back, matching the geometry-free estimate
      const est = vehicleExhausts(kind);
      expect(est).toHaveLength(g.exhausts.length);
      g.exhausts.forEach((e, i) => {
        expect(e.x).toBeLessThan(car ? -P.length / 2 + 0.05 : 0);
        expect(e.distanceTo(est[i])).toBeLessThan(0.04);
      });
      if (car && kind !== 'bus') expect(g.exhausts.length).toBeGreaterThan(0);
      // cameras inside the vehicle's box, above the belt
      const cams = vehicleCams(kind);
      expect(cams.hood.distanceTo(g.cam.hood)).toBeLessThan(1e-6);
      expect(cams.cockpit.distanceTo(g.cam.cockpit)).toBeLessThan(1e-6);
      for (const c of [cams.hood, cams.cockpit]) {
        expect(Math.abs(c.x)).toBeLessThan(P.length / 2);
        expect(c.y).toBeGreaterThan(P.belt);
        expect(c.y).toBeLessThan(P.height + 0.1);
      }
      if (car) {
        // left-hand drive
        expect(cams.cockpit.z).toBeLessThan(-0.2);
        expect(g.cabin).toBeDefined();
      }
    });
  }

  it('the e-bike carries a rider with a helmet, posed on the bike', () => {
    const g = geometry('ebike');
    expect(g.rider && tris(g.rider)).toBeGreaterThan(500);
    expect(g.riderPaint && tris(g.riderPaint)).toBeGreaterThan(300);
    expect(g.cargo && tris(g.cargo)).toBeGreaterThan(0);
    expect(g.riderPose).toBeDefined();
    const rider = bounds([g.rider!, g.riderPaint!]);
    // helmet on top, feet on the footboard, inside the collision box
    expect(rider.max.y).toBeCloseTo(VEHICLES.ebike.height, 1);
    expect(rider.min.y).toBeGreaterThan(0.25);
    expect(rider.max.z).toBeLessThan(VEHICLES.ebike.width / 2);
    // the rider's colour comes from the material: jacket and helmet shell are white
    const col = g.riderPaint!.getAttribute('color');
    for (let i = 0; i < col.count; i += 37) expect(col.getX(i)).toBeGreaterThan(0.8);
    // animated: arms left out (posed at runtime), steering parts separate
    const a = geometry('ebike', 'near', true);
    expect(tris(a.rider!) + tris(a.riderPaint!)).toBeLessThan(tris(g.rider!) + tris(g.riderPaint!));
    expect(a.steer).toBeDefined();
    expect(tris(a.steer!.trim)).toBeGreaterThan(0);
    expect(tris(a.steer!.head)).toBeGreaterThan(0);
    expect(a.steer!.axis.length()).toBeCloseTo(1, 5);
    // the headlight sits on the steering head
    expect(a.headlight.y).toBeGreaterThan(0.8);
    expect(g.steer).toBeUndefined();
  });

  it('far models keep the paint, lights and indicators', () => {
    for (const kind of CARS) {
      const g = geometry(kind, 'far');
      for (const p of [g.body, g.trim, g.head, g.tail, g.ind]) expect(tris(p)).toBeGreaterThan(0);
      expect(g.lod).toBe('far');
    }
  });
});

describe('e-bike lean and fall', () => {
  it('lies on its side on the road, not in it', () => {
    const g = geometry('ebike');
    const list = [g.body, g.trim, g.cargo!, g.rider!, g.riderPaint!];
    const body = new THREE.Group();
    for (const p of list) body.add(new THREE.Mesh(p));
    const lift = rollLiftTable(body, undefined);
    expect(lift[ROLL_N]).toBe(0);
    const lowest = (roll: number) => {
      const c = Math.cos(roll);
      const s = Math.sin(roll);
      let lo = Infinity;
      for (const p of list) {
        const pos = p.getAttribute('position');
        for (let i = 0; i < pos.count; i++) lo = Math.min(lo, pos.getY(i) * c - pos.getZ(i) * s);
      }
      return lo;
    };
    const upright = lowest(0);
    for (const k of [-27, -8, 8, 27]) {
      // rolled and lifted, the lowest point is back on the road
      expect(Math.abs(lowest(k * ROLL_STEP) + lift[ROLL_N + k] - upright)).toBeLessThan(0.015);
    }
    // leaning, it rolls onto the edge of its tyres; on its side it rests on its bars, box and footboard
    expect(lift[ROLL_N + 8]).toBeLessThan(0.05);
    expect(lift[ROLL_N + 27]).toBeGreaterThan(0.05);
  });

  it('leans into corners; going down takes over from the lean', () => {
    const net = loadNetwork();
    const at = net.atLineS('A', 1000);
    const bike = new Player(net, EBIKE, 'ebike', 0, at.edge, at.s, { visual: false });
    const settle = (p: Player, vx: number, r: number, lean = 0) => {
      p.dyn.vx = vx;
      p.dyn.r = r;
      p.lean = lean;
      for (let i = 0; i < 90; i++) p.syncVisual(1 / 60);
      return p.body.rotation.x;
    };
    // a right-hand bend at 50 km/h: tan(lean) = v·r / g, drawn a little deeper
    const v = 50 / 3.6;
    const r = 0.25;
    const right = settle(bike, v, r);
    expect(right).toBeGreaterThan(Math.atan((v * r) / 9.81));
    expect(right).toBeLessThan(Math.atan((v * r) / 9.81) * 1.3);
    expect(settle(bike, v, -r)).toBeCloseTo(-right, 3);
    // never deeper than the cap, and upright when standing
    expect(settle(bike, v, 3)).toBeCloseTo(0.6, 3);
    expect(settle(bike, 0, 0.5)).toBeCloseTo(0, 3);
    // knocked over to the right in a left-hand bend: the fall takes over
    const fall = new BikeFall();
    fall.trigger(1);
    for (let t = 0; t < 1; t += 1 / 60) fall.update(1 / 60);
    expect(fall.roll()).toBeGreaterThan(1.2);
    expect(settle(bike, v, -r, fall.roll())).toBeCloseTo(fall.roll(), 3);
    expect(bike.ride).toBeCloseTo(0, 3);
    // back on its wheels
    fall.reset();
    bike.lean = fall.roll();
    bike.placeAt(at.edge, at.s, 0, 0);
    expect(bike.body.rotation.x).toBe(0);
    // cars do not lean in: they roll a little outwards on their springs
    const car = new Player(net, SEDAN, 'sedan', 0, at.edge, at.s, { visual: false });
    car.dyn.ay = 6;
    const roll = settle(car, v, r);
    expect(roll).toBeLessThan(0);
    expect(roll).toBeGreaterThan(-0.06);
  });
});
