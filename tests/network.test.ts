import { describe, expect, it } from 'vitest';
import { loadNetwork } from './helpers';
import type { LineId } from '../src/shared/types';
import { newFrame, newProjection } from '../src/road/Network';

const net = loadNetwork();

describe('road network data', () => {
  it('has two closed lines of realistic length', () => {
    for (const line of ['A', 'B'] as LineId[]) {
      const L = net.lines[line];
      expect(L.length).toBeGreaterThan(22000);
      expect(L.length).toBeLessThan(25000);
      for (let k = 0; k < L.edges.length; k++) {
        const a = L.edges[k];
        const b = L.edges[(k + 1) % L.edges.length];
        expect(a.to).toBe(b.from);
        expect(a.lanes[a.n - 1]).toBe(b.lanes[0]);
        // geometric continuity at the junction
        expect(Math.hypot(a.x[a.n - 1] - b.x[0], a.z[a.n - 1] - b.z[0])).toBeLessThan(0.05);
      }
    }
  });

  it('A line runs counter-clockwise and B line clockwise', () => {
    const area = (line: LineId) => {
      let a = 0;
      const pts: [number, number][] = [];
      for (const e of net.lines[line].edges) for (let i = 0; i < e.n - 1; i += 4) pts.push([e.x[i], -e.z[i]]);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const q = pts[(i + 1) % pts.length];
        a += p[0] * q[1] - q[0] * p[1];
      }
      return a / 2;
    };
    expect(area('A')).toBeGreaterThan(1e7);
    expect(area('B')).toBeLessThan(-1e7);
  });

  it('keeps grades drivable and decks above ground', () => {
    for (const e of net.edges) {
      for (const next of e.succ) expect(e.y[e.n - 1], `junction ${e.id} -> ${next.id}`).toBe(next.y[0]);
      for (let i = 1; i < e.n; i++) {
        // The exported heights are rounded to centimetres.
        expect(Math.abs(e.y[i] - e.y[i - 1])).toBeLessThanOrEqual(e.ds * (e.kind === 'main' ? 0.05 : 0.08) + 0.0101);
        if (e.ol[i] < 0 && e.or[i] < 0) expect(e.br[i] - e.bl[i]).toBeGreaterThan(3.2);
        expect(e.y[i]).toBeGreaterThanOrEqual(0);
        expect(e.y[i]).toBeLessThan(35);
      }
    }
  });

  it('joins the facing pavement edges across open tapers, including curved merges', () => {
    const f = newFrame();
    const p = newProjection();
    let maxGap = 0;
    let maxStep = 0;
    for (const e of net.edges) {
      for (const side of [-1, 1]) {
        for (let i = 0; i < e.n; i++) {
          const other = net.edges[(side < 0 ? e.ol : e.or)[i]];
          if (!other) continue;
          e.frame(i * e.ds, side < 0 ? e.bl[i] : e.br[i], f);
          other.project(f.x, f.z, 0, p, other.n);
          if (p.s <= 0 || p.s >= other.length || (side < 0 ? other.or : other.ol)[other.idx(p.s)] !== e.id) continue;
          maxGap = Math.max(maxGap, other.blAt(p.s) - p.d, p.d - other.brAt(p.s));
          maxStep = Math.max(maxStep, Math.abs(other.yAt(p.s) - f.y));
        }
      }
    }
    expect(maxGap).toBeLessThan(0.1);
    expect(maxStep).toBeLessThan(0.1);
  });

  it('has numbered exits on both lines, including left-side exits', () => {
    for (const line of ['A', 'B'] as LineId[]) {
      const ex = net.exits.filter((x) => x.line === line && x.code);
      expect(ex.length).toBeGreaterThanOrEqual(15);
      expect(ex.every((x) => x.code.startsWith(line))).toBe(true);
    }
    expect(net.exits.some((x) => x.side === 'left')).toBe(true);
    expect(net.entrances.filter((e) => e.line === 'A').length).toBeGreaterThanOrEqual(12);
  });

  it('numbers exits as on the real road: A1–A19 without A5, B1–B19, in driving order', () => {
    const codes = (line: LineId) =>
      net.exits
        .filter((x) => x.line === line && x.code)
        .sort((a, b) => a.s - b.s)
        .map((x) => Number(x.code.slice(1)));
    for (const line of ['A', 'B'] as LineId[]) {
      const nums = codes(line);
      // increasing around the loop: exactly one wrap from the last number back to the first
      const wraps = nums.filter((n, k) => n < nums[(k - 1 + nums.length) % nums.length]).length;
      expect(wraps).toBe(1);
      expect(new Set(nums).size).toBe(nums.length);
    }
    expect([...codes('A')].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect([...codes('B')].sort((a, b) => a - b)).toEqual(Array.from({ length: 19 }, (_, k) => k + 1));
    const x = (code: string) => net.exits.find((e) => e.code === code)!;
    // A5 (Ruyifang radial) is not open yet; A6 leaves on the left towards Huangsha Avenue / the Pearl River Tunnel
    expect(net.exits.find((e) => e.code === 'A5')).toBeUndefined();
    expect(x('A6').side).toBe('left');
    expect(x('A6').names).toContain('珠江隧道');
    expect(x('B16').names).toContain('珠江隧道');
    // north-west corner of the B line: 增槎路 (left) before 东风西路, then 环市西路 at 西场
    expect(x('B18').names[0]).toBe('增槎路');
    expect(x('B18').side).toBe('left');
    expect(x('B19').names[0]).toBe('东风西路');
    expect(x('B1').names[0]).toBe('环市西路');
    // the ramp at the north end of 江湾大桥 has no exit number
    expect(net.exits.filter((e) => !e.code).map((e) => e.names[0])).toEqual(['大沙头路']);
  });

  it('models 东濠涌高架 as a double-deck viaduct leading back onto the ring', () => {
    const decks: Record<string, { e: (typeof net.edges)[number]; s: number }[]> = {};
    for (const [code, line, dir] of [
      ['A12', 'A', '北行'],
      ['B4', 'B', '南行'],
    ] as const) {
      const x = net.exits.find((e) => e.code === code)!;
      expect(x.terminals).toEqual([]);
      // follow the ramps from the exit until they join the ring again
      let e = net.edges[x.edge];
      let len = 0;
      const names = new Set<string>();
      const samples: { e: typeof e; s: number }[] = [];
      for (let k = 0; k < 20 && e.kind === 'ramp'; k++) {
        for (let s = 0; s < e.length; s += 5) {
          names.add(net.nameAt(e, s));
          if (net.nameAt(e, s).startsWith('东濠涌高架')) samples.push({ e, s });
        }
        len += e.length;
        e = e.succ.find((n) => n.kind === 'main') ?? e.succ[0];
      }
      expect(e.kind).toBe('main');
      expect(e.line).toBe(line);
      expect(len).toBeGreaterThan(3500);
      expect(names).toContain(`东濠涌高架（${dir}）`);
      // a city viaduct: 40 km/h, two lanes (apart from the tapers where it leaves the ring)
      for (const { e: d, s } of samples) expect(d.speedAt(s)).toBeLessThanOrEqual(40);
      expect(samples.filter(({ e: d, s }) => Math.round(d.lanesAt(s)) === 2).length / samples.length).toBeGreaterThan(0.9);
      decks[dir] = samples;
    }
    // where the decks are stacked the northbound one runs on top, with room for traffic underneath
    let stacked = 0;
    const p = { s: 0, d: 0, dist: 0 };
    for (const { e, s } of decks['北行']) {
      const f = e.frame(s, 0, { x: 0, y: 0, z: 0, tx: 1, tz: 0, nx: 0, nz: 1, grade: 0 });
      for (const lo of decks['南行']) {
        if (Math.hypot(lo.e.x[lo.e.idx(lo.s)] - f.x, lo.e.z[lo.e.idx(lo.s)] - f.z) > 4) continue;
        lo.e.project(f.x, f.z, lo.s, p, 10);
        if (Math.abs(p.d) > 3) continue;
        stacked++;
        expect(e.yAt(s) - lo.e.yAt(p.s)).toBeGreaterThan(6);
        break;
      }
    }
    expect(stacked).toBeGreaterThan(100);
  });

  it('speed limits follow the 60 km/h rule with lower limits on curves and ramps', () => {
    for (const e of net.edges) {
      const max = Math.max(...e.speed);
      if (e.kind === 'main') expect(max).toBeLessThanOrEqual(60);
      else expect(max).toBeLessThanOrEqual(40);
    }
  });

  it('projects points back onto edges', () => {
    const e = net.lines.A.edges[3];
    const p = { s: 0, d: 0, dist: 0 };
    const fr = e.frame(e.length / 2, 1.75, { x: 0, y: 0, z: 0, tx: 1, tz: 0, nx: 0, nz: 1, grade: 0 });
    e.project(fr.x, fr.z, e.length / 2 - 10, p);
    expect(Math.abs(p.s - e.length / 2)).toBeLessThan(0.2);
    expect(Math.abs(p.d - 1.75)).toBeLessThan(0.05);
  });
});
