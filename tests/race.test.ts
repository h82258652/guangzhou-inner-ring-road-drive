import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { loadNetwork } from './helpers';
import { type Density, Traffic, type PlayerProxy } from '../src/traffic/Traffic';
import { Player } from '../src/vehicle/Player';
import { EBIKE, raceTune, SEDAN, SUV, VehicleDynamics } from '../src/vehicle/Dynamics';
import { BikeFall, FALL_IMPACT } from '../src/vehicle/BikeFall';
import type { VehicleKind } from '../src/vehicle/CarModel';
import { resolveContacts } from '../src/vehicle/Contacts';
import { type Entrant, Race, raceDistance } from '../src/race/Race';
import { type DriverSkill, fromLeftEdge, LineCurvature, RaceDriver } from '../src/race/RaceDriver';
import { ARCHETYPES, RIVALS } from '../src/race/Rivals';
import { Session } from '../src/game/Session';
import { defaultSettings } from '../src/core/Settings';
import type { LineId } from '../src/shared/types';

const net = loadNetwork();
const FIXED = 1 / 120;

const proxy = (p: Player): PlayerProxy => ({ edge: p.tracker.edge, s: p.tracker.s, d: p.tracker.d, v: Math.max(0, p.dyn.vx), len: p.halfLength * 2, width: p.halfWidth * 2, x: p.dyn.x, z: p.dyn.z, heading: p.dyn.psi });

const specOf = (kind: VehicleKind) => (kind === 'ebike' ? EBIKE : kind === 'suv' || kind === 'mpv' ? SUV : SEDAN);

/** Whether the player could see a spot (mirrors Race: ahead within 240 m, or within 45 m). */
const inSight = (p: Player, x: number, z: number) => {
  const dx = x - p.dyn.x;
  const dz = z - p.dyn.z;
  const dist = Math.hypot(dx, dz);
  return dist < 45 || (dist < 240 && dx * Math.cos(p.dyn.psi) + dz * Math.sin(p.dyn.psi) > -30);
};

/** A complete race with traffic; the "player" is driven by an AI driver as well. */
function runRace(line: LineId, startS: number, opts: { density?: Density; rivals?: number; player?: DriverSkill; bikes?: boolean } = {}) {
  const traffic = new Traffic(net, { render: false });
  traffic.density = opts.density ?? 'sparse';
  traffic.racing = true;
  const loc = net.atLineS(line, startS);
  const bikes = !!opts.bikes;
  const player = new Player(net, raceTune(bikes ? EBIKE : SEDAN), bikes ? 'ebike' : 'sedan', 0xffffff, loc.edge, loc.s, { visual: false });
  const race = new Race(net, { line, startS, length: 'short', rivals: opts.rivals ?? 3, level: 'normal', gripScale: 1, bikes }, player, (kind, color, edge, s, _name, tune) =>
    new Player(net, raceTune(specOf(kind), tune), kind, color, edge, s, { visual: false }),
  );
  traffic.populate(line, startS);
  traffic.clearLine(line, startS - 200, startS + 700);
  const me = new RaceDriver(net, line, race.curv, opts.player ?? { grip: 0.72, vmax: bikes ? player.dyn.spec.electric!.vmax : 50, brake: 5.8 });
  const bodies = race.entrants.map((e) => e.car);
  const focus = new THREE.Vector3();
  const out = {
    respawns: 0,
    hardContacts: 0,
    maxWall: 0,
    startedBeforeGo: false,
    events: [] as string[],
    /** seconds of nitro per rival */
    nitro: new Map<Entrant, number>(),
    /** frames with the nitro lit while braking */
    boostBraking: 0,
    /** rivals moved on out of sight; and any such move the player could have seen, or past the player */
    jumps: 0,
    badJumps: 0,
    /** e-bike rivals riding on a lane line (filtering between the cars), frames */
    filtering: 0,
  };
  const last = new Map<Entrant, { x: number; z: number; progress: number }>();
  // keep going after the player has finished until the whole field is in
  for (let t = 0; t < 900 && race.entrants.some((e) => e.finish === null); t += 1 / 60) {
    race.plan(1 / 60, traffic.cars);
    if (race.state === 'countdown') me.hold();
    else {
      const tr = player.tracker;
      if (tr.edge.kind === 'main' && tr.edge.line === line) me.drive(1 / 60, player.dyn, tr, net.lineS(tr.edge, tr.s)!, race.obstacles(traffic.cars).filter((o) => o.owner !== race.player), 1);
    }
    for (const en of race.rivals) {
      const c = en.driver!.controls;
      if ((c.boost ?? 0) > 0.5 && c.brake > 0.2) out.boostBraking++;
      if (en.nitro!.active) out.nitro.set(en, (out.nitro.get(en) ?? 0) + 1 / 60);
    }
    for (let k = 0; k < 2; k++) {
      player.step(FIXED, me.controls);
      race.stepCars(FIXED);
      for (const en of race.rivals) out.maxWall = Math.max(out.maxWall, en.car.lastCollision.impact);
    }
    if (race.state === 'countdown' && race.rivals.some((en) => Math.abs(en.car.dyn.vx) > 0.5)) out.startedBeforeGo = true;
    focus.set(player.dyn.x, player.y, player.dyn.z);
    traffic.update(1 / 60, proxy(player), focus, race.rivals.map((e) => proxy(e.car)));
    for (const c of resolveContacts(bodies, traffic.cars)) {
      if (c.impact > 3) out.hardContacts++;
      // as in the game: a hard knock throws an e-bike over
      if (c.impact > FALL_IMPACT) {
        if (c.a !== player) race.knock(c.a, c.impact, 1);
        if (c.b !== player && c.b instanceof Player) race.knock(c.b, c.impact, -1);
      }
    }
    for (const en of race.rivals) if (en.driver!.lane % 1 !== 0) out.filtering++;
    const jumpsBefore = race.jumps;
    for (const ev of race.update(1 / 60)) {
      out.events.push(ev.type);
      if (ev.type === 'respawn') out.respawns++;
    }
    for (const en of race.rivals) {
      const p = last.get(en);
      const now = { x: en.car.dyn.x, z: en.car.dyn.z, progress: en.progress };
      if (p && race.jumps > jumpsBefore && Math.hypot(now.x - p.x, now.z - p.z) > 10) {
        out.jumps++;
        if (inSight(player, p.x, p.z) || inSight(player, now.x, now.z) || now.progress > race.player.progress) out.badJumps++;
      }
      last.set(en, now);
    }
  }
  return { race, ...out };
}

describe('race mode', () => {
  it('measures the race along the line', () => {
    const L = net.lines.A.length;
    expect(raceDistance(L, 'short')).toBe(5000);
    expect(raceDistance(L, 'half')).toBeCloseTo(L / 2);
    expect(raceDistance(L, 'lap')).toBeCloseTo(L);
  });

  it('lines the cars up on the grid behind the start, the player last', () => {
    const loc = net.atLineS('A', 640);
    const player = new Player(net, SEDAN, 'sedan', 0xffffff, loc.edge, loc.s, { visual: false });
    const race = new Race(net, { line: 'A', startS: 640, length: 'short', rivals: 5, level: 'easy', gripScale: 1 }, player, (kind, color, edge, s) => new Player(net, SEDAN, kind, color, edge, s, { visual: false }));
    expect(race.entrants).toHaveLength(6);
    expect(race.player.car).toBe(player);
    // everyone behind the start line, nobody overlapping
    for (const en of race.entrants) expect(en.progress).toBeLessThan(0);
    expect(Math.min(...race.rivals.map((r) => r.progress))).toBeGreaterThan(race.player.progress);
    for (let i = 0; i < race.entrants.length; i++)
      for (let k = i + 1; k < race.entrants.length; k++) {
        const a = race.entrants[i].car.dyn;
        const b = race.entrants[k].car.dyn;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(3);
      }
    expect(race.rankOf(race.player)).toBe(6);
  });

  for (const [line, startS] of [
    ['A', 640],
    ['B', 4000],
  ] as [LineId, number][]) {
    it(`runs a 5 km race on line ${line} through traffic: AI drivers race, stay on the road and finish`, () => {
      const r = runRace(line, startS);
      expect(r.race.state).toBe('done');
      expect(r.events[0]).toBe('go');
      expect(r.startedBeforeGo).toBe(false);
      const finished = r.race.entrants.filter((e) => e.finish !== null);
      expect(finished.length).toBe(4);
      // no speed limit in a race: well above the 60 km/h a law-abiding driver would average
      const best = Math.min(...finished.map((e) => e.finish!));
      expect((5000 / best) * 3.6).toBeGreaterThan(70);
      expect(r.respawns).toBeLessThanOrEqual(1);
      expect(r.hardContacts).toBeLessThanOrEqual(3);
      expect(r.maxWall).toBeLessThan(8);
      // every rival lights its nitro along the way, never while braking
      for (const en of r.race.rivals) expect(r.nitro.get(en) ?? 0).toBeGreaterThan(1);
      expect(r.boostBraking).toBe(0);
      expect(r.badJumps).toBe(0);
      // standings: finishers by time first
      const order = r.race.standings();
      for (let k = 1; k < order.length; k++) if (order[k].finish !== null) expect(order[k - 1].finish).not.toBeNull();
      expect(r.race.results()).toHaveLength(4);
    }, 300000);
  }

  it('gets the rivals through heavy traffic (traffic makes way, rivals pick the quicker lanes)', () => {
    const r = runRace('A', 640, { density: 'rush', rivals: 5 });
    expect(r.race.rivals.every((e) => e.finish !== null)).toBe(true);
    // rush hour crawls along at well under 60 km/h; the rivals keep racing through it
    for (const en of r.race.rivals) expect((5000 / en.finish!) * 3.6).toBeGreaterThan(55);
    expect(r.respawns).toBeLessThanOrEqual(2);
    expect(r.hardContacts).toBeLessThanOrEqual(6);
    expect(r.maxWall).toBeLessThan(8);
    expect(r.badJumps).toBe(0);
  }, 300000);

  it('lets rivals that fell behind catch up past jams out of sight, never in view or past the player', () => {
    // a very quick player leaves the field behind in traffic
    const r = runRace('B', 4000, { density: 'rush', rivals: 3, player: { grip: 0.95, vmax: 70, brake: 7.5 } });
    expect(r.race.player.finish).not.toBeNull();
    expect(r.jumps).toBeGreaterThan(0);
    expect(r.badJumps).toBe(0);
  }, 300000);

  it('runs an e-bike race ("电鸡大赛"): every rival on an e-bike, filtering between the cars', () => {
    const r = runRace('B', 4000, { density: 'normal', rivals: 5, bikes: true });
    expect(r.race.state).toBe('done');
    for (const en of r.race.rivals) {
      expect(en.kind).toBe('ebike');
      expect(en.car.dyn.spec.electric).toBeDefined();
      expect(en.finish).not.toBeNull();
      // held to an e-bike's pace (~55 km/h, more with the limiter lifted by nitro), however good the rider
      const kmh = (5000 / en.finish!) * 3.6;
      expect(kmh).toBeGreaterThan(48);
      expect(kmh).toBeLessThan(72);
    }
    // narrow enough to ride on the lane lines through the traffic
    expect(r.filtering).toBeGreaterThan(0);
    expect(r.respawns).toBeLessThanOrEqual(2);
    expect(r.maxWall).toBeLessThan(8);
  }, 300000);

  it('throws an e-bike over in a hard knock; the rider picks it up and rides on', () => {
    const fall = new BikeFall();
    fall.trigger(-1);
    expect(fall.down).toBe(true);
    let lowest = 0;
    let up = false;
    for (let t = 0; t < 4 && !up; t += 1 / 60) {
      lowest = Math.min(lowest, fall.roll());
      up = fall.update(1 / 60);
    }
    expect(up).toBe(true);
    expect(lowest).toBeLessThan(-1.2);
    expect(fall.down).toBe(false);
    expect(fall.roll()).toBe(0);
    // in an e-bike race a rival knocked hard goes down and stops, a scrape does not bother it
    const loc = net.atLineS('A', 640);
    const player = new Player(net, raceTune(EBIKE), 'ebike', 0xffffff, loc.edge, loc.s, { visual: false });
    const race = new Race(net, { line: 'A', startS: 640, length: 'short', rivals: 1, level: 'normal', gripScale: 1, bikes: true }, player, (kind, color, edge, s, _n, tune) => new Player(net, raceTune(specOf(kind), tune), kind, color, edge, s, { visual: false }));
    const rival = race.rivals[0];
    for (let t = 0; t < 8; t += 1 / 60) {
      race.plan(1 / 60, []);
      race.stepCars(FIXED);
      race.stepCars(FIXED);
      race.update(1 / 60);
    }
    expect(rival.car.dyn.vx).toBeGreaterThan(8);
    race.knock(rival.car, FALL_IMPACT * 0.6, 1);
    expect(rival.fall!.down).toBe(false);
    race.knock(rival.car, FALL_IMPACT + 1, 1);
    expect(rival.fall!.down).toBe(true);
    let minV = Infinity;
    for (let t = 0; t < 2.2; t += 1 / 60) {
      race.plan(1 / 60, []);
      expect(rival.driver!.controls.throttle).toBe(0);
      race.stepCars(FIXED);
      race.stepCars(FIXED);
      race.update(1 / 60);
      minV = Math.min(minV, rival.car.dyn.vx);
    }
    expect(minV).toBeLessThan(3);
    for (let t = 0; t < 4; t += 1 / 60) {
      race.plan(1 / 60, []);
      race.stepCars(FIXED);
      race.stepCars(FIXED);
      race.update(1 / 60);
    }
    expect(rival.fall!.down).toBe(false);
    expect(rival.car.dyn.vx).toBeGreaterThan(5);
  });

  it('gives every type of rival a car and a way of driving to match', () => {
    // any five rivals cover every type
    expect(new Set(RIVALS.slice(0, 5).map((r) => r.type)).size).toBe(5);
    const flatOut = (tune: (typeof ARCHETYPES)['speed']['tune']) => {
      const d = new VehicleDynamics(raceTune(SEDAN, tune));
      let t100 = 0;
      for (let k = 1; k <= 120 * 60; k++) {
        d.step(FIXED, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 0);
        if (!t100 && d.vx > 100 / 3.6) t100 = k * FIXED;
      }
      return { t100, top: d.vx };
    };
    const fast = flatOut(ARCHETYPES.speed.tune);
    const corner = flatOut(ARCHETYPES.corner.tune);
    expect(fast.top).toBeGreaterThan(corner.top + 1);
    expect(fast.t100).toBeLessThan(corner.t100);
    expect(raceTune(SEDAN, ARCHETYPES.corner.tune).mu).toBeGreaterThan(raceTune(SEDAN, ARCHETYPES.speed.tune).mu * 1.15);
    // and they drive like it: the corner specialist takes the tightest bend quicker, the straight-liner goes faster on a straight
    const curv = new LineCurvature(net, 'A');
    const driver = (a: (typeof ARCHETYPES)['speed']) => new RaceDriver(net, 'A', curv, { grip: 0.72 * a.skill.grip, vmax: 50 * a.skill.vmax, brake: 5.8 * a.skill.brake }, a.style);
    let bend = 0;
    for (let ls = 0; ls < curv.L; ls += 5) if (curv.at(ls) > curv.at(bend)) bend = ls;
    expect(driver(ARCHETYPES.corner).cornerSpeed(bend, 15, 1)).toBeGreaterThan(driver(ARCHETYPES.speed).cornerSpeed(bend, 15, 1) * 1.08);
    let straight = -1;
    for (let ls = 0; ls < curv.L && straight < 0; ls += 20) if (curv.straight(ls, 400, 1 / 1500) >= 400) straight = ls;
    expect(straight).toBeGreaterThanOrEqual(0);
    expect(driver(ARCHETYPES.speed).cornerSpeed(straight, 45, 1)).toBeGreaterThan(driver(ARCHETYPES.corner).cornerSpeed(straight, 45, 1) + 1.5);
    // the weaver changes lanes more readily
    expect(ARCHETYPES.weaver.style.sticky!).toBeLessThan(ARCHETYPES.allround.style.sticky ?? 18);
  });

  it('has the blocker move across in front of a quicker player closing in from behind, with a cooldown', () => {
    const curv = new LineCurvature(net, 'A');
    // a straight with at least three lanes
    let ls = 0;
    const lanesAt = (x: number) => {
      const a = net.atLineS('A', x);
      return a.edge.lanesAt(a.s);
    };
    for (let x = 200; x < curv.L - 400; x += 20) {
      const at = net.atLineS('A', x);
      let steady = true;
      for (let y = -30; y <= 300; y += 10) if (Math.abs(lanesAt(x + y) - 3) > 0.05) steady = false;
      if (steady && curv.straight(x - 50, 300, 1 / 1500) >= 300 && at.edge.length - at.s > 120) {
        ls = x;
        break;
      }
    }
    expect(ls).toBeGreaterThan(0);
    const at = net.atLineS('A', ls);
    const lw = at.edge.laneWidth;
    const setup = (style: (typeof ARCHETYPES)['blocker']['style']) => {
      const car = new Player(net, raceTune(SEDAN), 'sedan', 0, at.edge, at.s, { visual: false });
      car.placeAt(at.edge, at.s, at.edge.laneCenter(at.s, 1), 30);
      const d = new RaceDriver(net, 'A', curv, { grip: 0.72, vmax: 50, brake: 5.8 }, style);
      d.reset(1);
      return { car, d };
    };
    const drive = (x: { car: Player; d: RaceDriver }, playerLane: number, seconds: number) => {
      const me = net.lineS(x.car.tracker.edge, x.car.tracker.s)!;
      expect(fromLeftEdge(x.car.tracker.edge, x.car.tracker.s, x.car.tracker.d)).toBeCloseTo(1.5 * lw, 0);
      const player = { ls: me - 20, fromLeft: (playerLane + 0.5) * lw, v: 36, len: 4.7, width: 1.85, player: true };
      for (let t = 0; t < seconds; t += 1 / 60) x.d.drive(1 / 60, x.car.dyn, x.car.tracker, me, [player], 1);
      return x.d.lane;
    };
    const blocker = setup(ARCHETYPES.blocker.style);
    expect(drive(blocker, 2, 0.5)).toBe(2);
    // the player switches to the other side: no second move straight away...
    expect(drive(blocker, 0, 2)).toBe(2);
    // ...but again once the cooldown has run out
    expect(drive(blocker, 0, 4)).toBe(0);
    // anybody else just keeps going
    const other = setup(ARCHETYPES.allround.style);
    expect(drive(other, 2, 0.5)).toBe(1);
  });

  it('suspends every traffic rule during a race', () => {
    const o = { ...defaultSettings().options, mode: 'race' as const };
    const s = new Session(net, o);
    const cam = net.cameras.find((c) => c.kind === 'fixed' && c.line === 'A')!;
    const e = net.edges[cam.edge];
    // fly through a speed camera at 150 km/h, reverse, hit the barrier hard
    s.update(0.1, { edge: e, s: Math.max(0, cam.s - 3), d: 0, speed: 41, gear: 3, impact: 0, terminal: null });
    const evs = [...s.update(0.1, { edge: e, s: Math.min(e.length, cam.s + 1), d: 0, speed: 41, gear: 3, impact: 9, terminal: null })];
    for (let k = 0; k < 40; k++) evs.push(...s.update(0.1, { edge: e, s: cam.s, d: 0, speed: -3, gear: -1, impact: 0, terminal: null }));
    expect(s.violations).toEqual([]);
    expect(evs.filter((v) => v.type === 'flash')).toEqual([]);
    // the same in free driving is booked
    const free = new Session(net, { ...o, mode: 'free' });
    free.update(0.1, { edge: e, s: Math.max(0, cam.s - 3), d: 0, speed: 41, gear: 3, impact: 0, terminal: null });
    free.update(0.1, { edge: e, s: Math.min(e.length, cam.s + 1), d: 0, speed: 41, gear: 3, impact: 9, terminal: null });
    expect(free.violations.map((v) => v.kind)).toEqual(expect.arrayContaining(['speed', 'barrier']));
  });
});
