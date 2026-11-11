/**
 * Nitro: a tank that empties while the boost is held and refills slowly on its
 * own; driving with some daring (overtaking, near misses, slipstreaming) tops
 * it up. The output ramps in and out so that the push is never a step.
 */
import { clamp } from '../shared/math';

export const NITRO = {
  /** seconds of boost from a full tank */
  capacity: 5,
  /** seconds to refill an empty tank without any bonus */
  refill: 45,
  /** the boost only lights with at least this much in the tank */
  minStart: 0.12,
  /** tank share earned per overtake (of traffic / of a race rival), near miss, per second in a slipstream */
  overtake: 0.05,
  overtakeRival: 0.12,
  nearMiss: 0.08,
  draftPerS: 0.045,
  /** at most one traffic overtake / near miss bonus per this many seconds (dense traffic is not a nitro tap) */
  overtakeEvery: 1.5,
  nearMissEvery: 1,
} as const;

export class Nitro {
  /** tank 0..1 */
  level: number;
  /** boost lit */
  active = false;
  /** ramped output 0..1 for the dynamics */
  out = 0;
  /** an emptied tank needs the button released before it lights again */
  private latch = false;

  constructor(
    level = 0.6,
    readonly capacity: number = NITRO.capacity,
    readonly refill: number = NITRO.refill,
  ) {
    this.level = level;
  }

  /** Advance by dt with the boost requested or not; returns the output for the dynamics. */
  update(dt: number, want: boolean): number {
    if (!want) this.latch = false;
    this.active = want && !this.latch && (this.active || this.level >= NITRO.minStart);
    if (this.active) {
      this.level -= dt / this.capacity;
      if (this.level <= 0) {
        this.level = 0;
        this.active = false;
        this.latch = true;
      }
    } else this.level = Math.min(1, this.level + dt / this.refill);
    this.out = clamp(this.out + (this.active ? dt * 7 : -dt * 4), 0, 1);
    return this.out;
  }

  add(amount: number) {
    this.level = clamp(this.level + amount, 0, 1);
  }

  reset(level = 0.6) {
    this.level = level;
    this.active = false;
    this.out = 0;
    this.latch = false;
  }
}

/** Another vehicle, as far as nitro bonuses are concerned. */
export interface BonusVehicle {
  /** stable identity (traffic car or race entrant) */
  key: object;
  x: number;
  y: number;
  z: number;
  /** forward speed (m/s) */
  v: number;
  heading: number;
  len: number;
  width: number;
  /** a race rival (worth more than a traffic car) */
  rival?: boolean;
}

export type BonusKind = 'overtake' | 'nearMiss' | 'draft';

interface Track {
  fwd: number;
  lat: number;
  minGap: number;
  touched: boolean;
  last: number;
}

/**
 * Watches the vehicles around the player: passing one (overtake), passing it
 * with less than a metre to spare without touching (near miss), and tucking in
 * close behind one at speed (slipstream) earn nitro.
 */
export class NitroBonus {
  private tracks = new Map<object, Track>();
  private t = 0;
  private lastOvertake = -99;
  private lastNearMiss = -99;
  /** seconds spent in a slipstream (0 when not drafting) */
  draftT = 0;

  update(
    dt: number,
    me: { x: number; y: number; z: number; psi: number; v: number; halfLength: number; halfWidth: number },
    others: Iterable<BonusVehicle>,
    touched: Set<object>,
  ): { kind: BonusKind; amount: number }[] {
    this.t += dt;
    const out: { kind: BonusKind; amount: number }[] = [];
    const c = Math.cos(me.psi);
    const s = Math.sin(me.psi);
    const seen = new Set<object>();
    let drafting = false;
    for (const o of others) {
      const dx = o.x - me.x;
      const dz = o.z - me.z;
      if (dx * dx + dz * dz > 60 * 60 || Math.abs(o.y - me.y) > 3) continue;
      // only vehicles going the same way
      if (Math.cos(o.heading - me.psi) < 0.5) continue;
      seen.add(o.key);
      const fwd = dx * c + dz * s;
      const lat = -dx * s + dz * c;
      const reach = o.len / 2 + me.halfLength;
      const gap = Math.abs(lat) - (o.width / 2 + me.halfWidth);
      let tr = this.tracks.get(o.key);
      if (!tr || Math.abs(tr.fwd - fwd) > 25) {
        tr = { fwd, lat, minGap: Infinity, touched: false, last: -99 };
        this.tracks.set(o.key, tr);
      }
      if (touched.has(o.key)) tr.touched = true;
      if (Math.abs(fwd) < reach + 1) tr.minGap = Math.min(tr.minGap, gap);
      // the other vehicle went from ahead of the player to behind: passed
      if (tr.fwd > reach * 0.5 && fwd <= reach * 0.5 && me.v > 8 && me.v - o.v > 1.5 && Math.abs(lat) < 9 && this.t - tr.last > 6) {
        if (!tr.touched) {
          if (o.rival || this.t - this.lastOvertake > NITRO.overtakeEvery) {
            out.push({ kind: 'overtake', amount: o.rival ? NITRO.overtakeRival : NITRO.overtake });
            if (!o.rival) this.lastOvertake = this.t;
          }
          if (tr.minGap < 0.9 && me.v - o.v > 4 && this.t - this.lastNearMiss > NITRO.nearMissEvery) {
            out.push({ kind: 'nearMiss', amount: NITRO.nearMiss });
            this.lastNearMiss = this.t;
          }
        }
        tr.last = this.t;
      }
      // well clear ahead again: a fresh pass can count
      if (fwd > reach + 6) {
        tr.minGap = Infinity;
        tr.touched = false;
      }
      tr.fwd = fwd;
      tr.lat = lat;
      // slipstream: close behind, in line, both at speed
      if (fwd > reach + 1 && fwd < reach + 20 && Math.abs(lat) < 1.2 && me.v > 15 && o.v > 10) drafting = true;
    }
    for (const k of this.tracks.keys()) if (!seen.has(k)) this.tracks.delete(k);
    this.draftT = drafting ? this.draftT + dt : 0;
    if (this.draftT > 0.6) out.push({ kind: 'draft', amount: NITRO.draftPerS * dt });
    return out;
  }

  reset() {
    this.tracks.clear();
    this.draftT = 0;
    this.lastOvertake = -99;
    this.lastNearMiss = -99;
  }
}
