/**
 * Visible nitro: flickering blue flames out of the tailpipes of a car, or
 * crackling blue arcs around the hub motor of an e-bike. Additive, unlit and
 * built from shared geometry, so rivals can carry them too.
 */
import * as THREE from 'three';

let shared: {
  outer: THREE.BufferGeometry;
  inner: THREE.BufferGeometry;
  outerMat: THREE.MeshBasicMaterial;
  innerMat: THREE.MeshBasicMaterial;
  glowMat: THREE.SpriteMaterial;
  arcMat: THREE.LineBasicMaterial;
} | null = null;

/** A cone along -X from its base at the origin, bright at the base and fading (black) towards the tip. */
function flameCone(radius: number, length: number, base: THREE.Color, tip: THREE.Color) {
  const g = new THREE.ConeGeometry(radius, length, 14, 4, true);
  g.rotateZ(Math.PI / 2);
  g.translate(-length / 2, 0, 0);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    // clamped: a base vertex a hair in front of the origin would give pow(negative) = NaN, and NaN blooms to black
    const t = Math.min(1, Math.max(0, -pos.getX(i) / length));
    c.copy(base).lerp(tip, Math.pow(t, 0.7)).multiplyScalar(1 - t * t);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function assets() {
  if (shared) return shared;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(140,200,255,0.8)');
  grad.addColorStop(1, 'rgba(40,80,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false } as const;
  shared = {
    outer: flameCone(0.085, 1, new THREE.Color(0.35, 0.55, 2.2), new THREE.Color(1.4, 0.35, 0.9)),
    inner: flameCone(0.045, 0.55, new THREE.Color(2.4, 2.6, 3), new THREE.Color(0.6, 0.9, 2.4)),
    outerMat: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, ...additive }),
    innerMat: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, ...additive }),
    glowMat: new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(1.4, 1.6, 2.4), ...additive }),
    arcMat: new THREE.LineBasicMaterial({ color: new THREE.Color(1.6, 2.2, 3.2), ...additive }),
  };
  return shared;
}

interface Jet {
  root: THREE.Group;
  outer: THREE.Mesh;
  inner: THREE.Mesh;
  glow: THREE.Sprite;
}

export class NitroFlames {
  readonly group = new THREE.Group();
  private jets: Jet[] = [];
  private arcs: THREE.LineSegments | null = null;
  private arcPos: Float32Array | null = null;
  private arcCenter = new THREE.Vector3();
  private t = Math.random() * 10;

  /**
   * @param anchors tailpipe tips (or the hub motor of an e-bike) in the vehicle body's local frame
   * @param style 'fire' for cars, 'electric' for the e-bike
   */
  constructor(
    anchors: THREE.Vector3[],
    readonly style: 'fire' | 'electric' = 'fire',
  ) {
    const A = assets();
    this.group.name = 'nitro';
    if (style === 'fire') {
      for (const a of anchors) {
        const root = new THREE.Group();
        root.position.copy(a);
        const outer = new THREE.Mesh(A.outer, A.outerMat);
        const inner = new THREE.Mesh(A.inner, A.innerMat);
        const glow = new THREE.Sprite(A.glowMat);
        glow.scale.setScalar(0.5);
        for (const o of [outer, inner, glow]) {
          o.frustumCulled = false;
          o.renderOrder = 5;
          root.add(o);
        }
        this.group.add(root);
        this.jets.push({ root, outer, inner, glow });
      }
    } else {
      const a = anchors[0] ?? new THREE.Vector3();
      this.arcCenter.copy(a);
      const glow = new THREE.Sprite(A.glowMat);
      glow.position.copy(a);
      glow.scale.setScalar(0.7);
      glow.renderOrder = 5;
      const root = new THREE.Group();
      root.add(glow);
      this.group.add(root);
      this.jets.push({ root, outer: new THREE.Mesh(), inner: new THREE.Mesh(), glow });
      // 4 arcs of 6 segments each
      this.arcPos = new Float32Array(4 * 6 * 2 * 3);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(this.arcPos, 3));
      this.arcs = new THREE.LineSegments(g, A.arcMat);
      this.arcs.frustumCulled = false;
      this.arcs.renderOrder = 5;
      this.group.add(this.arcs);
    }
    this.group.visible = false;
  }

  /** @param out nitro output 0..1 */
  update(dt: number, out: number) {
    this.t += dt;
    const on = out > 0.02;
    this.group.visible = on;
    if (!on) return;
    if (this.style === 'fire') {
      for (const j of this.jets) {
        const flick = 0.82 + Math.random() * 0.36;
        const len = (0.35 + 0.95 * out) * flick;
        j.outer.scale.set(len, 0.75 + 0.4 * out, 0.75 + 0.4 * out);
        j.inner.scale.set(len * (0.9 + Math.random() * 0.2), 1, 1);
        j.glow.scale.setScalar((0.35 + 0.3 * out) * flick);
        j.outer.rotation.x = this.t * 40;
      }
    } else {
      const j = this.jets[0];
      j.glow.scale.setScalar((0.45 + 0.4 * out) * (0.8 + Math.random() * 0.4));
      // jagged arcs around the hub, re-drawn every frame
      const p = this.arcPos!;
      const c = this.arcCenter;
      let k = 0;
      for (let a = 0; a < 4; a++) {
        const ang = Math.random() * Math.PI * 2;
        const r = 0.12 + Math.random() * 0.16 * out;
        let px = c.x + Math.cos(ang) * 0.06;
        let py = c.y + Math.sin(ang) * 0.06;
        let pz = c.z + (Math.random() - 0.5) * 0.2;
        for (let s = 1; s <= 6; s++) {
          const f = s / 6;
          const nx = c.x + Math.cos(ang + f * 1.2) * r * f * 2 - f * 0.25 * out + (Math.random() - 0.5) * 0.07;
          const ny = c.y + Math.sin(ang + f * 1.2) * r * f * 2 + (Math.random() - 0.5) * 0.07;
          const nz = pz + (Math.random() - 0.5) * 0.1;
          p.set([px, py, pz, nx, ny, nz], k);
          k += 6;
          px = nx;
          py = ny;
          pz = nz;
        }
      }
      (this.arcs!.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  dispose() {
    this.arcs?.geometry.dispose();
  }
}
