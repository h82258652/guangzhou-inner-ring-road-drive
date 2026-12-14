import { describe, expect, it } from 'vitest';
import { Autopilot, loadNetwork } from './helpers';
import { VehicleDynamics, SEDAN } from '../src/vehicle/Dynamics';
import { type Edge, newProjection } from '../src/road/Network';
import { Player } from '../src/vehicle/Player';
import { resolveContacts } from '../src/vehicle/Contacts';
import { Traffic } from '../src/traffic/Traffic';
import type { LineId } from '../src/shared/types';
import { defaultSettings } from '../src/core/Settings';
import { Session, type SessionEvent } from '../src/game/Session';

const net = loadNetwork();
const DT = 1 / 120;

describe('vehicle dynamics', () => {
  it('accelerates 0-100 km/h in a realistic time', () => {
    const d = new VehicleDynamics(SEDAN);
    let t = 0;
    while (d.vx < 100 / 3.6 && t < 30) {
      d.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 0);
      t += DT;
    }
    expect(t).toBeGreaterThan(6);
    expect(t).toBeLessThan(15);
  });

  it('stops from 60 km/h within a short distance', () => {
    const d = new VehicleDynamics(SEDAN);
    d.vx = 60 / 3.6;
    const x0 = d.x;
    for (let k = 0; k < 120 * 10 && d.vx > 0.05; k++) d.step(DT, { throttle: 0, brake: 1, steer: 0, handbrake: false }, 0);
    expect(d.x - x0).toBeLessThan(30);
    expect(d.vx).toBeLessThan(0.1);
  });

  it('stays stable in a steady turn', () => {
    const d = new VehicleDynamics(SEDAN);
    d.vx = 50 / 3.6;
    for (let k = 0; k < 120 * 10; k++) d.step(DT, { throttle: 0.25, brake: 0, steer: 0.6, handbrake: false }, 0);
    expect(Number.isFinite(d.x)).toBe(true);
    expect(Math.abs(d.r)).toBeLessThan(2);
    expect(Math.abs(d.vy)).toBeLessThan(5);
  });
});

describe('vehicle clearance', () => {
  const { edge, s } = net.atLineS('A', 15380);
  const sedan = () => new Player(net, SEDAN, 'sedan', 0xffffff, edge, s, { visual: false });

  it('stops head-on cars on their original sides even when they swap places in one frame', () => {
    const a = sedan();
    const b = sedan();
    a.placeAt(edge, s - 3, 0, 60);
    b.placeAt(edge, s + 3, 0, 60);
    b.dyn.psi += Math.PI;
    for (let i = 0; i < 12; i++) {
      for (const car of [a, b]) car.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false });
    }
    expect(a.tracker.s).toBeGreaterThan(b.tracker.s + a.halfLength + b.halfLength);
    const hits = resolveContacts([a, b], []);
    expect(hits).toHaveLength(1);
    expect(hits[0].impact).toBeGreaterThan(100);
    expect(b.tracker.s - a.tracker.s).toBeCloseTo(a.halfLength + b.halfLength, 2);
    // A reset is a teleport, not a trip through every intervening car.
    a.placeAt(edge, s + 15, 0, 0);
    expect(resolveContacts([a, b], [])).toHaveLength(0);
    expect(a.tracker.s).toBeCloseTo(s + 15);
  });

  it('resolves a fast rear-end contact behind the traffic car before rendering', () => {
    const traffic = new Traffic(net, { render: false });
    traffic.populate('A', 15380);
    const stopped = traffic.cars.find((c) => c.edge === edge && c.s > 50 && Math.abs(c.d) < 1)!;
    stopped.v = 0;
    const car = sedan();
    car.placeAt(edge, stopped.s - 6, stopped.d, 75);
    for (let i = 0; i < 12; i++) car.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false });
    expect(resolveContacts([car], [stopped])).toHaveLength(1);
    expect(stopped.s - car.tracker.s).toBeCloseTo(stopped.len / 2 + car.halfLength, 1);
    const p = edge.project(car.dyn.x, car.dyn.z, car.tracker.s, newProjection());
    expect(car.tracker.s).toBeCloseTo(p.s, 3);
  });

  it('moves the other car instead of pushing a pinched player through the barrier', () => {
    const traffic = new Traffic(net, { render: false });
    traffic.populate('A', 15380);
    const other = traffic.cars.find((c) => c.edge === edge && c.s > 20 && c.d > 3)!;
    const car = sedan();
    car.placeAt(edge, other.s, edge.brAt(other.s) - car.halfWidth, 0);
    resolveContacts([car], [other]);
    expect(car.tracker.d + car.halfWidth).toBeLessThanOrEqual(edge.brAt(car.tracker.s) + 0.001);
    expect(car.tracker.d - other.d).toBeGreaterThanOrEqual(car.halfWidth + other.width / 2 - 0.003);
  });

  it('clears the outside barrier with the front corner on a tight ramp bend', () => {
    const e = net.edges[net.exits.find((x) => x.code === 'A12')!.edge];
    const car = sedan();
    car.placeAt(e, 3665, e.brAt(3665) - car.halfWidth, 0);
    const { x, z, psi } = car.dyn;
    const nose = (x: number, z: number) => e.project(
      x + Math.cos(psi) * car.halfLength - Math.sin(psi) * car.halfWidth,
      z + Math.sin(psi) * car.halfLength + Math.cos(psi) * car.halfWidth,
      3665, newProjection(),
    );
    const before = nose(x, z);
    expect(before.d).toBeGreaterThan(e.brAt(before.s) + 0.1);
    car.constrainToRoad();
    const after = nose(car.dyn.x, car.dyn.z);
    expect(after.d).toBeLessThanOrEqual(e.brAt(after.s) + 0.003);
  });
});

function mainRoute(e: Edge): Edge | null {
  return e.succ.find((n) => n.kind === 'main' && n.line === e.line) ?? null;
}

describe('autopilot on the network', () => {
  for (const line of ['A', 'B'] as LineId[]) {
    it(`drives a full lap on line ${line} without leaving the road`, () => {
      const start = net.atLineS(line, 30);
      const ap = new Autopilot(net, start.edge, start.s, 1, mainRoute);
      let progress = 0;
      let prev = net.lineS(ap.tracker.edge, ap.tracker.s)!;
      const L = net.lines[line].length;
      let t = 0;
      while (progress < L && t < 2400) {
        ap.step(DT, 60);
        t += DT;
        const e = ap.tracker.edge;
        expect(e.kind).toBe('main');
        expect(e.line).toBe(line);
        const ls = net.lineS(e, ap.tracker.s)!;
        let dl = ls - prev;
        if (dl < -L / 2) dl += L;
        progress += dl;
        prev = ls;
      }
      expect(progress).toBeGreaterThanOrEqual(L);
      // a lap at up to 60 km/h takes roughly 25 minutes
      expect(t).toBeGreaterThan(1300);
      expect(ap.maxImpact).toBeLessThan(2);
    }, 120000);
  }

  it('finishes each trip via its own exit, including shared terminals and connectors', () => {
    const tested: string[] = [];
    const label = (xx: (typeof net.exits)[number]) => xx.code || `${xx.names[0]}(${xx.line})`;
    for (const x of net.exits) {
      // exits onto 东濠涌高架 lead back onto the ring instead of ending at a street
      const rejoins = x.terminals.length === 0;
      const session = new Session(net, { ...defaultSettings().options, line: x.line, mode: x.code ? 'trip' : 'free', destination: x.code });
      let result: SessionEvent['end'];
      const ramp = net.edges[x.edge];
      const through = ramp.pred[0].succ.find((n) => n.kind === 'main' && n.line === x.line)!;
      // start 200 m before the diverge in the outer lane, then steer into the ramp lane
      const start = net.atLineS(x.line, x.s - 200);
      const lanes = Math.max(1, Math.round(start.edge.lanesAt(start.s)));
      const outer = x.side === 'right' ? lanes - 1 : 0;
      const ap = new Autopilot(net, start.edge, start.s, outer, (e) => {
        if (e === ramp.pred[0]) return through;
        if (e.kind === 'main') return mainRoute(e);
        return e.succ[0] ?? null;
      });
      const onRamp = (e: Edge) => e.kind === 'ramp';
      const base = ap.lateral;
      const sg = x.side === 'right' ? 1 : -1;
      ap.lateral = (e, s) => {
        if (onRamp(e)) return e.laneCenter(s, 0);
        // once the gore opens: aim beyond the bound into the deceleration lane
        if (e === through && s > 4) return x.side === 'right' ? e.brAt(s) + 2.2 : e.blAt(s) - 2.2;
        // hug the exit-side edge line on the approach, as a driver would
        if (e === through || (e === ramp.pred[0] && s > e.length - 90)) return base(e, s) + sg * 1.0;
        return base(e, s);
      };
      ap.route = (e) => {
        if (e === ramp.pred[0]) return through;
        if (e === through) return through.succ.find((n) => n.kind === 'main') ?? null;
        if (e.kind === 'main') return mainRoute(e);
        return e.succ[0] ?? null;
      };
      let t = 0;
      let reachedRamp = false;
      let crossedViaduct = false;
      let rejoined = false;
      while (t < (rejoins ? 600 : 240)) {
        const { impact } = ap.step(DT, 45);
        t += DT;
        const { edge, s, d, terminal } = ap.tracker;
        const events = session.update(DT, { edge, s, d, terminal, impact, speed: ap.dyn.vx, gear: ap.dyn.gear });
        result = events.find((ev) => ev.type === 'end')?.end;
        if (ap.tracker.edge.kind === 'ramp') reachedRamp = true;
        if (ap.tracker.terminal) break;
        // The tracker can move back and forth across the open side at the departure taper.
        if (rejoins && edge === ramp && s > ramp.length / 2) crossedViaduct = true;
        if (crossedViaduct && edge.kind === 'main') {
          rejoined = true;
          break;
        }
        // keep following the ramp chain (the lateral target still points into the ramp while in the gore)
        if (reachedRamp) ap.route = (e) => (e === through ? null : (e.succ.find((n) => n.kind === 'ramp') ?? e.succ[0] ?? null));
        if (!reachedRamp && ap.tracker.edge.kind === 'main') {
          const L = net.lines[x.line].length;
          const past = (((net.lineS(ap.tracker.edge, ap.tracker.s)! - x.s) % L) + L) % L;
          if (past > 500 && past < L / 2) break;
        }
      }
      expect.soft(result, label(x)).toMatchObject({ reason: x.code ? 'trip-done' : 'exit', exit: { code: x.code } });
      if (reachedRamp && (rejoins ? rejoined && ap.maxImpact < 2 : ap.tracker.terminal)) tested.push(label(x));
    }
    // every exit (numbered or not) can be taken to the end of its ramp
    expect(net.exits.map(label).filter((c) => !tested.includes(c))).toEqual([]);
    expect(net.exits.filter((x) => !x.terminals.length).map(label).sort()).toEqual(['A12', 'B4']);
  }, 180000);

  it('can merge onto the line from every entrance ramp', () => {
    const failed: string[] = [];
    for (const en of net.entrances) {
      // start at the beginning of the ramp chain
      const path = [net.edges[en.edge]];
      for (let k = 0; k < 6 && path[0].pred.length === 1 && path[0].pred[0].kind === 'ramp'; k++) path.unshift(path[0].pred[0]);
      const first = path[0];
      const toMain = en.side === 'right' ? -1 : 1; // main line lies on the ramp's left for right-hand entrances
      const ap = new Autopilot(net, first, Math.min(5, first.length / 2), 0, (e) => {
        const k = path.indexOf(e);
        if (k >= 0 && k < path.length - 1) return path[k + 1];
        return e.kind === 'main' ? mainRoute(e) : (e.succ.find((n) => n.kind === 'main' && n.line === en.line) ?? e.succ[0] ?? null);
      });
      // where the ramp splits, keep to the side of the branch that leads to this entrance
      const keep = new Map<Edge, number>();
      path.forEach((e, k) => {
        if (k === path.length - 1 || e.succ.length < 2) return;
        const nx = path[k + 1];
        const j = nx.idx(Math.min(nx.length, 40));
        keep.set(e, Math.sign(e.project(nx.x[j], nx.z[j], e.length, newProjection(), 40).d));
      });
      ap.lateral = (e, s) => {
        const lanes = Math.max(1, Math.round(e.lanesAt(s)));
        if (e.kind === 'main') return e.laneCenter(s, en.side === 'right' ? lanes - 1 : 0);
        const i = e.idx(Math.min(e.length, s));
        // move over through an open side onto the line, or onto the route's ramp after a ramp split
        for (const [open, sg] of [
          [e.ol[i], -1],
          [e.or[i], 1],
        ] as const) {
          if (open < 0) continue;
          const o = net.edges[open];
          const wanted = (o.kind === 'main' && o.line === en.line && sg === toMain) || (path.includes(o) && !path.includes(e));
          if (wanted) return sg < 0 ? e.blAt(s) - 2.2 : e.brAt(s) + 2.2;
        }
        const side = keep.get(e);
        if (side) return e.laneCenter(s, side > 0 ? lanes - 1 : 0) + side * 0.6;
        return e.laneCenter(s, 0);
      };
      let t = 0;
      let onMain = 0;
      while (t < 200 && onMain < 150) {
        ap.step(DT, 45);
        t += DT;
        const e = ap.tracker.edge;
        if (e.kind === 'main' && e.line === en.line) onMain += Math.max(0, ap.dyn.vx) * DT;
        else onMain = 0;
        if (ap.tracker.terminal) break;
      }
      if (onMain < 150) failed.push(`${en.line}@${en.s.toFixed(0)}`);
    }
    expect(failed).toEqual([]);
  }, 120000);
});
