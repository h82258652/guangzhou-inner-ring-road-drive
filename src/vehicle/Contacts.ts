/**
 * Vehicle-to-vehicle contacts: cars driven by the full dynamics (the player,
 * race opponents) are pushed out of traffic cars and out of each other, and
 * exchange momentum, so that vehicles never drive through one another.
 */
import { obbOverlap, trafficBox, type Box2, type Overlap } from './Collision';
import type { Player } from './Player';
import type { Car } from '../traffic/Traffic';
import { clamp } from '../shared/math';
import { roadBounds } from './RoadTracker';
import { newFrame } from '../road/Network';

export interface Contact {
  a: Player;
  b: Player | Car;
  /** closing speed along the contact normal (m/s) */
  impact: number;
}

const TRAFFIC_MASS = 1500;
const RESTITUTION = 0.25;

const boxOf = (p: Player): Box2 => ({ x: p.dyn.x, z: p.dyn.z, heading: p.dyn.psi, halfLength: p.halfLength, halfWidth: p.halfWidth });

const outside = (start: number, end: number, reach: number) => (start > reach && end > reach) || (start < -reach && end < -reach);

/** Return the actual travel along the contact normal: a wall may stop us short. */
function move(p: Player, { nx, nz }: Overlap, distance: number) {
  const { x, z } = p.dyn;
  p.dyn.x += nx * distance;
  p.dyn.z += nz * distance;
  const wall = p.constrainToRoad();
  if (wall.impact > p.lastCollision.impact) p.lastCollision = wall;
  return nx * (p.dyn.x - x) + nz * (p.dyn.z - z);
}

function resolvePair(a: Player, b: Player | Car, sweep: boolean, out: Contact[]) {
  const other = 'dyn' in b ? boxOf(b) : trafficBox(b);
  const ov = obbOverlap(boxOf(a), other, sweep ? a.contactStart : undefined, sweep ? b.contactStart : undefined);
  if (!ov || ov.depth < 1e-6) return false;
  const ma = a.dyn.spec.mass;
  const mb = 'dyn' in b ? b.dyn.spec.mass : TRAFFIC_MASS;
  const [ax, az] = a.dyn.worldVelocity();
  const [bx, bz] = 'dyn' in b ? b.dyn.worldVelocity() : [Math.cos(b.heading) * b.v, Math.sin(b.heading) * b.v];
  const rel = (ax - bx) * ov.nx + (az - bz) * ov.nz;
  if (rel < 0) {
    const j = (-(1 + RESTITUTION) * rel) / (1 / ma + 1 / mb);
    a.dyn.setWorldVelocity(ax + (j / ma) * ov.nx, az + (j / ma) * ov.nz);
    if ('dyn' in b) {
      b.dyn.setWorldVelocity(bx - (j / mb) * ov.nx, bz - (j / mb) * ov.nz);
    } else {
      const along = Math.cos(b.heading) * ov.nx + Math.sin(b.heading) * ov.nz;
      b.v = Math.max(0, b.v - (j / mb) * along);
      b.bumped = Math.max(b.bumped, clamp(-rel * 0.5, 0.3, 2.5));
    }
    out.push({ a, b, impact: -rel });
  }
  // Traffic follows its lane. Two simulated bodies share the correction by mass.
  const share = 'dyn' in b ? mb / (ma + mb) : 1;
  const remaining = ov.depth - move(a, ov, ov.depth * share);
  if ('dyn' in b) {
    const rest = remaining + move(b, ov, -remaining);
    if (rest > 1e-6) move(a, ov, rest);
  } else if (remaining > 1e-6) {
    // If the player is pinned to a barrier, the traffic car must yield sideways.
    const f = b.edge.frame(b.s, b.d, newFrame());
    const lateral = f.nx * ov.nx + f.nz * ov.nz;
    if (Math.abs(lateral) > 0.5) {
      const { left, right } = roadBounds(b.edge, b.s, b.d, other);
      const shift = clamp(b.d - remaining / lateral, left, right) - b.d;
      b.d += shift;
      b.x += shift * f.nx;
      b.z += shift * f.nz;
    }
  }
  return true;
}

export function resolveContacts(bodies: Player[], cars: Car[]): Contact[] {
  const out: Contact[] = [];
  // Correcting one contact can push a body into a neighbour or a barrier.
  // Only the first pass spans time; subsequent passes settle the final poses.
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      const y = a.tracker.y;
      const start = a.contactStart;
      for (const car of cars) {
        const reach = a.halfLength + a.halfWidth + (car.len + car.width) / 2;
        if (outside(car.contactStart.x - start.x, car.x - a.dyn.x, reach) ||
            outside(car.contactStart.z - start.z, car.z - a.dyn.z, reach) ||
            Math.abs(car.y - y) > 3) continue;
        if (resolvePair(a, car, pass === 0, out)) moved = true;
      }
      for (let k = i + 1; k < bodies.length; k++) {
        const b = bodies[k];
        if (Math.abs(y - b.tracker.y) <= 3 && resolvePair(a, b, pass === 0, out)) moved = true;
      }
    }
    if (!moved) break;
  }
  for (const p of bodies) {
    p.contactStart.x = p.dyn.x;
    p.contactStart.z = p.dyn.z;
  }
  return out;
}
