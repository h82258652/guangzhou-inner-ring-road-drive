import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { loadNetwork } from './helpers';
import { newFrame, type Edge } from '../src/road/Network';
import { type Car, Traffic, type PlayerProxy } from '../src/traffic/Traffic';
import type { LineId } from '../src/shared/types';
import { fromLeftEdge } from '../src/race/RaceDriver';
import { obbOverlap, trafficBox } from '../src/vehicle/Collision';

const net = loadNetwork();

/** Drives a virtual player along a line at 60 km/h and records what the traffic does around it. */
function simulate(line: LineId, seconds: number) {
  const traffic = new Traffic(net, { render: false });
  let ps = 200;
  traffic.populate(line, ps);
  const exitEdges = new Map(net.exits.map((x) => [x.edge, x]));
  const entranceEdges = new Set(net.entrances.map((x) => x.edge));
  const prev = new Map<number, Edge>();
  const focus = new THREE.Vector3();
  const f = newFrame();
  const out = { exitsTaken: 0, exitsAbandoned: 0, rampEndsReached: 0, merges: 0, entrancesPassed: 0, entrancesWithTraffic: 0, timedMerges: 0, timedMergesInView: 0 };
  const passed = new Map<number, boolean>();
  const joined: { id: number; from: number; t: number }[] = [];
  const dt = 1 / 30;
  const v = 60 / 3.6;
  const L = net.lines[line].length;
  for (let t = 0; t < seconds; t += dt) {
    ps += v * dt;
    const loc = net.atLineS(line, ps);
    const d = loc.edge.laneCenter(loc.s, 1);
    loc.edge.frame(loc.s, d, f);
    focus.set(f.x, loc.edge.yAt(loc.s), f.z);
    const player: PlayerProxy = { edge: loc.edge, s: loc.s, d, v, len: 4.7, width: 1.8, x: f.x, z: f.z, heading: Math.atan2(f.tz, f.tx) };
    traffic.update(dt, player, focus);
    const alive = new Set<number>();
    for (const c of traffic.cars) {
      alive.add(c.id);
      const p = prev.get(c.id);
      if (!p) continue;
      if (p.kind === 'main' && exitEdges.has(c.edge.id)) out.exitsTaken++;
      // (exits onto 东濠涌高架 do lead back onto the same line, at the far end of the viaduct)
      const x = exitEdges.get(p.id);
      if (x && x.terminals.length && c.edge.kind === 'main' && c.edge.line === x.line) out.exitsAbandoned++;
      if (entranceEdges.has(p.id) && c.edge.kind === 'main') {
        out.merges++;
        joined.push({ id: c.id, from: p.id, t });
        // cars fed in for the player: they should join just ahead of (or next to) the player
        if (c.meet && c.edge.line === line) {
          out.timedMerges++;
          let rel = (((net.lineS(c.edge, c.s)! - ps) % L) + L) % L;
          if (rel > L / 2) rel -= L;
          if (rel > -40 && rel < 300) out.timedMergesInView++;
        }
      }
    }
    for (const [id, e] of prev) if (!alive.has(id) && e.kind === 'ramp' && !e.succ.length) out.rampEndsReached++;
    prev.clear();
    for (const c of traffic.cars) prev.set(c.id, c.edge);
    // driving past an entrance: is there ramp traffic within sight, or a car that has just joined from it? (after a warm-up)
    if (t < 60) continue;
    for (const [k, en] of net.entrances.entries()) {
      if (en.line !== line) continue;
      const ahead = (((en.s - ps) % L) + L) % L;
      if (ahead <= 0 || ahead > 200) continue;
      // the entrance ramp and every ramp feeding it
      const tree = new Set<Edge>([net.edges[en.edge]]);
      for (let depth = 0; depth < 6; depth++) for (const r of [...tree]) for (const p of r.pred) if (p.kind === 'ramp') tree.add(p);
      const near = (c: Car) => Math.hypot(c.x - focus.x, c.z - focus.z) < 250;
      const fresh = new Set(joined.filter((j) => j.from === en.edge && t - j.t < 10).map((j) => j.id));
      const seen = traffic.cars.some((c) => near(c) && (tree.has(c.edge) || fresh.has(c.id)));
      passed.set(k, (passed.get(k) ?? false) || seen);
    }
  }
  out.entrancesPassed = passed.size;
  out.entrancesWithTraffic = [...passed.values()].filter(Boolean).length;
  return out;
}

describe('traffic in a race', () => {
  /** A lone car in the left lane of a straight, three-lane stretch with a racer coming up behind it. */
  function yieldScenario(racing: boolean) {
    const traffic = new Traffic(net, { render: false });
    traffic.density = 'none';
    traffic.racing = racing;
    const line: LineId = 'A';
    const L = net.lines[line].length;
    const lanesAt = (x: number) => {
      const a = net.atLineS(line, x);
      return a.edge.lanesAt(a.s);
    };
    // no exit or entrance nearby, three lanes all along
    let s0 = -1;
    for (let x = 300; x < L - 800 && s0 < 0; x += 25) {
      if ([...net.exits, ...net.entrances].some((p) => p.line === line && p.s > x - 150 && p.s < x + 500)) continue;
      let ok = true;
      for (let y = -100; y <= 450; y += 10) if (Math.abs(lanesAt(x + y) - 3) > 0.05) ok = false;
      if (ok) s0 = x;
    }
    expect(s0).toBeGreaterThan(0);
    const at = net.atLineS(line, s0);
    const make = (traffic as unknown as { makeCar(e: Edge, s: number, lane: number, v: number): Car }).makeCar.bind(traffic);
    const car = make(at.edge, at.s, 0, 14);
    car.exit = null;
    traffic.cars = [car];
    const f = newFrame();
    const focus = new THREE.Vector3();
    let rs = s0 - 70;
    const dt = 1 / 60;
    for (let t = 0; t < 7; t += dt) {
      const cs = net.lineS(car.edge, car.s)!;
      // the racer closes in at 30 m/s, held up behind the car while it is still in its way
      const inWay = Math.abs(fromLeftEdge(car.edge, car.s, car.d) - fromLeftEdge(at.edge, at.s, at.edge.laneCenter(at.s, 0))) < 2;
      const v = inWay && cs - rs < 12 ? car.v : 30;
      rs += v * dt;
      const loc = net.atLineS(line, rs);
      const d = loc.edge.laneCenter(loc.s, 0);
      loc.edge.frame(loc.s, d, f);
      focus.set(f.x, loc.edge.yAt(loc.s), f.z);
      const racer: PlayerProxy = { edge: loc.edge, s: loc.s, d, v, len: 4.7, width: 1.85, x: f.x, z: f.z, heading: Math.atan2(f.tz, f.tx) };
      traffic.update(dt, racer, focus);
    }
    return Math.round((fromLeftEdge(car.edge, car.s, car.d) - car.edge.laneWidth / 2) / car.edge.laneWidth);
  }

  it('moves over to the right for a racer closing in from behind (only in a race)', () => {
    expect(yieldScenario(true)).toBe(1);
    expect(yieldScenario(false)).toBe(0);
  });
});

describe('traffic clearance', () => {
  it('starts rush hour without overlapping vehicles after spawn jitter', () => {
    const traffic = new Traffic(net, { render: false });
    traffic.density = 'rush';
    traffic.populate('A', 650);
    const cars = traffic.cars;
    expect(cars.length).toBeGreaterThan(300);
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i];
      for (let j = 0; j < i; j++) {
        const b = cars[j];
        if (Math.abs(a.y - b.y) > 3 || Math.hypot(a.x - b.x, a.z - b.z) > 15) continue;
        expect(obbOverlap(trafficBox(a), trafficBox(b)), `cars ${a.id}, ${b.id}`).toBeNull();
      }
    }
  });

  it('does not commit two side-by-side drivers to the same gap', () => {
    const traffic = new Traffic(net, { render: false });
    traffic.populate('A', 15380);
    const { edge, s } = net.atLineS('A', 15380);
    const cars = traffic.cars.slice(0, 2);
    traffic.cars = cars;
    const target = edge.laneCenter(s, 1);
    const focus = new THREE.Vector3(edge.x[edge.idx(s)], edge.yAt(s), edge.z[edge.idx(s)]);
    cars.forEach((c, i) => {
      const d = edge.laneCenter(s, i * 2);
      Object.assign(c, { edge, s: s + i, d, dTarget: d, v: 10, prepD: target, prepT: 0, lcTimer: 10, exit: null });
    });
    traffic.update(1 / 30, null, focus);
    expect(cars.filter((c) => c.dTarget === target)).toHaveLength(1);
  });

  it('queues before the B-line lane drop and merges once the adjacent lane clears', () => {
    const traffic = new Traffic(net, { render: false });
    traffic.populate('B', 15500);
    const car = traffic.cars[0];
    const { edge } = net.atLineS('B', 15548);
    const d = edge.laneCenter(1, 2);
    Object.assign(car, { edge, s: 1, d, dTarget: d, v: 8, lcTimer: 10, exit: null });
    traffic.cars = [car];
    traffic.density = 'none';
    const focus = new THREE.Vector3(edge.x[0], edge.y[0], edge.z[0]);
    for (let i = 0; i < 150; i++) {
      const mid = edge.laneCenter(car.s, 1);
      const f = edge.frame(car.s, mid, newFrame());
      const alongside = { edge, s: car.s, d: mid, v: car.v, len: 4.7, width: 1.8, x: f.x, z: f.z, heading: Math.atan2(f.tz, f.tx) };
      traffic.update(1 / 30, alongside, focus);
    }
    expect(edge.lanesAt(car.s)).toBeGreaterThan(2.75);
    expect(car.v).toBeLessThan(1);
    for (let i = 0; i < 600 && car.s < 110; i++) traffic.update(1 / 30, null, focus);
    expect(car.s).toBeGreaterThanOrEqual(110);
    expect(Math.abs(car.d - edge.laneCenter(car.s, 1))).toBeLessThan(0.5);
  });
});

describe('traffic on ramps', () => {
  it('allows a bus waiting just before a short opening to merge when the lane is clear', () => {
    const traffic = new Traffic(net, { render: false });
    traffic.populate('A', 0);
    const bus = traffic.cars.find((c) => c.len > 10)!;
    const en = net.entrances.find((e) => e.line === 'A' && e.name === '厚德路')!;
    const edge = net.edges[en.edge];
    const s = edge.length - 90;
    const f = edge.frame(s, 0, newFrame());
    const focus = new THREE.Vector3(f.x, f.y, f.z);
    Object.assign(bus, { edge, s, d: 0, dTarget: 0, lcTimer: 0, v: 4, exit: null });
    traffic.cars = [bus];
    for (let i = 0; i < 45 * 30 && bus.edge === edge; i++) traffic.update(1 / 30, null, focus);
    expect(bus.edge.kind).toBe('main');
    expect(bus.edge.line).toBe('A');
  });

  for (const line of ['A', 'B'] as LineId[]) {
    it(`cars leave line ${line} by exit ramps and join it from entrance ramps`, () => {
      // ~15 km: past a dozen entrances, including short ones with nowhere for a car to wait
      const r = simulate(line, 900);
      // drivers who take an exit stay on the ramp (they used to be pulled back onto the line)
      expect(r.exitsTaken).toBeGreaterThan(100);
      expect(r.exitsAbandoned).toBe(0);
      expect(r.rampEndsReached).toBeGreaterThan(r.exitsTaken * 0.5);
      // entrance ramps carry traffic that merges, and the player sees it while driving past
      expect(r.merges).toBeGreaterThan(50);
      expect(r.entrancesPassed).toBeGreaterThanOrEqual(5);
      expect(r.entrancesWithTraffic / r.entrancesPassed).toBeGreaterThanOrEqual(0.75);
      expect(r.timedMerges).toBeGreaterThanOrEqual(10);
      expect(r.timedMergesInView / r.timedMerges).toBeGreaterThanOrEqual(0.65);
    }, 120000);
  }
});
