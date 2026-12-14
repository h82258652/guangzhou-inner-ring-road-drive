/** Trip routing on the directed road network, including the open sides of exit tapers. */
import type { Edge, RoadNetwork } from '../road/Network';
import { clamp } from '../shared/math';
import type { ExitFile } from '../shared/types';

export interface TripGuide {
  title: string;
  instruction: string;
  lanes?: { count: number; current: number; recommended: number; turn: ExitFile['side'] | null };
  /** Next turn off the main line, which may be a shortcut rather than the destination. */
  turn?: { exit: ExitFile; distance: number };
  /** Remaining route in driving order, starting partway along the first edge. */
  route: Edge[];
  startS: number;
  destination: ExitFile;
}

const distanceText = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.ceil(m / 10) * 10} m`);

export class TripNavigator {
  private readonly next = new Map<Edge, Edge>();
  private readonly exits: ExitFile[];
  private readonly goal: Edge;

  constructor(readonly net: RoadNetwork, readonly destination: ExitFile) {
    this.exits = net.exits.filter((x) => x.line === destination.line);
    this.goal = net.edges[destination.edge];
    // Work backwards once. Each reachable edge gets its shortest forward continuation,
    // so passing a turn or taking the viaduct immediately gives a new route from there.
    const costs = new Map([[this.goal, 0]]);
    const queue = [this.goal];
    for (const edge of queue) {
      for (const prev of edge.pred) {
        const cost = costs.get(edge)! + prev.length;
        if (cost >= (costs.get(prev) ?? Infinity)) continue;
        costs.set(prev, cost);
        this.next.set(prev, edge);
        queue.push(prev);
      }
    }
  }

  private path(edge: Edge): Edge[] {
    const route = [edge];
    while (this.next.has(edge)) {
      edge = this.next.get(edge)!;
      route.push(edge);
    }
    // Any street branch downstream of the chosen exit counts as arrival.
    while (edge.kind === 'ramp' && edge.succ[0]?.kind === 'ramp') {
      edge = edge.succ[0];
      route.push(edge);
    }
    return route;
  }

  private rampGuide(edge: Edge, s: number, entered: ExitFile | null): TripGuide {
    const destination = this.destination;
    const title = `${destination.code} ${destination.names[0]}`;
    const route = this.path(edge);
    let instruction = `汇入内环路 ${destination.line}线`;
    if (entered === destination) {
      instruction = destination.terminals.length ? '沿匝道行驶至终点' : `沿东濠涌高架行驶，汇回 ${destination.line}线后到达`;
    } else if (entered && entered.terminals.length) {
      const side = entered.side === 'left' ? '右' : '左';
      const main = this.net.edges[(entered.side === 'left' ? edge.or : edge.ol)[edge.idx(s)]];
      if (main?.kind === 'main' && main.line === destination.line) {
        const at = this.net.atLineS(main.line, entered.s + s);
        return { title, instruction: `误入 ${entered.code || entered.names[0]}，向${side}返回主线`, route: this.path(at.edge), startS: at.s, destination };
      }
      instruction = `驶离后就近上 ${destination.line}线，继续前往 ${destination.code}`;
    } else if (entered) {
      instruction = `沿东濠涌高架行驶，再汇入 ${destination.line}线`;
    } else if (edge === this.goal && edge.succ[0]) {
      // Starting on the entrance end of the destination viaduct is not a completed crossing.
      route.push(...this.path(edge.succ[0]));
    }
    return { title, instruction, route, startS: s, destination };
  }

  guide(edge: Edge, s: number, d: number, entered: ExitFile | null): TripGuide {
    if (edge.kind === 'ramp') return this.rampGuide(edge, s, entered);
    const destination = this.destination;
    const title = `${destination.code} ${destination.names[0]}`;
    if (edge.lineS0 == null || edge.line !== destination.line) {
      return { title, instruction: `请从下一出口驶离，换到 ${destination.line}线`, route: [], startS: s, destination };
    }
    const ls = edge.lineS0 + s;
    const length = this.net.lines[edge.line].length;
    const ahead = (x: ExitFile) => (x.s - ls + length) % length;
    const past = (x: ExitFile) => (ls - x.s + length) % length;
    // The diverge node is the *start* of the deceleration lane. Keep guiding into
    // the ramp until its open side ends, even across the mileage wrap at Guangzhou Station.
    const open = this.exits.find((x) => {
      const ramp = this.net.edges[x.edge];
      const offset = past(x);
      if (offset >= ramp.length) return false;
      const neighbour = (x.side === 'left' ? ramp.or : ramp.ol)[ramp.idx(offset)];
      return this.net.edges[neighbour]?.kind === 'main';
    });
    const ramp = open && this.net.edges[open.edge];
    const taking = ramp && ramp.pred.some((prev) => this.next.get(prev) === ramp);
    const route = this.path(taking ? ramp : edge);
    const firstRamp = route.find((e) => e.kind === 'ramp');
    const exit = this.exits.find((x) => x.edge === firstRamp?.id);
    if (!exit) throw new Error(`无法从 ${edge.line}线规划前往 ${destination.code} 的行程`);
    const distance = taking ? 0 : ahead(exit);
    const label = exit === destination ? title : `${exit.code} 东濠涌高架 → ${destination.code}`;
    const guide: TripGuide = {
      title: `${label} · ${distance < 1 ? '现在' : distanceText(distance)}`,
      instruction: `沿内环路 ${edge.line}线行驶`,
      turn: { exit, distance },
      route,
      startS: taking ? past(exit) : s,
      destination,
    };
    if (distance > 1800) return guide;

    const count = Math.max(1, Math.round(edge.lanesAt(s)));
    const current = clamp(edge.laneIndex(s, d), 0, count - 1);
    const recommended = exit.side === 'left' ? 0 : count - 1;
    const side = exit.side === 'left' ? '左' : '右';
    // Keep the arrow straight until we have cleared the earlier fork (notably B9 before B10).
    const pass = open ?? this.exits.reduce((first, x) => (ahead(x) < ahead(first) ? x : first), exit);
    if (pass !== exit) {
      guide.lanes = { count, current, recommended, turn: null };
      guide.instruction = `直行通过 ${pass.code || pass.names[0]}，${exit.code} 在${side}侧`;
    } else {
      guide.lanes = { count, current, recommended, turn: exit.side };
      guide.instruction = taking ? `向${side}驶入 ${exit.code} 匝道` : `${current === recommended ? '保持' : '请变道至'}最${side}车道`;
    }
    return guide;
  }
}
