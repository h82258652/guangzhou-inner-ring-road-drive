/**
 * Per-kind design data for the procedural cars: side-view profiles (hull top,
 * underside, roof line), plan rounding, glasshouse, window layout, lights and
 * styling. Profiles are monotone cubic curves through key points.
 */
import type { VehicleKind, VehicleParams } from '../CarModel';
import { curve, finish, tone } from './Kit';
import type { WheelStyle } from './Wheel';

/** trim finishes (vertex colour + roughness / metalness / emission) */
export const F = {
  glass: finish(0x0b1118, 0.04, 0),
  black: finish(0x0b0c0e, 0.32, 0.15),
  plastic: finish(0x151617, 0.8, 0),
  under: finish(0x08090a, 0.95, 0),
  chrome: finish(0xdfe2e6, 0.12, 1),
  gap: finish(0x040405, 0.9, 0),
  grille: finish(0x09090a, 0.4, 0.2),
  mesh: finish(0x060607, 0.8, 0),
  mirror: finish(0xdbe3ea, 0.03, 1),
  lens: finish(0xc9ced4, 0.12, 0.3),
  reflector: finish(0x6a0707, 0.3, 0.1),
  rail: finish(0x8d9196, 0.35, 0.8),
  silver: finish(0xa9adb2, 0.35, 0.7),
  signWhite: finish(0xf3f0e4, 0.4, 0, 0.55),
  signBlue: finish(0x1747b5, 0.4, 0, 0.4),
  led: finish(0xff7a14, 0.5, 0, 2.2),
  ledDim: finish(0x2a1000, 0.5, 0, 0.6),
  white: finish(0xe9e9e6, 0.45, 0),
  greyRoof: finish(0xb9bcbf, 0.5, 0.2),
  rubber: finish(0x101010, 0.9, 0),
};

/** intensities baked into the light lenses (multiplied by the runtime light colour) */
export const LF = {
  housing: tone(0.14),
  inner: tone(0.32),
  lamp: tone(0.8),
  drl: tone(1),
  tailBase: tone(0.38),
  tailLed: tone(1),
  tailDim: tone(0.22),
};

export interface LightSpec {
  /** lens height range at the inner end and at the outer (corner) end */
  yIn: [number, number];
  yOut: [number, number];
  /** lateral position of the inner end */
  zIn: number;
  /** angle (rad) around the corner reached by the outer end (pi/2 = fully on the side) */
  phiOut: number;
  /** DRL / LED line position: 'top' | 'bottom' | 'mid' */
  line: 'top' | 'bottom' | 'mid';
}

export interface WinSpec {
  /** rear end of the bottom edge */
  x0: number;
  /** front end (the window tapers earlier where the pillar line meets the belt) */
  x1: number;
  /** the rear edge leans forwards by this much at the top */
  slant?: number;
}

export interface CarDesign {
  kind: VehicleKind;
  bus: boolean;
  L2: number;
  W2: number;
  /** half width at the shoulder (W2 minus the flare) */
  Wc: number;
  H: number;
  wr: number;
  axles: number[];
  arch: number;
  archLift: number;
  tyreW: number;
  rim: number;
  wheel: WheelStyle;
  /** gap between the tyre's outer face and the body side */
  wheelInset: number;
  top: (x: number) => number;
  bot: (x: number) => number;
  roof: (x: number) => number;
  shoulderDrop: number;
  sillH: number;
  crown: number;
  inset: number;
  flare: number;
  rcF: number;
  rcR: number;
  bulgeF: number;
  bulgeR: number;
  cowl: number;
  roofF: number;
  roofR: number;
  rearBase: number;
  tumble: number;
  roofCrown: number;
  pillarH: number;
  windows: WinSpec[];
  /** gloss black pillar decals (x ranges) */
  pillars: [number, number][];
  belt: 'black' | 'chrome';
  skirt: 'paint' | 'black';
  lowerBumper: 'paint' | 'black';
  cladding: boolean;
  head: LightSpec;
  tail: LightSpec;
  /** full-width rear light bar height (null: none) */
  lightBar: number | null;
  grille: { y0: number; y1: number; zTop: number; zBot: number; slats: number; chrome: boolean } | null;
  intake: { y0: number; y1: number; z: number };
  plateF: number;
  plateR: number;
  exhausts: number[];
  mirror: { x: number; y: number; black: boolean };
  /** door shut lines (x) and handle positions (x) */
  doors: number[];
  handles: number[];
  handleChrome: boolean;
  rails: boolean;
  sign: boolean;
  spoiler: 'lip' | 'roof' | null;
  /** tailgate (rear face opening) instead of a boot lid */
  gate: boolean;
  /** roof finish: paint or a fixed colour */
  roofFinish: 'paint' | 'white' | 'black';
  /** driver eye height above the floor-ish reference (cockpit camera) */
  eye: number;
}

type Pts = [number, number][];

/** Builds the design of a car kind from its dimensions. */
export function designFor(P: VehicleParams): CarDesign {
  const L2 = P.length / 2;
  const W2 = P.width / 2;
  const H = P.height;
  const wb = P.wheelBase / 2;
  const base = {
    kind: P.kind,
    bus: false,
    L2,
    W2,
    H,
    wr: P.wheelRadius,
    axles: [wb, -wb],
    arch: P.wheelRadius + 0.038,
    archLift: 0.012,
    tyreW: 0.215,
    rim: P.wheelRadius * 0.68,
    wheelInset: 0.03,
    shoulderDrop: 0.17,
    sillH: 0.13,
    crown: 0.035,
    inset: 0.05,
    flare: 0.012,
    rcF: 0.52,
    rcR: 0.4,
    bulgeF: 0.04,
    bulgeR: 0.03,
    tumble: 0.3,
    roofCrown: 0.05,
    pillarH: 0.05,
    belt: 'black' as const,
    skirt: 'paint' as const,
    lowerBumper: 'paint' as const,
    cladding: false,
    lightBar: null as number | null,
    rails: false,
    sign: false,
    spoiler: null as CarDesign['spoiler'],
    gate: false,
    roofFinish: 'paint' as const,
    handleChrome: false,
    eye: 0.26,
  };
  const prof = (top: Pts, bot: Pts, roof: Pts) => ({ top: curve(top), bot: curve(bot), roof: curve(roof) });
  let d: CarDesign;
  switch (P.kind) {
    case 'taxi': {
      const cowl = 0.82;
      const t = curve([
        [-L2, 0.93],
        [-L2 + 0.07, 0.985],
        [-L2 + 0.26, 1.005],
        [-1.4, 1.0],
        [-0.6, 0.975],
        [cowl, 0.94],
        [1.5, 0.885],
        [L2 - 0.32, 0.84],
        [L2 - 0.11, 0.8],
        [L2, 0.735],
      ]);
      d = {
        ...base,
        ...prof(
          [
            [-L2, 0.93],
            [-L2 + 0.07, 0.985],
            [-L2 + 0.26, 1.005],
            [-1.4, 1.0],
            [-0.6, 0.975],
            [cowl, 0.94],
            [1.5, 0.885],
            [L2 - 0.32, 0.84],
            [L2 - 0.11, 0.8],
            [L2, 0.735],
          ],
          [
            [-L2, 0.38],
            [-L2 + 0.18, 0.29],
            [-L2 + 0.45, 0.225],
            [0, 0.19],
            [L2 - 0.42, 0.21],
            [L2 - 0.12, 0.255],
            [L2, 0.3],
          ],
          [
            [-1.38, t(-1.38) - 0.004],
            [-1.0, 1.27],
            [-0.62, 1.452],
            [-0.28, 1.48],
            [-0.02, 1.47],
            [0.4, 1.22],
            [cowl, t(cowl) - 0.004],
          ],
        ),
        Wc: W2 - 0.012,
        tyreW: 0.205,
        wheel: 'hubcap',
        cowl,
        roofF: -0.02,
        roofR: -0.62,
        rearBase: -1.38,
        tumble: 0.27,
        windows: [
          { x0: -0.07, x1: cowl },
          { x0: -0.96, x1: -0.17, slant: 0.27 },
        ],
        pillars: [[-0.19, -0.05]],
        belt: 'chrome',
        head: { yIn: [0.62, 0.67], yOut: [0.63, 0.72], zIn: 0.4, phiOut: 1.05, line: 'bottom' },
        tail: { yIn: [0.8, 0.88], yOut: [0.79, 0.9], zIn: 0.47, phiOut: 1.25, line: 'mid' },
        grille: { y0: 0.44, y1: 0.63, zTop: 0.36, zBot: 0.4, slats: 4, chrome: true },
        intake: { y0: 0.33, y1: 0.42, z: 0.58 },
        plateF: 0.38,
        plateR: 0.62,
        exhausts: [-0.5],
        mirror: { x: cowl - 0.12, y: 0.0, black: false },
        doors: [],
        handles: [0.12, -0.78],
        handleChrome: true,
        sign: true,
      };
      break;
    }
    case 'hatch': {
      const cowl = 0.62;
      const t = curve([
        [-L2, 0.97],
        [-L2 + 0.05, 0.995],
        [-1.6, 1.0],
        [-0.6, 0.975],
        [cowl, 0.94],
        [1.2, 0.89],
        [L2 - 0.3, 0.845],
        [L2 - 0.1, 0.805],
        [L2, 0.745],
      ]);
      d = {
        ...base,
        ...prof(
          [
            [-L2, 0.97],
            [-L2 + 0.05, 0.995],
            [-1.6, 1.0],
            [-0.6, 0.975],
            [cowl, 0.94],
            [1.2, 0.89],
            [L2 - 0.3, 0.845],
            [L2 - 0.1, 0.805],
            [L2, 0.745],
          ],
          [
            [-L2, 0.4],
            [-L2 + 0.15, 0.3],
            [-L2 + 0.4, 0.225],
            [0, 0.19],
            [L2 - 0.38, 0.21],
            [L2 - 0.12, 0.25],
            [L2, 0.3],
          ],
          [
            [-1.96, t(-1.96) - 0.004],
            [-1.76, 1.31],
            [-1.56, 1.475],
            [-0.7, 1.5],
            [-0.12, 1.488],
            [0.24, 1.25],
            [cowl, t(cowl) - 0.004],
          ],
        ),
        Wc: W2 - 0.014,
        flare: 0.014,
        tyreW: 0.205,
        wheel: 'spoke5',
        rcF: 0.5,
        rcR: 0.3,
        bulgeR: 0.015,
        cowl,
        roofF: -0.12,
        roofR: -1.56,
        rearBase: -1.96,
        tumble: 0.28,
        windows: [
          { x0: -0.12, x1: cowl },
          { x0: -1.12, x1: -0.24, slant: 0.2 },
        ],
        pillars: [[-0.26, -0.1]],
        head: { yIn: [0.63, 0.68], yOut: [0.66, 0.76], zIn: 0.42, phiOut: 1.0, line: 'top' },
        tail: { yIn: [0.86, 0.94], yOut: [0.84, 0.97], zIn: 0.55, phiOut: 1.3, line: 'mid' },
        grille: { y0: 0.45, y1: 0.62, zTop: 0.34, zBot: 0.38, slats: 3, chrome: false },
        intake: { y0: 0.33, y1: 0.43, z: 0.6 },
        plateF: 0.38,
        plateR: 0.66,
        exhausts: [-0.45],
        mirror: { x: cowl - 0.1, y: 0, black: true },
        doors: [],
        handles: [0.0, -0.95],
        spoiler: 'roof',
        gate: true,
      };
      break;
    }
    case 'suv': {
      const cowl = 0.86;
      const t = curve([
        [-L2, 1.0],
        [-L2 + 0.07, 1.065],
        [-L2 + 0.2, 1.09],
        [-1.4, 1.095],
        [-0.6, 1.085],
        [cowl, 1.055],
        [1.5, 1.01],
        [L2 - 0.3, 0.975],
        [L2 - 0.1, 0.935],
        [L2, 0.865],
      ]);
      d = {
        ...base,
        ...prof(
          [
            [-L2, 1.0],
            [-L2 + 0.07, 1.065],
            [-L2 + 0.2, 1.09],
            [-1.4, 1.095],
            [-0.6, 1.085],
            [cowl, 1.055],
            [1.5, 1.01],
            [L2 - 0.3, 0.975],
            [L2 - 0.1, 0.935],
            [L2, 0.865],
          ],
          [
            [-L2, 0.48],
            [-L2 + 0.2, 0.36],
            [-L2 + 0.5, 0.27],
            [0, 0.235],
            [L2 - 0.45, 0.29],
            [L2 - 0.12, 0.35],
            [L2, 0.41],
          ],
          [
            [-2.17, t(-2.17) - 0.004],
            [-2.05, 1.49],
            [-1.86, 1.665],
            [-0.9, 1.69],
            [0.0, 1.675],
            [0.45, 1.375],
            [cowl, t(cowl) - 0.004],
          ],
        ),
        H: 1.69,
        Wc: W2 - 0.03,
        flare: 0.03,
        tyreW: 0.235,
        rim: P.wheelRadius * 0.66,
        wheel: 'spoke6',
        shoulderDrop: 0.2,
        sillH: 0.17,
        inset: 0.045,
        rcF: 0.5,
        rcR: 0.38,
        bulgeR: 0.02,
        cowl,
        roofF: 0.0,
        roofR: -1.86,
        rearBase: -2.17,
        tumble: 0.22,
        roofCrown: 0.04,
        windows: [
          { x0: -0.08, x1: cowl },
          { x0: -1.0, x1: -0.22 },
          { x0: -1.86, x1: -1.13, slant: 0.22 },
        ],
        pillars: [
          [-0.24, -0.06],
          [-1.15, -0.98],
        ],
        skirt: 'black',
        lowerBumper: 'black',
        cladding: true,
        head: { yIn: [0.76, 0.81], yOut: [0.79, 0.86], zIn: 0.44, phiOut: 1.0, line: 'top' },
        tail: { yIn: [0.93, 0.99], yOut: [0.91, 1.01], zIn: 0.5, phiOut: 1.32, line: 'mid' },
        lightBar: 0.965,
        grille: { y0: 0.5, y1: 0.73, zTop: 0.42, zBot: 0.46, slats: 5, chrome: false },
        intake: { y0: 0.4, y1: 0.5, z: 0.62 },
        plateF: 0.45,
        plateR: 0.74,
        exhausts: [-0.56, 0.56],
        mirror: { x: cowl - 0.12, y: 0, black: true },
        doors: [],
        handles: [0.05, -0.85],
        rails: true,
        spoiler: 'roof',
        gate: true,
        eye: 0.27,
      };
      break;
    }
    case 'mpv': {
      const cowl = 1.12;
      const t = curve([
        [-L2, 1.0],
        [-L2 + 0.06, 1.05],
        [-L2 + 0.2, 1.07],
        [-1.5, 1.07],
        [-0.5, 1.06],
        [cowl, 1.035],
        [1.7, 0.965],
        [L2 - 0.3, 0.905],
        [L2 - 0.1, 0.86],
        [L2, 0.79],
      ]);
      d = {
        ...base,
        ...prof(
          [
            [-L2, 1.0],
            [-L2 + 0.06, 1.05],
            [-L2 + 0.2, 1.07],
            [-1.5, 1.07],
            [-0.5, 1.06],
            [cowl, 1.035],
            [1.7, 0.965],
            [L2 - 0.3, 0.905],
            [L2 - 0.1, 0.86],
            [L2, 0.79],
          ],
          [
            [-L2, 0.42],
            [-L2 + 0.18, 0.3],
            [-L2 + 0.45, 0.22],
            [0, 0.195],
            [L2 - 0.4, 0.225],
            [L2 - 0.12, 0.27],
            [L2, 0.32],
          ],
          [
            [-2.42, t(-2.42) - 0.004],
            [-2.36, 1.6],
            [-2.24, 1.795],
            [-1.0, 1.82],
            [0.3, 1.805],
            [0.74, 1.46],
            [cowl, t(cowl) - 0.004],
          ],
        ),
        Wc: W2 - 0.014,
        flare: 0.014,
        tyreW: 0.215,
        wheel: 'spoke5',
        rcF: 0.5,
        rcR: 0.36,
        bulgeR: 0.015,
        cowl,
        roofF: 0.3,
        roofR: -2.24,
        rearBase: -2.42,
        tumble: 0.17,
        roofCrown: 0.04,
        windows: [
          { x0: 0.14, x1: cowl },
          { x0: -1.1, x1: 0.0 },
          { x0: -2.22, x1: -1.26, slant: 0.06 },
        ],
        pillars: [
          [-0.02, 0.16],
          [-1.28, -1.08],
        ],
        belt: 'chrome',
        head: { yIn: [0.66, 0.72], yOut: [0.69, 0.79], zIn: 0.42, phiOut: 1.0, line: 'top' },
        tail: { yIn: [0.92, 1.0], yOut: [0.86, 1.03], zIn: 0.56, phiOut: 1.35, line: 'mid' },
        lightBar: 0.975,
        grille: { y0: 0.46, y1: 0.68, zTop: 0.42, zBot: 0.44, slats: 4, chrome: true },
        intake: { y0: 0.34, y1: 0.44, z: 0.62 },
        plateF: 0.4,
        plateR: 0.72,
        exhausts: [-0.55],
        mirror: { x: cowl - 0.14, y: 0, black: false },
        doors: [],
        handles: [0.32, -0.9],
        handleChrome: true,
        gate: true,
        spoiler: 'roof',
        eye: 0.3,
      };
      break;
    }
    case 'van': {
      const cowl = 1.42;
      const t = curve([
        [-L2, 1.1],
        [-L2 + 0.04, 1.15],
        [-1.6, 1.155],
        [cowl, 1.125],
        [1.95, 1.06],
        [L2 - 0.25, 1.0],
        [L2 - 0.08, 0.955],
        [L2, 0.89],
      ]);
      d = {
        ...base,
        ...prof(
          [
            [-L2, 1.1],
            [-L2 + 0.04, 1.15],
            [-1.6, 1.155],
            [cowl, 1.125],
            [1.95, 1.06],
            [L2 - 0.25, 1.0],
            [L2 - 0.08, 0.955],
            [L2, 0.89],
          ],
          [
            [-L2, 0.45],
            [-L2 + 0.1, 0.36],
            [-L2 + 0.35, 0.235],
            [0, 0.215],
            [L2 - 0.4, 0.25],
            [L2 - 0.1, 0.3],
            [L2, 0.36],
          ],
          [
            [-2.64, t(-2.64) - 0.004],
            [-2.625, 2.08],
            [-2.6, 2.175],
            [0.62, 2.2],
            [1.04, 1.78],
            [cowl, t(cowl) - 0.004],
          ],
        ),
        Wc: W2 - 0.01,
        flare: 0.01,
        tyreW: 0.215,
        rim: P.wheelRadius * 0.6,
        wheel: 'steel',
        shoulderDrop: 0.22,
        sillH: 0.14,
        inset: 0.03,
        rcF: 0.42,
        rcR: 0.12,
        bulgeF: 0.035,
        bulgeR: 0.01,
        cowl,
        roofF: 0.62,
        roofR: -2.6,
        rearBase: -2.64,
        tumble: 0.08,
        roofCrown: 0.04,
        windows: [
          { x0: 0.8, x1: cowl },
          { x0: -0.6, x1: 0.68 },
          { x0: -2.42, x1: -0.74 },
        ],
        pillars: [
          [0.66, 0.82],
          [-0.76, -0.58],
        ],
        lowerBumper: 'black',
        skirt: 'black',
        head: { yIn: [0.78, 0.86], yOut: [0.78, 0.9], zIn: 0.5, phiOut: 0.85, line: 'top' },
        tail: { yIn: [0.62, 1.05], yOut: [0.62, 1.05], zIn: 0.84, phiOut: 1.45, line: 'mid' },
        grille: { y0: 0.56, y1: 0.8, zTop: 0.46, zBot: 0.46, slats: 4, chrome: false },
        intake: { y0: 0.38, y1: 0.48, z: 0.6 },
        plateF: 0.44,
        plateR: 0.56,
        exhausts: [-0.6],
        mirror: { x: cowl - 0.08, y: 0, black: true },
        doors: [],
        handles: [1.0, 0.45],
        gate: true,
        eye: 0.56,
      };
      break;
    }
    case 'bus':
      d = busDesign(P, base);
      break;
    case 'sedan':
    default: {
      const cowl = 0.85;
      const t = curve([
        [-L2, 0.93],
        [-L2 + 0.07, 0.985],
        [-L2 + 0.25, 1.01],
        [-1.4, 1.005],
        [-0.6, 0.98],
        [cowl, 0.935],
        [1.5, 0.875],
        [L2 - 0.32, 0.825],
        [L2 - 0.11, 0.785],
        [L2, 0.72],
      ]);
      d = {
        ...base,
        ...prof(
          [
            [-L2, 0.93],
            [-L2 + 0.07, 0.985],
            [-L2 + 0.25, 1.01],
            [-1.4, 1.005],
            [-0.6, 0.98],
            [cowl, 0.935],
            [1.5, 0.875],
            [L2 - 0.32, 0.825],
            [L2 - 0.11, 0.785],
            [L2, 0.72],
          ],
          [
            [-L2, 0.38],
            [-L2 + 0.18, 0.29],
            [-L2 + 0.45, 0.23],
            [0, 0.195],
            [L2 - 0.42, 0.215],
            [L2 - 0.12, 0.26],
            [L2, 0.305],
          ],
          [
            [-1.42, t(-1.42) - 0.004],
            [-1.0, 1.255],
            [-0.6, 1.432],
            [-0.25, 1.46],
            [0.0, 1.448],
            [0.42, 1.205],
            [cowl, t(cowl) - 0.004],
          ],
        ),
        Wc: W2 - 0.012,
        wheel: 'vspoke',
        rcF: 0.55,
        rcR: 0.42,
        cowl,
        roofF: 0.0,
        roofR: -0.6,
        rearBase: -1.42,
        windows: [
          { x0: -0.05, x1: cowl },
          { x0: -0.98, x1: -0.15, slant: 0.3 },
        ],
        pillars: [[-0.17, -0.03]],
        head: { yIn: [0.6, 0.65], yOut: [0.63, 0.71], zIn: 0.42, phiOut: 1.05, line: 'top' },
        tail: { yIn: [0.8, 0.88], yOut: [0.79, 0.9], zIn: 0.46, phiOut: 1.3, line: 'mid' },
        lightBar: 0.85,
        grille: { y0: 0.42, y1: 0.61, zTop: 0.36, zBot: 0.41, slats: 4, chrome: false },
        intake: { y0: 0.32, y1: 0.41, z: 0.62 },
        plateF: 0.37,
        plateR: 0.63,
        exhausts: [-0.52, 0.52],
        mirror: { x: cowl - 0.12, y: 0, black: false },
        doors: [],
        handles: [0.13, -0.77],
        spoiler: 'lip',
      };
    }
  }
  // door shut lines: front edge behind the front arch, centre of the B pillar, rear edge ahead of the rear arch
  if (!d.bus && !d.doors.length) {
    const b = d.pillars[0];
    d.doors = [d.axles[0] - d.arch - 0.1, (b[0] + b[1]) / 2, d.axles[1] + d.arch + 0.08];
    if (P.kind === 'mpv' || P.kind === 'van') d.doors[2] = d.windows[1].x0 - 0.06;
  }
  if (!d.bus) d.mirror.y = d.top(d.mirror.x) - d.crown + 0.06;
  return d;
}

function busDesign(P: VehicleParams, base: Omit<CarDesign, 'top' | 'bot' | 'roof' | 'Wc' | 'wheel' | 'cowl' | 'roofF' | 'roofR' | 'rearBase' | 'windows' | 'pillars' | 'head' | 'tail' | 'grille' | 'intake' | 'plateF' | 'plateR' | 'exhausts' | 'mirror' | 'doors' | 'handles'>): CarDesign {
  const L2 = P.length / 2;
  const W2 = P.width / 2;
  const cowl = L2 - 0.03;
  const top = curve([
    [-L2, 1.18],
    [-L2 + 0.03, 1.22],
    [L2 - 0.5, 1.22],
    [L2 - 0.2, 1.1],
    [L2 - 0.05, 1.0],
    [L2, 0.96],
  ]);
  return {
    ...base,
    bus: true,
    top,
    bot: curve([
      [-L2, 0.42],
      [-L2 + 0.12, 0.33],
      [L2 - 0.12, 0.33],
      [L2, 0.4],
    ]),
    roof: curve([
      [-L2 + 0.04, top(-L2 + 0.04) - 0.004],
      [-L2 + 0.07, 2.86],
      [-L2 + 0.14, 2.99],
      [L2 - 0.3, 3.0],
      [L2 - 0.2, 2.95],
      [L2 - 0.12, 2.25],
      [cowl, top(cowl) - 0.004],
    ]),
    Wc: W2 - 0.005,
    axles: [3.3, -2.7],
    arch: P.wheelRadius + 0.06,
    archLift: 0.02,
    tyreW: 0.3,
    rim: 0.29,
    wheel: 'bus',
    wheelInset: 0.03,
    shoulderDrop: 0.42,
    sillH: 0.12,
    crown: 0.02,
    inset: 0.012,
    flare: 0.005,
    rcF: 0.22,
    rcR: 0.2,
    bulgeF: 0.02,
    bulgeR: 0.015,
    cowl,
    roofF: L2 - 0.3,
    roofR: -L2 + 0.14,
    rearBase: -L2 + 0.04,
    tumble: 0.03,
    roofCrown: 0.09,
    pillarH: 0.16,
    windows: [],
    pillars: [],
    lowerBumper: 'black',
    head: { yIn: [0.6, 0.74], yOut: [0.6, 0.78], zIn: 0.86, phiOut: 0.9, line: 'top' },
    tail: { yIn: [0.55, 1.15], yOut: [0.55, 1.15], zIn: 1.02, phiOut: 1.2, line: 'mid' },
    grille: null,
    intake: { y0: 0.36, y1: 0.46, z: 0.9 },
    plateF: 0.5,
    plateR: 0.62,
    exhausts: [],
    mirror: { x: L2 - 0.15, y: 2.3, black: true },
    doors: [],
    handles: [],
    eye: 0.55,
  };
}
