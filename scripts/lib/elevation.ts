/** Fit the OSM layer heights to a continuous road profile with hard slope,
 * junction and bridge-clearance constraints. */
import { type Edge, GRADE_MAIN, GRADE_RAMP, isSurfaceLink, type Network } from './network';
import { clamp } from '../../src/shared/math';
import { BARRIER_WIDTH, GIRDER_DEPTH, TRAFFIC_HEADROOM } from '../../src/road/Clearance';

export { GRADE_MAIN, GRADE_RAMP };
// Allow for the slope across a sample interval and rounding in network.json.
export const CLEARANCE = TRAFFIC_HEADROOM + GIRDER_DEPTH + 0.35;
const MAX_HEIGHT = 30;

interface Sample {
  e: Edge;
  i: number;
  id: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  width: number;
}

function sample(e: Edge, i: number, id: number): Sample {
  const prev = e.pts[Math.max(0, i - 1)];
  const next = e.pts[Math.min(e.pts.length - 1, i + 1)];
  const len = Math.hypot(next[0] - prev[0], next[1] - prev[1]) || 1;
  const tx = (next[0] - prev[0]) / len;
  const tz = (next[1] - prev[1]) / len;
  const d = (e.bl[i] + e.br[i]) / 2;
  return { e, i, id, x: e.pts[i][0] - tz * d, z: e.pts[i][1] + tx * d, tx, tz, width: (e.br[i] - e.bl[i]) / 2 };
}

/** Intersect oriented strips rather than discs around centreline points.
 * Adjacent samples on an oblique crossing can each constrain the other deck. */
function overlaps(a: Sample, b: Sample) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const c = Math.abs(a.tx * b.tx + a.tz * b.tz);
  const s = Math.abs(a.tx * b.tz - a.tz * b.tx);
  const ah = a.e.ds * 0.55;
  const bh = b.e.ds * 0.55;
  return Math.abs(dx * a.tx + dz * a.tz) < ah + bh * c + (b.width + BARRIER_WIDTH) * s &&
    Math.abs(dx * b.tx + dz * b.tz) < bh + ah * c + (a.width + BARRIER_WIDTH) * s &&
    Math.abs(dz * a.tx - dx * a.tz) < a.width + b.width * c + bh * s + BARRIER_WIDTH &&
    Math.abs(dz * b.tx - dx * b.tz) < b.width + a.width * c + ah * s + BARRIER_WIDTH;
}

function crossings(net: Network, samples: Sample[]) {
  const grid = new Map<number, Sample[]>();
  const groups: { a: Sample; b: Sample }[][] = [];
  const last = new Map<number, { a: Sample; b: Sample }[]>();
  const owner = ({ e, i }: Sample) => net.edges[e.coupleEdge[i]] ?? e;
  const attached = ({ e, i }: Sample, other: Edge) => {
    const t = net.edges[e.coupleEdge[i]];
    if (t === other || (t?.line && t.line === other.line) || e.ol[i] === other.id || e.or[i] === other.id) return true;
    // A split immediately before the taper of a short entrance ramp.
    return e.length - i * e.ds < 5 && net.nodes.get(e.toNode)!.out.some((id) => net.edges[id].coupleEdge[0] === other.id);
  };
  const node = ({ e, i }: Sample) => i * e.ds < 10 ? e.fromNode : e.length - i * e.ds < 10 ? e.toNode : null;
  for (const b of samples) {
    const x = Math.floor(b.x / 24);
    const z = Math.floor(b.z / 24);
    for (let u = x - 1; u <= x + 1; u++) {
      for (let v = z - 1; v <= z + 1; v++) {
        const cell = grid.get(u * 65536 + v);
        if (!cell) continue;
        for (const a of cell) {
          // A looping ramp can cross itself at very different chainages.
          if ((a.e === b.e && (b.i - a.i) * a.e.ds < 30) || (a.e.line && a.e.line === b.e.line) || !overlaps(a, b)) continue;
          if (attached(a, b.e) || attached(b, a.e) || (node(a) !== null && node(a) === node(b))) continue;
          const key = a.e.id * net.edges.length + b.e.id;
          let list = last.get(key);
          const prev = list?.at(-1);
          // The very same ramps can cross again with their order reversed.
          if (!list || !prev || (b.i - prev.b.i) * b.e.ds > 35 || Math.abs(a.i - prev.a.i) * a.e.ds > 50) {
            list = [];
            last.set(key, list);
            groups.push(list);
          }
          list.push({ a, b });
        }
      }
    }
    const key = x * 65536 + z;
    let cell = grid.get(key);
    if (!cell) grid.set(key, (cell = []));
    cell.push(b);
  }
  const pairs: { up: Sample; lo: Sample }[] = [];
  const level = (p: Sample) => owner(p).layer[p.e.coupleIdx[p.i] >= 0 ? p.e.coupleIdx[p.i] : p.i];
  for (const group of groups) {
    // A layer tag can change partway across a bridge. Use one order for the crossing.
    const votes = group.reduce((n, { a, b }) => n + Math.sign(level(a) - level(b)), 0);
    const aUp = votes > 0 || (votes === 0 && group[0].b.e.kind !== 'main');
    for (const { a, b } of group) pairs.push(aUp ? { up: a, lo: b } : { up: b, lo: a });
  }
  return pairs;
}

interface Link {
  to: number;
  rise: number;
}

/** Least profile above the targets satisfying y[to] >= y[from] + rise.
 * Reversing the links and negating heights gives the greatest lower profile. */
function propagate(links: Link[][], y: Float64Array, ceiling: number) {
  const pending = new Uint8Array(y.length).fill(1);
  const queue = links.map((_, i) => i);
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k];
    pending[i] = 0;
    for (const { to, rise } of links[i]) {
      const h = Math.min(ceiling, y[i] + rise);
      if (y[to] >= h - 1e-8) continue;
      y[to] = h;
      if (!pending[to]) {
        pending[to] = 1;
        queue.push(to);
      }
    }
  }
}

export function solveElevation(net: Network) {
  let n = 0;
  const byEdge = net.edges.map((e) => e.pts.map((_, i) => sample(e, i, n++)));
  const samples = byEdge.flat();
  const forward: Link[][] = samples.map(() => []);
  const reverse: Link[][] = samples.map(() => []);
  const constrain = (a: Sample, b: Sample, rise: number) => {
    forward[a.id].push({ to: b.id, rise });
    reverse[b.id].push({ to: a.id, rise });
  };
  const join = (a: Sample, b: Sample, tolerance = 0) => {
    constrain(a, b, -tolerance);
    constrain(b, a, -tolerance);
  };
  const junction = new Map<number, Sample>();
  const anchors: number[] = [];
  for (const a of samples) {
    const { e, i } = a;
    if (i > 0) join(byEdge[e.id][i - 1], a, e.ds * (e.kind === 'main' ? GRADE_MAIN : GRADE_RAMP));
    if (e.coupleEdge[i] >= 0) join(a, byEdge[e.coupleEdge[i]][e.coupleIdx[i]]);
    if (i === 0 || i === e.pts.length - 1) {
      const id = i === 0 ? e.fromNode : e.toNode;
      const prev = junction.get(id);
      if (prev) join(prev, a);
      else junction.set(id, a);
      const node = net.nodes.get(id)!;
      if ((!node.in.length || !node.out.length) && !e.layer[i] && e.coupleEdge[i] < 0) anchors.push(a.id);
    }
    if (isSurfaceLink(e.chain[e.srcWay[i]].way.id)) anchors.push(a.id);
  }
  const pairs = crossings(net, samples);
  for (const { up, lo } of pairs) constrain(lo, up, CLEARANCE);

  const floor = new Float64Array(n);
  const ceiling = new Float64Array(n).fill(-MAX_HEIGHT);
  propagate(forward, floor, MAX_HEIGHT);
  for (const id of anchors) {
    if (floor[id] > 1e-6) {
      const { e, i } = samples[id];
      throw new Error(`Ground connection ${e.id}[${i}] would float ${floor[id].toFixed(2)} m above the street`);
    }
    ceiling[id] = 0;
  }
  propagate(reverse, ceiling, 0);
  const project = (target: Float64Array) => {
    const up = target.map((y, i) => clamp(y, floor[i], -ceiling[i]));
    const down = up.map((y) => -y);
    propagate(forward, up, MAX_HEIGHT);
    propagate(reverse, down, 0);
    return up.map((h, i) => (h - down[i]) / 2);
  };
  let y = project(Float64Array.from(samples, ({ e, i }) => e.yTarget[i]));
  // Round the crests, then reapply all constraints together. The average
  // of two feasible profiles is feasible, including at the wrap of a loop.
  for (let pass = 0; pass < 12; pass++) {
    y = project(y.map((h, i) => {
      const p = samples[i];
      return p.i && p.i < p.e.pts.length - 1 ? (y[i - 1] + h * 2 + y[i + 1]) / 4 : h;
    }));
  }
  let maxGrade = 0;
  for (const { e, i, id } of samples) {
    e.y[i] = y[id];
    e.struct[i] = e.y[i] > 2.2 ? 1 : 0;
    if (i) maxGrade = Math.max(maxGrade, Math.abs(e.y[i] - e.y[i - 1]) / e.ds);
  }
  const details = pairs.filter(({ up, lo }) => y[up.id] - y[lo.id] < CLEARANCE - 1e-5)
    .map(({ up, lo }) => ({ a: up.e.id, ia: up.i, b: lo.e.id, ib: lo.i, dy: y[up.id] - y[lo.id] }));
  return { violations: details.length, maxGrade, details };
}
