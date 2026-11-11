/**
 * Race mode: a standing start against AI drivers on one line of the ring.
 * Traffic keeps driving; speed limits and every other traffic rule are
 * suspended. The race tracks each entrant's distance along the line, keeps
 * the standings, lets the rivals use their nitro, respawns AI cars that got
 * stuck, moves rivals the player cannot see past jams they are held up in
 * and ends when the player crosses the finish.
 */
import type { Player } from '../vehicle/Player';
import { newFrame, newProjection, type RoadNetwork } from '../road/Network';
import type { LineId } from '../shared/types';
import type { VehicleKind } from '../vehicle/CarModel';
import { NITRO_EBIKE_CAP, type TuneMods } from '../vehicle/Dynamics';
import { NITRO, Nitro } from '../vehicle/Nitro';
import type { Car } from '../traffic/Traffic';
import { clamp } from '../shared/math';
import { type DriverSkill, fromLeftEdge, LineCurvature, type Obstacle, RaceDriver } from './RaceDriver';
import { ARCHETYPES, type Archetype, type NitroSituation, RIVALS, wantsNitro } from './Rivals';
import { BikeFall, FALL_IMPACT } from '../vehicle/BikeFall';

export type RaceLength = 'short' | 'half' | 'lap';
export type RaceLevel = 'easy' | 'normal' | 'hard';

export const COUNTDOWN = 3;
export const SHORT_RACE = 5000;

export function raceDistance(lineLength: number, len: RaceLength) {
  return len === 'short' ? SHORT_RACE : len === 'half' ? lineLength / 2 : lineLength;
}

const SKILL: Record<RaceLevel, DriverSkill> = {
  easy: { grip: 0.62, vmax: 42, brake: 5.2 },
  normal: { grip: 0.72, vmax: 50, brake: 5.8 },
  hard: { grip: 0.8, vmax: 58, brake: 6.3 },
};

/** seconds for an AI driver's nitro tank to refill (they earn no bonuses for daring driving) */
const NITRO_REFILL: Record<RaceLevel, number> = { easy: 44, normal: 34, hard: 28 };

/** held up behind traffic for this long, out of the player's sight, a rival is moved past the jam */
const HELD_T = 4;
/** ...at no more than this share of the pace it would have made on a clear road */
const HELD_PACE = 0.75;

export interface RaceSetup {
  line: LineId;
  /** arc length of the start line */
  startS: number;
  length: RaceLength;
  rivals: number;
  level: RaceLevel;
  /** tyre grip multiplier (rain) */
  gripScale: number;
  /** an e-bike race ("电鸡大赛"): every rival rides an e-bike */
  bikes?: boolean;
}

export interface Entrant {
  name: string;
  color: number;
  kind: VehicleKind;
  car: Player;
  /** null for the player */
  driver: RaceDriver | null;
  /** what the AI driver is good at (null for the player) */
  arch: Archetype | null;
  /** the AI driver's nitro (the player's lives in the app) */
  nitro: Nitro | null;
  /** the AI driver's top speed without nitro (m/s) */
  vmax: number;
  /** metres covered along the line since the start line (negative on the grid) */
  progress: number;
  lastLs: number | null;
  /** race time at the finish */
  finish: number | null;
  stuck: number;
  /** an e-bike rival thrown over by a knock (null for cars and for the player) */
  fall: BikeFall | null;
  /** seconds held up behind traffic */
  held: number;
  /** metres a held-up rival may still be moved on (earned while held, at HELD_PACE) */
  budget: number;
}

export interface RaceEvent {
  type: 'go' | 'overtake' | 'overtaken' | 'finish' | 'respawn' | 'nitro';
  name?: string;
  rank?: number;
}

/** Builds the car of an AI entrant on the grid (`tune`: what its archetype does to the car). */
export type CarFactory = (kind: VehicleKind, color: number, edge: Player['tracker']['edge'], s: number, name: string, tune: TuneMods, arch: Archetype) => Player;

export class Race {
  readonly L: number;
  readonly distance: number;
  readonly entrants: Entrant[] = [];
  readonly curv: LineCurvature;
  /** race clock: negative during the countdown */
  clock = -COUNTDOWN;
  state: 'countdown' | 'racing' | 'done' = 'countdown';
  private lastRank = 0;
  private eventCooldown = 0;
  /** traffic as of the last plan() (for respawning into a free lane) */
  private traffic: Car[] = [];
  /** events raised while planning, handed out by the next update() */
  private pending: RaceEvent[] = [];
  /** rivals moved past a jam out of the player's sight (so far) */
  jumps = 0;
  private f = newFrame();

  constructor(
    readonly net: RoadNetwork,
    readonly setup: RaceSetup,
    player: Player,
    makeCar: CarFactory,
  ) {
    const { line } = setup;
    this.L = net.lines[line].length;
    this.distance = raceDistance(this.L, setup.length);
    this.curv = new LineCurvature(net, line);
    const slots = this.grid(setup.rivals + 1);
    const base = SKILL[setup.level];
    for (let k = 0; k < setup.rivals; k++) {
      const r = RIVALS[k % RIVALS.length];
      const arch = ARCHETYPES[r.type];
      const kind: VehicleKind = setup.bikes ? 'ebike' : r.kind;
      const slot = slots[k];
      const car = makeCar(kind, r.color, slot.edge, slot.s, r.name, arch.tune, arch);
      car.placeAt(slot.edge, slot.s, slot.d, 0);
      // an e-bike is held back by its speed limiter, whatever the rider would dare
      const cap = car.dyn.spec.electric?.vmax;
      const vmax = cap ? cap + 0.3 : base.vmax * arch.skill.vmax;
      const skill = { grip: base.grip * arch.skill.grip, vmax, brake: base.brake * arch.skill.brake };
      const driver = new RaceDriver(net, line, this.curv, skill, arch.style);
      driver.lane = slot.lane;
      const nitro = new Nitro(0.5, NITRO.capacity, NITRO_REFILL[setup.level]);
      const fall = kind === 'ebike' ? new BikeFall() : null;
      this.entrants.push({ name: r.name, color: r.color, kind, car, driver, arch, nitro, vmax, progress: this.rel(slot.ls), lastLs: slot.ls, finish: null, stuck: 0, fall, held: 0, budget: 0 });
    }
    const ps = slots[slots.length - 1];
    player.placeAt(ps.edge, ps.s, ps.d, 0);
    const me: Entrant = { name: '你', color: 0xffd34d, kind: setup.bikes ? 'ebike' : 'sedan', car: player, driver: null, arch: null, nitro: null, vmax: 0, progress: this.rel(ps.ls), lastLs: ps.ls, finish: null, stuck: 0, fall: null, held: 0, budget: 0 };
    this.entrants.push(me);
    this.lastRank = this.entrants.length;
  }

  get player(): Entrant {
    return this.entrants[this.entrants.length - 1];
  }

  get rivals(): Entrant[] {
    return this.entrants.filter((e) => e.driver);
  }

  /** Arc length relative to the start line in (-L/2, L/2]. */
  private rel(ls: number) {
    let r = (((ls - this.setup.startS) % this.L) + this.L) % this.L;
    if (r > this.L / 2) r -= this.L;
    return r;
  }

  /** Staggered starting grid behind the start line; the player starts from the back. */
  grid(n: number) {
    const { line, startS } = this.setup;
    const at0 = this.net.atLineS(line, startS);
    const lanes = Math.max(1, Math.round(at0.edge.lanesAt(at0.s)));
    const perRow = Math.min(3, lanes);
    const out: { edge: Player['tracker']['edge']; s: number; d: number; ls: number; lane: number }[] = [];
    for (let j = 0; j < n; j++) {
      const row = Math.floor(j / perRow);
      const col = j % perRow;
      const ls = startS - 4 - row * 12 - col * 3.5;
      const loc = this.net.atLineS(line, ls);
      const lanesHere = Math.max(1, Math.round(loc.edge.lanesAt(loc.s)));
      const lane = Math.min(lanesHere - 1, perRow < lanes ? Math.round((col * (lanes - 1)) / Math.max(1, perRow - 1)) : col);
      out.push({ edge: loc.edge, s: loc.s, d: loc.edge.laneCenter(loc.s, lane), ls: (ls + this.L) % this.L, lane });
    }
    return out;
  }

  /** Arc length of the finish line. */
  get finishS() {
    return (this.setup.startS + this.distance) % this.L;
  }

  /** Everything on the race line, as seen by the drivers. */
  obstacles(traffic: Car[]): (Obstacle & { owner: unknown })[] {
    const { line } = this.setup;
    const out: (Obstacle & { owner: unknown })[] = [];
    const proj = newProjection();
    for (const c of traffic) {
      if (c.edge.kind === 'ramp') {
        // cars in an acceleration / deceleration lane right next to the race line
        const i = c.edge.idx(c.s);
        const side = c.edge.ol[i] >= 0 ? -1 : c.edge.or[i] >= 0 ? 1 : 0;
        const m = side ? this.net.edges[side < 0 ? c.edge.ol[i] : c.edge.or[i]] : null;
        if (!m || m.kind !== 'main' || m.line !== line) continue;
        m.project(c.x, c.z, m.length / 2, proj, m.n);
        if (proj.s < 0 || proj.s > m.length) continue;
        // about to merge: claims the outer lane on its side
        const merging = side < 0 ? c.dTarget < c.edge.blAt(c.s) : c.dTarget > c.edge.brAt(c.s);
        const lanes = Math.max(1, Math.round(m.lanesAt(proj.s)));
        out.push({ owner: c, ls: this.net.lineS(m, proj.s)!, fromLeft: fromLeftEdge(m, proj.s, proj.d), v: c.v, len: c.len, width: c.width, lane: merging ? (side < 0 ? lanes - 1 : 0) : undefined });
        continue;
      }
      if (c.edge.line !== line) continue;
      // a car changing lanes also claims the lane it is moving into
      const target = c.prepD ?? c.dTarget;
      const lane = Math.abs(target - c.d) > 0.3 ? Math.floor(fromLeftEdge(c.edge, c.s, target) / c.edge.laneWidth) : undefined;
      out.push({ owner: c, ls: this.net.lineS(c.edge, c.s)!, fromLeft: fromLeftEdge(c.edge, c.s, c.d), v: c.v, len: c.len, width: c.width, lane });
    }
    for (const en of this.entrants) {
      const t = en.car.tracker;
      if (t.edge.kind !== 'main' || t.edge.line !== line) continue;
      out.push({ owner: en, ls: this.net.lineS(t.edge, t.s)!, fromLeft: fromLeftEdge(t.edge, t.s, t.d), v: Math.max(0, en.car.dyn.vx), len: en.car.halfLength * 2, width: en.car.halfWidth * 2, lane: en.driver?.lane, player: !en.driver });
    }
    return out;
  }

  /** AI decisions for this frame (controls are applied by the physics steps). */
  plan(dt: number, traffic: Car[]) {
    this.traffic = traffic;
    const obs = this.obstacles(traffic);
    const me = this.player;
    const lead = Math.max(...this.entrants.map((e) => e.progress));
    for (const en of this.entrants) {
      const d = en.driver;
      const nitro = en.nitro;
      if (!d || !nitro) continue;
      const t = en.car.tracker;
      if (this.state === 'countdown' || t.edge.kind !== 'main' || t.edge.line !== this.setup.line || en.fall?.down) {
        d.hold();
        const out = nitro.update(dt, false);
        d.controls.boost = en.fall?.down ? 0 : out;
        // a bike on its side just slides to a stop
        if (en.fall?.down) {
          d.controls.handbrake = false;
          d.controls.brake = en.fall.controls.brake;
        }
        continue;
      }
      // keep the field together a little: ease off when far ahead of the player, push when far behind
      const gap = en.progress - me.progress;
      d.pace = 1 - clamp(gap / 300, -1, 1) * 0.05;
      const ls = this.net.lineS(t.edge, t.s)!;
      // with the nitro lit the car may go faster than usual (an e-bike's limiter is lifted)
      const dyn = en.car.dyn;
      d.skill.vmax = en.vmax * (1 + (dyn.spec.electric ? NITRO_EBIKE_CAP : 0.1) * dyn.boostOut);
      d.drive(dt, dyn, t, ls, obs.filter((o) => o.owner !== en), this.setup.gripScale);
      const lit = nitro.active;
      const want = en.finish === null && wantsNitro(en.arch!.nitro, nitro.level, lit, this.situation(en, ls, lead));
      const out = nitro.update(dt, want);
      // the push stops the moment the driver touches the brake
      d.controls.boost = d.controls.brake > 0.05 ? 0 : out;
      if (nitro.active && !lit && Math.abs(gap) < 80) this.pending.push({ type: 'nitro', name: en.name });
    }
  }

  /** What a rival sees when it thinks about its nitro. */
  private situation(en: Entrant, ls: number, lead: number): NitroSituation {
    const d = en.driver!;
    const v = Math.max(0, en.car.dyn.vx);
    // a bend is a stretch the car could not take at a good deal more than its current speed
    const aLat = 9.81 * this.setup.gripScale * d.skill.grip;
    const vb = Math.max(15, v * 1.3);
    const straight = this.curv.straight(ls, 500, aLat / (vb * vb));
    // coming out of a bend that took a good share of the grip, onto a straighter stretch
    const kNow = this.curv.at(ls - 20);
    const exit = kNow > (0.45 * aLat) / Math.max(100, v * v) && this.curv.straight(ls, 120, kNow * 0.5) >= 120;
    let attack = false;
    let threat = false;
    for (const o of this.entrants) {
      if (o === en || o.finish !== null) continue;
      const gap = o.progress - en.progress;
      if (gap > 6 && gap < 50) attack = true;
      if (!o.driver && gap < -4 && gap > -30 && o.car.dyn.vx > v + 1) threat = true;
    }
    // flat out against the top speed: the nitro would take the car beyond it
    const capped = d.target >= d.skill.vmax * Math.min(1.06, d.pace) - 0.3;
    const target = capped ? Math.max(d.target, v + 3) : d.target;
    return { clock: this.clock, v, target, free: d.room, straight, exit, attack, threat, toGo: this.distance - en.progress, behind: lead - en.progress };
  }

  /** One fixed physics step of the AI cars. */
  stepCars(dt: number) {
    for (const en of this.entrants) if (en.driver) en.car.step(dt, en.driver.controls);
  }

  /** Clock, distances, standings, finish, stuck cars. */
  update(dt: number): RaceEvent[] {
    const ev: RaceEvent[] = this.pending;
    this.pending = [];
    const wasCountdown = this.state === 'countdown';
    this.clock += dt;
    if (wasCountdown && this.clock >= 0) {
      this.state = 'racing';
      ev.push({ type: 'go' });
    }
    const { line } = this.setup;
    for (const en of this.entrants) {
      const t = en.car.tracker;
      if (t.edge.kind === 'main' && t.edge.line === line) {
        const ls = this.net.lineS(t.edge, t.s)!;
        if (en.lastLs !== null) {
          let delta = ls - en.lastLs;
          if (delta > this.L / 2) delta -= this.L;
          if (delta < -this.L / 2) delta += this.L;
          if (Math.abs(delta) < 80) en.progress += delta;
        }
        en.lastLs = ls;
      } else en.lastLs = null;
      if (this.state !== 'countdown' && en.finish === null && en.progress >= this.distance) {
        en.finish = this.clock;
        if (!en.driver) ev.push({ type: 'finish', rank: this.rankOf(en) });
      }
      if (en.fall) {
        // an e-bike hitting the barrier goes down too
        const hit = en.car.lastCollision;
        if (hit.impact > FALL_IMPACT && this.state === 'racing') en.fall.trigger(-hit.side || 1);
        if (en.fall.update(dt)) this.pickUp(en);
      }
      if (en.driver && this.state !== 'countdown' && en.finish === null && !en.fall?.down) this.watch(en, dt, ev);
    }
    if (this.player.finish !== null) this.state = 'done';
    // overtakes involving the player
    this.eventCooldown -= dt;
    const rank = this.rankOf(this.player);
    if (this.state === 'racing' && rank !== this.lastRank && this.eventCooldown <= 0) {
      const order = this.standings();
      if (rank < this.lastRank) ev.push({ type: 'overtake', name: order[rank]?.name, rank });
      else ev.push({ type: 'overtaken', name: order[rank - 2]?.name, rank });
      this.eventCooldown = 1.5;
      this.lastRank = rank;
    } else if (this.eventCooldown <= 0) this.lastRank = rank;
    return ev;
  }

  /** Put AI cars that are stuck, facing the wrong way or off the line back on track. */
  private watch(en: Entrant, dt: number, ev: RaceEvent[]) {
    const car = en.car;
    const t = car.tracker;
    const onLine = t.edge.kind === 'main' && t.edge.line === this.setup.line;
    const wrongWay = onLine && Math.cos(car.dyn.psi - t.roadHeading()) < -0.2;
    // standing still only counts when the driver wants to go (not when queueing in traffic)
    const blocked = car.dyn.vx < 2 && (en.driver?.target ?? 0) > 5;
    if (!onLine || wrongWay || blocked) en.stuck += dt;
    else en.stuck = Math.max(0, en.stuck - dt * 2);
    if (en.stuck > (onLine && !wrongWay ? 3.5 : 1.5)) {
      this.respawn(en);
      ev.push({ type: 'respawn', name: en.name });
      return;
    }
    // held up behind traffic: wants to go much faster than the cars ahead let it
    const d = en.driver!;
    const v = Math.max(0, car.dyn.vx);
    const held = onLine && !wrongWay && d.free > 12 && d.target < 0.6 * d.free && v < 0.65 * d.free;
    // only while behind the player: a rival may catch up out of sight, but never get away that way
    if (held && en.progress < this.player.progress - 40) {
      en.held += dt;
      en.budget += dt * Math.max(0, HELD_PACE * d.free - v);
    } else if ((en.held = Math.max(0, en.held - dt * 0.5)) === 0) en.budget = 0;
    if (en.held > HELD_T && this.passJam(en)) en.held = 0;
  }

  /** A knock from another vehicle: throws an e-bike rival over when it is hard enough (side: 1 right, -1 left). */
  knock(car: Player, impact: number, side: number) {
    const en = this.entrants.find((e) => e.car === car);
    if (en?.fall && impact > FALL_IMPACT && this.state === 'racing') en.fall.trigger(side);
  }

  /** The rider picks the bike up: upright again, in the lane it came down in. */
  private pickUp(en: Entrant) {
    const t = en.car.tracker;
    const e = t.edge;
    const lanes = Math.max(1, Math.round(e.lanesAt(t.s)));
    const k = clamp(e.laneIndex(t.s, t.d), 0, lanes - 1);
    en.car.placeAt(e, t.s, e.laneCenter(t.s, k), 0);
    en.driver?.reset(k);
    en.stuck = 0;
  }

  /** Whether the player could see a spot: ahead of the player's car within sight, or right behind it. */
  private seen(x: number, z: number) {
    const p = this.player.car.dyn;
    const dx = x - p.x;
    const dz = z - p.z;
    const dist = Math.hypot(dx, dz);
    return dist < 45 || (dist < 240 && dx * Math.cos(p.psi) + dz * Math.sin(p.psi) > -30);
  }

  /**
   * Moves a rival held up in traffic, where the player cannot see it, past the cars holding it
   * up into the nearest clear stretch of a lane ahead — no further than its budget allows.
   */
  private passJam(en: Entrant): boolean {
    const car = en.car;
    const d = en.driver!;
    const t = car.tracker;
    if (this.seen(car.dyn.x, car.dyn.z)) return false;
    const { line } = this.setup;
    const here = this.net.lineS(t.edge, t.s)!;
    const others = this.obstacles(this.traffic).filter((o) => o.owner !== en);
    const rel = others.map((o) => {
      let a = (((o.ls - here) % this.L) + this.L) % this.L;
      if (a > this.L / 2) a -= this.L;
      return { o, a };
    });
    const len = car.halfLength * 2;
    // past whatever is holding the car up
    const from = d.room + 2 * len + 8;
    // never past the player
    const reach = Math.min(en.budget, 260, this.player.progress - 45 - en.progress);
    for (let x = from; x <= reach; x += 5) {
      const loc = this.net.atLineS(line, here + x);
      const lw = loc.edge.laneWidth;
      const later = this.net.atLineS(line, here + x + 80);
      const lanes = Math.min(Math.round(loc.edge.lanesAt(loc.s)), Math.round(later.edge.lanesAt(later.s)));
      for (let k = 0; k < lanes; k++) {
        const mid = (k + 0.5) * lw;
        let clear = true;
        let ahead = Infinity;
        let vLead = 0;
        for (const { o, a } of rel) {
          if (o.lane !== k && Math.abs(o.fromLeft - mid) > lw / 2 + o.width / 2 - 0.2) continue;
          const g = a - x;
          if (g > -16 && g < 32) clear = false;
          else if (g >= 32 && g < ahead) {
            ahead = g;
            vLead = o.v;
          }
          if (!clear) break;
        }
        if (!clear) continue;
        const dd = loc.edge.laneCenter(loc.s, k);
        const fr = loc.edge.frame(loc.s, dd, this.f);
        if (this.seen(fr.x, fr.z)) continue;
        // arrive no faster than the car can brake for whatever comes next in that lane
        const vNew = Math.min(Math.max(car.dyn.vx, 0.6 * d.free), ahead === Infinity ? Infinity : Math.sqrt(vLead * vLead + 2 * 4 * (ahead - 12)));
        car.placeAt(loc.edge, loc.s, dd, vNew);
        en.progress += x;
        en.lastLs = this.net.lineS(loc.edge, loc.s);
        en.budget -= x;
        en.stuck = 0;
        d.reset(k);
        this.jumps++;
        return true;
      }
    }
    return false;
  }

  /** Back onto the race line where the car had got to, in the lane with the most room (rivals and traffic). */
  respawn(en: Entrant) {
    const ls = this.setup.startS + en.progress + 4;
    const loc = this.net.atLineS(this.setup.line, ls);
    const lanes = Math.max(1, Math.round(loc.edge.lanesAt(loc.s)));
    const here = this.net.lineS(loc.edge, loc.s)!;
    const others = this.obstacles(this.traffic).filter((o) => o.owner !== en);
    let best = 0;
    let bestGap = -Infinity;
    for (let k = 0; k < lanes; k++) {
      const from = (k + 0.5) * loc.edge.laneWidth;
      let gap = 60;
      for (const o of others) {
        if (Math.abs(o.fromLeft - from) > 2.6) continue;
        let along = (((o.ls - here) % this.L) + this.L) % this.L;
        if (along > this.L / 2) along -= this.L;
        gap = Math.min(gap, Math.abs(along));
      }
      if (gap > bestGap) {
        bestGap = gap;
        best = k;
      }
    }
    en.car.placeAt(loc.edge, loc.s, loc.edge.laneCenter(loc.s, best), 10);
    en.lastLs = this.net.lineS(loc.edge, loc.s);
    en.stuck = 0;
    en.driver?.reset(best);
  }

  /** Finished entrants by time, then the rest by distance covered. */
  standings(): Entrant[] {
    return this.entrants.slice().sort((a, b) => {
      if (a.finish !== null && b.finish !== null) return a.finish - b.finish;
      if (a.finish !== null) return -1;
      if (b.finish !== null) return 1;
      return b.progress - a.progress;
    });
  }

  rankOf(en: Entrant) {
    return this.standings().indexOf(en) + 1;
  }

  /** Distance still to go for the player (m). */
  get remaining() {
    return Math.max(0, this.distance - this.player.progress);
  }

  /** Results table: rank, name and time (or the gap for those still racing). */
  results(): [string, string][] {
    return this.standings().map((en, k) => {
      const who = en.driver ? en.name : '你';
      const time = en.finish !== null ? fmtRaceTime(en.finish) : `未完赛 · 还差 ${((this.distance - en.progress) / 1000).toFixed(2)} km`;
      return [`${k + 1}. ${who}`, time];
    });
  }
}

export function fmtRaceTime(t: number) {
  // round first, so that 119.996 s shows as 2:00.00 rather than 1:60.00
  const cs = Math.round(t * 100);
  const m = Math.floor(cs / 6000);
  return `${m}:${((cs - m * 6000) / 100).toFixed(2).padStart(5, '0')}`;
}
