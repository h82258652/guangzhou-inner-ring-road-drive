/**
 * Rival archetypes: every AI driver is good at something — straights, corners,
 * weaving through traffic, getting in the player's way — with a car tune, a
 * driving style and a nitro habit to match.
 */
import type { TuneMods } from '../vehicle/Dynamics';
import type { VehicleKind } from '../vehicle/CarModel';
import type { DriverStyle } from './RaceDriver';

export type RivalType = 'speed' | 'corner' | 'blocker' | 'weaver' | 'allround';

/** When a rival lights its nitro. */
export type NitroHabit = 'straight' | 'exit' | 'overtake' | 'defend' | 'finish';

export interface Archetype {
  type: RivalType;
  /** short tag shown with the name */
  tag: string;
  desc: string;
  /** car tune on top of the race tune */
  tune: TuneMods;
  /** multipliers on the driver skill of the race level */
  skill: { grip: number; vmax: number; brake: number };
  style: Partial<DriverStyle>;
  nitro: NitroHabit;
}

export const ARCHETYPES: Record<RivalType, Archetype> = {
  speed: {
    type: 'speed',
    tag: '直线',
    desc: '马力大、极速高，弯道偏弱',
    tune: { power: 1.05, drag: 0.96, grip: 0.94, brake: 0.96, vmax: 1.04 },
    skill: { grip: 0.91, vmax: 1.04, brake: 0.95 },
    style: { sticky: 24 },
    nitro: 'straight',
  },
  corner: {
    type: 'corner',
    tag: '弯道',
    desc: '抓地力强、刹车晚，直线偏慢',
    tune: { power: 0.99, grip: 1.14, brake: 1.1 },
    skill: { grip: 1.12, vmax: 0.99, brake: 1.1 },
    style: { sticky: 16, rate: 1.15 },
    nitro: 'exit',
  },
  blocker: {
    type: 'blocker',
    tag: '卡位',
    desc: '你一靠近就变道挡在你前面',
    tune: {},
    skill: { grip: 0.98, vmax: 0.98, brake: 1 },
    style: { block: true, sticky: 20 },
    nitro: 'defend',
  },
  weaver: {
    type: 'weaver',
    tag: '穿插',
    desc: '在车流里见缝插针',
    tune: { power: 1.03, brake: 1.03 },
    skill: { grip: 1, vmax: 1, brake: 1.03 },
    style: { sticky: 6, changeCost: 3, rate: 1.6, interval: 0.12, margin: 0.75 },
    nitro: 'overtake',
  },
  allround: {
    type: 'allround',
    tag: '全能',
    desc: '样样均衡，留着氮气最后冲刺',
    tune: { power: 1.05, grip: 1.03, brake: 1.03 },
    skill: { grip: 1.03, vmax: 1.03, brake: 1.02 },
    style: {},
    nitro: 'finish',
  },
};

/** The field, in grid order: any five cover every archetype. */
export const RIVALS: { name: string; color: number; kind: VehicleKind; type: RivalType }[] = [
  { name: '珠江飞鱼', color: 0xd62828, kind: 'sedan', type: 'speed' },
  { name: '海珠漂移王', color: 0xf77f00, kind: 'hatch', type: 'corner' },
  { name: '荔湾老司机', color: 0x6c757d, kind: 'mpv', type: 'blocker' },
  { name: '越秀闪电', color: 0x0077b6, kind: 'hatch', type: 'weaver' },
  { name: '白云车神', color: 0xf2b705, kind: 'sedan', type: 'allround' },
  { name: '天河快线', color: 0x2a9d8f, kind: 'sedan', type: 'speed' },
  { name: '小蛮腰', color: 0x7b2cbf, kind: 'sedan', type: 'corner' },
];

/** What a rival knows when it thinks about lighting the nitro. */
export interface NitroSituation {
  /** race clock (s) */
  clock: number;
  v: number;
  /** speed the driver wants */
  target: number;
  /** free road ahead in the lanes the car is in (m) */
  free: number;
  /** road ahead without a real bend (m) */
  straight: number;
  /** just out of a bend */
  exit: boolean;
  /** another racer close ahead */
  attack: boolean;
  /** the player close behind and quicker */
  threat: boolean;
  /** metres to the finish */
  toGo: number;
  /** metres behind the leader of the race (0 when leading) */
  behind: number;
}

/** Whether a rival keeps / lights its nitro; `level` is its tank (0..1), `lit` whether it burns now. */
export function wantsNitro(habit: NitroHabit, level: number, lit: boolean, n: NitroSituation): boolean {
  // a launch boost off the line for the quick starters
  if (n.clock < 2.5 && n.clock > 0.3 && (habit === 'straight' || habit === 'overtake') && n.free > 40) return true;
  // never into a bend or up to a car it would have to brake for
  const room = n.free > 35 + n.v * 1.4 && n.straight > 90 && n.target > n.v + 0.5;
  if (!room) return false;
  // the finisher keeps a reserve for the last stretch
  if (lit) return habit !== 'finish' || n.toGo < 1600 || level > 0.4;
  if (n.target < n.v + 2 || n.straight < 140) return false;
  // a full tank is not wasted
  if (level > 0.97 && n.straight > 250) return true;
  switch (habit) {
    case 'straight':
      return level > 0.3 && n.straight > 320;
    case 'exit':
      return level > 0.22 && n.exit;
    case 'overtake':
      return level > 0.2 && n.attack;
    case 'defend':
      return level > 0.15 && (n.threat || (n.attack && n.straight > 250));
    case 'finish':
      return (n.toGo < 1600 && level > 0.12) || (level > 0.65 && n.straight > 250) || (n.behind > 150 && level > 0.5 && n.straight > 250);
  }
}
