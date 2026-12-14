/** 2D oriented-box overlap (separating axis theorem) in the XZ plane. */
import type { Car } from '../traffic/Traffic';

export interface Box2 {
  x: number;
  z: number;
  heading: number;
  halfLength: number;
  halfWidth: number;
}

export interface Overlap {
  depth: number;
  /** unit normal pointing from b towards a */
  nx: number;
  nz: number;
}

export const trafficBox = (c: Car): Box2 => ({ x: c.x, z: c.z, heading: c.heading, halfLength: c.len / 2, halfWidth: c.width / 2 });

type Position = Pick<Box2, 'x' | 'z'>;

/** Swept SAT for relative translation at the current headings. Each axis
 * gives a time interval; the last one entered gives the impact normal,
 * even if the centres have already passed each other by the end of the frame. */
export function obbOverlap(a: Box2, b: Box2, fromA: Position = a, fromB: Position = b): Overlap | null {
  const ax = Math.cos(a.heading);
  const az = Math.sin(a.heading);
  const bx = Math.cos(b.heading);
  const bz = Math.sin(b.heading);
  const c = Math.abs(ax * bx + az * bz);
  const s = Math.abs(ax * bz - az * bx);
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  const dx0 = fromA.x - fromB.x;
  const dz0 = fromA.z - fromB.z;
  let enter = 0;
  let leave = 1;
  let hit: Overlap | null = null;
  const push = { depth: Infinity, nx: 0, nz: 0 };
  const axis = (x: number, z: number, extent: number) => {
    const end = dx * x + dz * z;
    const start = dx0 * x + dz0 * z;
    const travel = end - start;
    if (extent - Math.abs(end) < push.depth) {
      const sign = end >= 0 ? 1 : -1;
      push.depth = extent - Math.abs(end);
      push.nx = sign * x;
      push.nz = sign * z;
    }
    if (Math.abs(travel) < 1e-9) return Math.abs(end) < extent;
    const sign = travel < 0 ? 1 : -1;
    const t = (sign * extent - start) / travel;
    if (t >= enter) {
      enter = t;
      hit = { depth: extent - end * sign, nx: x * sign, nz: z * sign };
    }
    leave = Math.min(leave, (-sign * extent - start) / travel);
    return enter < leave;
  };
  if (!axis(ax, az, a.halfLength + c * b.halfLength + s * b.halfWidth) ||
      !axis(-az, ax, a.halfWidth + s * b.halfLength + c * b.halfWidth) ||
      !axis(bx, bz, b.halfLength + c * a.halfLength + s * a.halfWidth) ||
      !axis(-bz, bx, b.halfWidth + s * a.halfLength + c * a.halfWidth)) return null;
  // Already touching at the start: use the shallowest penetration, or
  // allow the vehicles to separate if they have moved apart.
  return hit ?? (push.depth > 0 ? push : null);
}
