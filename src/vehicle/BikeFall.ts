/**
 * An e-bike going down: a hard knock (a car, the barrier) throws it over. It
 * slides to a stop on its side, then the rider picks it up again and is put
 * back in a lane. Light as it is, an e-bike falls from knocks a car would
 * shrug off.
 */
import type { Controls } from './Dynamics';
import { clamp, smoothstep } from '../shared/math';

/** closing speed (m/s) that throws an e-bike over */
export const FALL_IMPACT = 4.5;
const FALL_DOWN = 0.35;
const FALL_GETUP = 1.9;
const FALL_END = 2.4;
/** lean of a bike lying on its side (rad) */
const LYING = 1.35;

export class BikeFall {
  /** seconds since the fall began (< 0: upright) */
  t = -1;
  /** side the bike falls to: 1 right, -1 left */
  side = 1;
  readonly controls: Controls = { throttle: 0, brake: 0.7, steer: 0, handbrake: false, boost: 0 };

  get down() {
    return this.t >= 0;
  }

  /** Throws the bike over (ignored while it is already down). */
  trigger(side: number) {
    if (this.t >= 0) return;
    this.t = 0;
    this.side = side < 0 ? -1 : 1;
  }

  /** Advances the fall; true when the rider is up again (the bike should be put back in a lane). */
  update(dt: number): boolean {
    if (this.t < 0) return false;
    this.t += dt;
    if (this.t < FALL_END) return false;
    this.t = -1;
    return true;
  }

  /** Extra roll of the bike (rad, positive = to the right). */
  roll() {
    if (this.t < 0) return 0;
    const over = smoothstep(0, FALL_DOWN, this.t) * (1 - smoothstep(FALL_GETUP, FALL_END, this.t));
    // a little bounce as it hits the road
    const bounce = this.t > FALL_DOWN ? Math.sin((this.t - FALL_DOWN) * 18) * Math.exp(-(this.t - FALL_DOWN) * 7) * 0.08 : 0;
    return this.side * clamp(over * LYING - bounce, 0, LYING);
  }

  reset() {
    this.t = -1;
  }
}
