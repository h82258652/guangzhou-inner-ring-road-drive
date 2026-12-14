import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../src/core/Settings';
import { Session } from '../src/game/Session';
import type { Edge } from '../src/road/Network';
import { loadNetwork } from './helpers';

const net = loadNetwork();
const exit = (code: string) => net.exits.find((x) => x.code === code)!;
const trip = (code: string, start = 'main:40') =>
  new Session(net, { ...defaultSettings().options, mode: 'trip', line: exit(code).line, destination: code, start });

function drive(session: Session, { edge, s }: { edge: Edge; s: number }, lane = 0) {
  return session.update(0.1, { edge, s, d: edge.laneCenter(s, lane), speed: 12, gear: 2, impact: 0, terminal: null });
}

describe('connector trips', () => {
  const x = exit('A12');
  const edge = net.edges[x.edge];
  const merge = net.entrances.find((en) => en.edge === edge.id)!;

  it('ignores an aborted exit but finishes once when merging through the open side at the far end', () => {
    const session = trip(x.code);
    drive(session, { edge, s: 20 });
    drive(session, net.atLineS(x.line, x.s + 30));
    expect(session.ended).toBe(false);
    drive(session, { edge, s: 20 });
    drive(session, { edge, s: edge.length - 60 });
    const events = drive(session, net.atLineS(x.line, merge.s - 50));
    expect(events.find((ev) => ev.end)?.end).toMatchObject({ reason: 'trip-done', exit: x });
    expect(drive(session, net.atLineS(x.line, merge.s + 10))).toEqual([]);
  });

  it('does not count starting on the entrance or passing through en route to another exit', () => {
    for (const session of [trip(x.code, `ramp:${net.entrances.indexOf(merge)}`), trip('A18'), new Session(net, defaultSettings().options)]) {
      drive(session, { edge, s: edge.length - 380 });
      drive(session, net.atLineS(x.line, merge.s + 10));
      expect(session.ended).toBe(false);
    }
  });
});

describe('trip navigation', () => {
  it('keeps the left through lane past B9 and turns only at B10', () => {
    const session = trip('B10');
    const b9 = exit('B9');
    const b10 = exit('B10');
    for (const offset of [-1100, -100, 30]) {
      drive(session, net.atLineS('B', b9.s + offset), 1);
      expect(session.guidance?.title).toContain('B10');
      expect(session.guidance?.instruction).toContain('直行通过 B9');
      expect(session.guidance?.lanes).toEqual({ count: 3, current: 1, recommended: 0, turn: null });
      expect(session.guidance?.route).not.toContain(net.edges[b9.edge]);
      expect(session.guidance?.route.at(-1)).toBe(net.edges[b10.edge]);
    }
    drive(session, net.atLineS('B', b10.s - 100));
    expect(session.guidance?.lanes).toMatchObject({ current: 0, turn: 'left' });
    expect(session.guidance?.instruction).toContain('保持最左车道');
  });

  it('replans once after the actual taper, keeping the selected destination', () => {
    const session = trip('B10');
    const x = exit('B10');
    drive(session, net.atLineS('B', x.s - 10));
    drive(session, net.atLineS('B', x.s + 60));
    expect(session.guidance?.route[0]).toBe(net.edges[x.edge]);
    expect(session.missed).toBe(false);
    const past = net.atLineS('B', x.s + 120);
    const events = drive(session, past);
    expect(events.some((ev) => ev.text?.includes('错过 B10'))).toBe(true);
    expect(session.guidance?.route[0]).toBe(past.edge);
    expect(session.guidance?.route.at(-1)).toBe(net.edges[x.edge]);
    expect(session.guidance?.turn?.distance).toBeCloseTo(net.lines.B.length - 120);
    expect(drive(session, net.atLineS('B', x.s + 140))).toEqual([]);
    expect(session.ended).toBe(false);
  });

  it('keeps long and wraparound tapers available and reroutes via a shorter connecting viaduct', () => {
    for (const code of ['A6', 'A19']) {
      const session = trip(code);
      const x = exit(code);
      for (const offset of [-2, 0, 180, 247, 250]) {
        drive(session, net.atLineS('A', x.s + offset));
        expect(session.missed).toBe(false);
        expect(session.guidance?.turn?.exit).toBe(x);
      }
      drive(session, net.atLineS('A', x.s + 450));
      expect(session.guidance?.turn?.exit).toBe(exit('A12'));
      expect(session.guidance?.route).toContain(net.edges[x.edge]);
      expect(session.guidance?.route).toContain(net.edges[exit('A12').edge]);
    }
  });

  it('guides back to the main line only while the wrong ramp still has an open side', () => {
    const session = trip('B10');
    const edge = net.edges[exit('B9').edge];
    drive(session, { edge, s: 25 });
    expect(session.guidance?.instruction).toContain('向右返回主线');
    drive(session, { edge, s: 200 });
    expect(session.guidance?.instruction).toContain('驶离后');
    const events = session.update(0.1, { edge, s: edge.length, d: 0, terminal: edge, speed: 8, gear: 1, impact: 0 });
    expect(events.find((ev) => ev.end)?.end).toMatchObject({ reason: 'exit', exit: { code: 'B9' } });
  });
});
