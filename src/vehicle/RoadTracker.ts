/**
 * Keeps a vehicle attached to the road network: tracks (edge, s, d), moves
 * across junctions and open (gore) sides, and resolves barrier collisions.
 */
import { type Edge, type RoadNetwork, newProjection } from '../road/Network';
import type { Box2 } from './Collision';

export interface CollisionInfo {
  /** normal impact speed (m/s), 0 if none */
  impact: number;
  side: -1 | 0 | 1;
  scraping: boolean;
}

export interface TrackedBody {
  x: number;
  z: number;
  psi: number;
  halfWidth: number;
  halfLength: number;
  /** world velocity getter / setter */
  getVel(): [number, number];
  setVel(vx: number, vz: number): void;
  yawRate: number;
}

/** Allowed centre offsets for the whole body, not just its centre section.
 * Near a barrier the nose and tail can be on different bends or tapers. */
export function roadBounds(e: Edge, s: number, d: number, box: Box2) {
  const i = e.idx(s);
  const c = Math.cos(box.heading);
  const sn = Math.sin(box.heading);
  const ext = box.halfWidth * Math.abs(c * e.tx[i] + sn * e.tz[i]) + box.halfLength * Math.abs(sn * e.tx[i] - c * e.tz[i]);
  const bl = e.blAt(s);
  const br = e.brAt(s);
  let left = e.ol[i] < 0 ? bl + ext : bl - 2.5;
  let right = e.or[i] < 0 ? br - ext : br + 2.5;
  const margin = box.halfLength > 4 ? 1.5 : 0.5;
  if (d - ext < bl + margin || d + ext > br - margin) {
    const p = newProjection();
    for (const l of [-box.halfLength, box.halfLength]) {
      for (const w of [-box.halfWidth, box.halfWidth]) {
        e.project(box.x + c * l - sn * w, box.z + sn * l + c * w, s, p, 3);
        if (p.s < 0 || p.s > e.length) continue;
        const j = Math.floor(e.u(p.s));
        const k = Math.min(j + 1, e.n - 1);
        if (e.ol[j] < 0 && e.ol[k] < 0) left = Math.max(left, d + e.blAt(p.s) - p.d);
        if (e.or[j] < 0 && e.or[k] < 0) right = Math.min(right, d + e.brAt(p.s) - p.d);
      }
    }
  }
  return { left, right };
}

export class RoadTracker {
  edge: Edge;
  s: number;
  d = 0;
  /** reached the end of an exit ramp */
  terminal: Edge | null = null;
  private proj = newProjection();

  constructor(
    readonly net: RoadNetwork,
    edge: Edge,
    s: number,
  ) {
    this.edge = edge;
    this.s = s;
  }

  get y() {
    return this.edge.yAt(this.s);
  }

  roadHeading() {
    const i = this.edge.idx(this.s);
    return Math.atan2(this.edge.tz[i], this.edge.tx[i]);
  }

  /** Re-projects the body position; handles edge changes and barrier contacts. */
  update(body: TrackedBody): CollisionInfo {
    const info: CollisionInfo = { impact: 0, side: 0, scraping: false };
    this.terminal = null;
    let e = this.edge;
    const p = this.proj;
    e.project(body.x, body.z, this.s, p);
    // move through junctions
    for (let guard = 0; guard < 4; guard++) {
      if (p.s > e.length) {
        const next = this.pickNext(e.succ, body.x, body.z, 0);
        if (!next) {
          // end of the road (exit ramp terminal)
          this.terminal = e;
          p.s = e.length;
          break;
        }
        e = next.edge;
        p.s = next.s;
        p.d = next.d;
        continue;
      }
      if (p.s < 0) {
        const prev = this.pickNext(e.pred, body.x, body.z, 1);
        if (!prev) {
          // Reverse at the start of an entrance: clamp the actual car too.
          const tx = e.tx[0];
          const tz = e.tz[0];
          body.x = e.x[0] - tz * p.d;
          body.z = e.z[0] + tx * p.d;
          const [vx, vz] = body.getVel();
          const along = vx * tx + vz * tz;
          if (along < 0) body.setVel(vx - along * tx, vz - along * tz);
          p.s = 0;
          break;
        }
        e = prev.edge;
        p.s = prev.s;
        p.d = prev.d;
        continue;
      }
      break;
    }
    this.edge = e;
    this.s = Math.max(0, Math.min(e.length, p.s));
    this.d = p.d;

    // crossing into an adjacent edge through an open side
    const at = e.idx(this.s);
    if (this.d > e.brAt(this.s) && e.or[at] >= 0) this.transfer(e.or[at], body);
    else if (this.d < e.blAt(this.s) && e.ol[at] >= 0) this.transfer(e.ol[at], body);

    e = this.edge;
    const i = e.idx(this.s);
    const { left, right } = roadBounds(e, this.s, this.d, {
      x: body.x, z: body.z, heading: body.psi, halfLength: body.halfLength, halfWidth: body.halfWidth,
    });
    const nx = -e.tz[i];
    const nz = e.tx[i];
    const side = this.d > right ? 1 : this.d < left ? -1 : 0;
    if (side !== 0) {
      const pen = this.d - (side > 0 ? right : left);
      body.x -= nx * pen;
      body.z -= nz * pen;
      this.d -= pen;
      const [vx, vz] = body.getVel();
      const tx = e.tx[i];
      const tz = e.tz[i];
      let vt = vx * tx + vz * tz;
      let vn = vx * nx + vz * nz;
      if (vn * side > 0) {
        info.impact = Math.abs(vn);
        vn = -vn * 0.18;
        // friction while scraping along the wall
        vt *= Math.max(0.55, 1 - 0.04 - info.impact * 0.035);
        // align the car with the barrier
        const along = Math.cos(body.psi - Math.atan2(tz, tx)) >= 0 ? 0 : Math.PI;
        const target = Math.atan2(tz, tx) + along;
        let dpsi = target - body.psi;
        dpsi = Math.atan2(Math.sin(dpsi), Math.cos(dpsi));
        body.psi += dpsi * Math.min(0.5, 0.1 + info.impact * 0.04);
        body.yawRate *= 0.3;
      }
      info.side = side;
      info.scraping = true;
      body.setVel(tx * vt + nx * vn, tz * vt + nz * vn);
    }
    return info;
  }

  private transfer(id: number, body: TrackedBody) {
    const n = this.net.edges[id];
    const y = this.y;
    const p = n.projectAtHeight(body.x, body.z, y, this.proj);
    if (p.s < -1 || p.s > n.length + 1 || Math.abs(n.yAt(p.s) - y) > 1) return;
    const bl = n.blAt(p.s);
    const br = n.brAt(p.s);
    if (p.d < bl - 0.3 || p.d > br + 0.3) return;
    this.edge = n;
    this.s = Math.max(0, Math.min(n.length, p.s));
    this.d = p.d;
  }

  /** At a junction, choose the connected edge whose surface contains the point. */
  private pickNext(cands: Edge[], x: number, z: number, atEnd: 0 | 1) {
    let best: { edge: Edge; s: number; d: number } | null = null;
    let bestScore = Infinity;
    const p = newProjection();
    for (const c of cands) {
      c.project(x, z, atEnd ? c.length : 0, p, 12);
      const bl = c.blAt(p.s);
      const br = c.brAt(p.s);
      const outside = p.d < bl ? bl - p.d : p.d > br ? p.d - br : 0;
      const score = outside * 10 + Math.abs(p.d - (bl + br) / 2) * 0.05;
      if (score < bestScore) {
        bestScore = score;
        best = { edge: c, s: p.s, d: p.d };
      }
    }
    return best;
  }
}
