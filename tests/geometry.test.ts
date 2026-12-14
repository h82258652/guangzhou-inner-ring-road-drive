import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { CACHE_DIR } from '../scripts/lib/config';
import { DebugCanvas } from '../scripts/lib/png';
import { loadNetwork } from './helpers';
import { DeckIndex, TRAFFIC_HEADROOM } from '../src/road/Clearance';
import { buildRoads } from '../src/road/RoadBuilder';
import type { CityFile } from '../src/shared/types';
import { buildCity } from '../src/world/City';
import { Signs } from '../src/world/Signs';
import { StaticGeometry } from '../src/world/StaticGeometry';

// Geometry is the same as in the browser; the Node runner needs no textures or WebGL.
vi.mock('../src/world/Materials', () => ({
  roadMaterials: () => {
    const m = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
    return { road: m, pavement: m, girder: m, concrete: m, metal: m, noiseWall: m, planter: m, hanging: m, marking: m, joint: m, lampHead: m, cushion: m };
  },
}));
vi.mock('../src/world/Facades', async (original) => ({
  ...await original<typeof import('../src/world/Facades')>(),
  buildingMaterial: () => new THREE.MeshStandardMaterial(),
}));

/** Clip a mesh face to the three vertical sides of the traffic prism over a
 * road triangle. A beam can cross the whole lane without a vertex inside it. */
function clearance(t: THREE.Triangle, sides: THREE.Plane[], surface: THREE.Plane) {
  let points = [t.a, t.b, t.c];
  for (const plane of sides) {
    const inside: THREE.Vector3[] = [];
    let prev = points[points.length - 1];
    let a = plane.distanceToPoint(prev);
    for (const v of points) {
      const b = plane.distanceToPoint(v);
      if ((a < 0) !== (b < 0)) inside.push(prev.clone().lerp(v, a / (a - b)));
      if (b >= 0) inside.push(v);
      prev = v;
      a = b;
    }
    if (!inside.length) return Infinity;
    points = inside;
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of points) {
    const h = surface.distanceToPoint(v) / surface.normal.y;
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return hi > 0.1 ? Math.max(0, lo) : Infinity;
}

function obstructedSigns(scene: StaticGeometry, signs: Signs) {
  const bad = new Set<string>();
  const local = new THREE.Triangle();
  signs.group.traverse((face) => {
    if (!(face instanceof THREE.Mesh) || face.name !== 'signFace') return;
    const inverse = face.matrixWorld.clone().invert();
    face.geometry.computeBoundingBox();
    const panel = face.geometry.boundingBox!.clone().expandByScalar(0.04);
    scene.query(panel.clone().applyMatrix4(face.matrixWorld), (t, other) => {
      if (other === face || (other.parent === face.parent && other.name !== 'signFace')) return;
      local.copy(t);
      for (const p of [local.a, local.b, local.c]) p.applyMatrix4(inverse);
      if (panel.intersectsTriangle(local)) {
        const { x, z } = face.parent!.position;
        bad.add(`sign at ${x.toFixed()},${z.toFixed()} hits ${other.name || other.geometry.type}`);
      }
    });
  });
  return [...bad];
}

it('keeps the driving envelope free of solid geometry across both loops and all ramps', () => {
  const net = loadNetwork();
  const decks = new DeckIndex(net);
  const scene = new StaticGeometry();
  scene.add(buildRoads(net, decks).group);
  const signs = new Signs(net, decks);
  scene.add(signs.group);
  const city = JSON.parse(readFileSync('public/data/city.json', 'utf8')) as CityFile;
  scene.add(buildCity(city, { trees: true, infill: true, decks }).group);
  expect.soft(obstructedSigns(scene, signs)).toEqual([]);
  const hits = new Map<string, { s: number; h: number }>();
  const report = process.env.npm_lifecycle_event === 'check:clearance';
  const map = report ? new DebugCanvas(2100, 1600, -5400, -4300, 5100, 3700) : null;
  const tight: [number, number, number][] = [];
  let segments = 0;
  for (const e of net.edges) {
    const at = (i: number, d: number) =>
      new THREE.Vector3(e.x[i] - d * e.tz[i], e.y[i] + (e.kind === 'ramp' ? 0.012 : 0), e.z[i] + d * e.tx[i]);
    for (let i = 0; i < e.n - 1; i++) {
      const s = i * e.ds;
      let headroom = Infinity;
      segments++;
      // Leave the kerb and the paint on the road itself out of the envelope.
      const a = at(i, e.bl[i] + 0.15);
      const b = at(i, e.br[i] - 0.15);
      const c = at(i + 1, e.br[i + 1] - 0.15);
      const d = at(i + 1, e.bl[i + 1] + 0.15);
      for (const pts of [[a, b, c], [a, c, d]]) {
        const surface = new THREE.Plane().setFromCoplanarPoints(pts[0], pts[1], pts[2]);
        const sides = pts.map((p, k) => {
          const q = pts[(k + 1) % 3];
          const n = new THREE.Vector3(q.z - p.z, 0, p.x - q.x).normalize();
          return new THREE.Plane().setFromNormalAndCoplanarPoint(n, p);
        });
        const box = new THREE.Box3().setFromPoints(pts);
        box.max.y += map ? 6 : TRAFFIC_HEADROOM;
        box.min.y += 0.1;
        scene.query(box, (t, mesh) => {
          const h = clearance(t, sides, surface);
          headroom = Math.min(headroom, h);
          if (h >= TRAFFIC_HEADROOM) return;
          const key = `${e.line ?? 'ramp'} ${net.nameAt(e, s)} edge ${e.id} / ${mesh.name || mesh.geometry.type}`;
          const prev = hits.get(key);
          if (!prev || h < prev.h) hits.set(key, { s, h });
        });
      }
      if (map) {
        map.line(e.x[i], e.z[i], e.x[i + 1], e.z[i + 1], [28, 133, 115], 2);
        if (headroom < 6) tight.push([e.x[i], e.z[i], headroom]);
      }
    }
  }
  if (map) {
    for (const [x, z, h] of tight.sort((a, b) => b[2] - a[2])) {
      if (h < TRAFFIC_HEADROOM) map.dot(x, z, [209, 39, 43], 7);
      else map.dot(x, z, [238, 167, 39], 2);
    }
    const dir = join(CACHE_DIR, 'debug');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'clearance.png'), map.png());
    console.log(`${net.edges.length} edges, ${segments} segments, ${tight.filter((p) => p[2] < TRAFFIC_HEADROOM).length} below ${TRAFFIC_HEADROOM} m. Map: ${join(dir, 'clearance.png')}`);
  }
  expect([...hits].map(([k, v]) => `${k} @${v.s.toFixed(1)} m: ${v.h.toFixed(2)} m`)).toEqual([]);
}, 60000);
