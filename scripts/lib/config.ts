/** Shared configuration for the data pipeline. Bounding boxes are south,west,north,east. */
export const CACHE_DIR = 'scripts/.cache';
export const OUT_DIR = 'public/data';

/** Expressways (inner ring + ramps + connectors). */
export const BBOX_EXPRESS = [23.07, 113.21, 23.18, 113.33] as const;
/** Detailed city (buildings, streets, water, parks) around the ring. */
export const BBOX_CITY = [23.08, 113.205, 23.17, 113.325] as const;
/** Distant skyline (tall buildings only). */
export const BBOX_SKYLINE = [23.04, 113.17, 23.22, 113.42] as const;

/** Local tangent-plane origin (roughly the centre of the ring). */
export const ORIGIN = { lat: 23.125, lon: 113.27 } as const;

/** Reference point where arc length s = 0 on both lines (Guangzhou Railway Station, 环市西路). */
export const STATION_REF = { lat: 23.1478, lon: 113.2575 } as const;

/**
 * Expressways branching off the ring that are modelled in full (instead of being cut off after a
 * short run-out), so that they lead back onto the ring. 东濠涌高架 is a double-deck viaduct
 * (upper deck northbound, lower deck southbound) between 江湾大桥 and 麓湖.
 */
export const CONNECTORS = ['东濠涌高架'] as const;

/**
 * Short at-grade links (OSM node ids) where a connector ends on a surface street next to a ramp of
 * the ring: routed along the streets of roads.json (or through the given street nodes, where
 * one-way carriageways would force a detour) and added as drivable ramps.
 */
export const SURFACE_LINKS: { from: number; to: number; via?: number[]; name: string; note: string }[] = [
  // 麓湖路 northbound, then left under the ring along 恒安路 to the foot of the 麓景东路 on-ramp
  { from: 4383834287, to: 4261872990, via: [4383834289, 4383834291, 4383834293, 4582435699], name: '麓湖路', note: '东濠涌高架北行终点 → 麓景东路入口（A线）' },
  { from: 4383834301, to: 4383834300, name: '麓湖路', note: 'B4 出口（麓湖路）→ 东濠涌高架南行起点' },
];
