/** Minimap: rotating local map (or whole-ring overview) with both lines, exits and the player. */
import type { RoadNetwork } from '../road/Network';
import type { CityFile, LineId } from '../shared/types';
import type { TripGuide } from '../game/Navigation';

export class Minimap {
  readonly el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  big = false;
  private paths: Record<LineId, Path2D>;
  private ramps: Path2D;
  private water: Path2D;
  private center: [number, number] = [0, 0];

  constructor(
    readonly net: RoadNetwork,
    city: CityFile | null,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'minimap';
    this.canvas = document.createElement('canvas');
    this.canvas.width = 460;
    this.canvas.height = 460;
    this.el.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d')!;
    this.paths = { A: new Path2D(), B: new Path2D() };
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const e of net.lines.A.edges)
      for (let i = 0; i < e.n; i += 8) {
        minX = Math.min(minX, e.x[i]);
        maxX = Math.max(maxX, e.x[i]);
        minZ = Math.min(minZ, e.z[i]);
        maxZ = Math.max(maxZ, e.z[i]);
      }
    this.center = [-(minX + maxX) / 2, -(minZ + maxZ) / 2];
    for (const line of ['A', 'B'] as LineId[]) {
      const p = this.paths[line];
      let first = true;
      for (const e of net.lines[line].edges) {
        for (let i = 0; i < e.n; i += 4) {
          if (first) p.moveTo(e.x[i], e.z[i]);
          else p.lineTo(e.x[i], e.z[i]);
          first = false;
        }
      }
      p.closePath();
    }
    this.ramps = new Path2D();
    for (const e of net.edges) {
      if (e.kind !== 'ramp') continue;
      this.ramps.moveTo(e.x[0], e.z[0]);
      for (let i = 4; i < e.n; i += 4) this.ramps.lineTo(e.x[i], e.z[i]);
      this.ramps.lineTo(e.x[e.n - 1], e.z[e.n - 1]);
    }
    this.water = new Path2D();
    if (city) {
      for (const polys of city.water) {
        for (const flat of polys) {
          for (let k = 0; k < flat.length; k += 2) {
            const x = flat[k] / 10;
            const z = flat[k + 1] / 10;
            if (k === 0) this.water.moveTo(x, z);
            else this.water.lineTo(x, z);
          }
          this.water.closePath();
        }
      }
    }
  }

  toggle() {
    this.big = !this.big;
    this.el.classList.toggle('big', this.big);
  }

  private drawRoute(guide: TripGuide, px: number, pz: number, scale: number) {
    const g = this.g;
    g.beginPath();
    g.moveTo(px, pz);
    // On the rotating map show only the road ahead, not the return leg of a long detour.
    let remaining = this.big ? Infinity : 1400;
    let start = guide.startS;
    for (const edge of guide.route) {
      const end = edge.idx(start + remaining);
      for (let i = edge.idx(start) + 1; i < end; i += this.big ? 12 : 4) g.lineTo(edge.x[i], edge.z[i]);
      g.lineTo(edge.x[end], edge.z[end]);
      remaining -= edge.length - start;
      if (remaining <= 0) break;
      start = 0;
    }
    const width = this.big ? 7 : 12;
    g.strokeStyle = '#062f36';
    g.lineWidth = (width + 5) / scale;
    g.stroke();
    g.strokeStyle = '#52f5d2';
    g.lineWidth = width / scale;
    g.stroke();
  }

  draw(px: number, pz: number, heading: number, line: LineId | null, guide: TripGuide | null, others: { x: number; z: number; color: number }[] = []) {
    const g = this.g;
    const W = this.canvas.width;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, W);
    g.fillStyle = '#121a20';
    g.fillRect(0, 0, W, W);
    const scale = this.big ? W / 10500 : W / (guide ? 1300 : 1900);
    g.save();
    g.translate(W / 2, W / 2);
    if (!this.big) g.rotate(-heading - Math.PI / 2);
    g.scale(scale, scale);
    if (this.big) g.translate(this.center[0], this.center[1]);
    else g.translate(-px, -pz);
    g.fillStyle = '#1f4a63';
    g.fill(this.water, 'evenodd');
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = '#6f7a82';
    g.lineWidth = 4 / scale;
    g.stroke(this.ramps);
    for (const l of ['B', 'A'] as LineId[]) {
      g.strokeStyle = l === 'A' ? '#e8423f' : '#2f7de1';
      g.lineWidth = ((l === line ? 8 : 5) / scale) * (this.big ? 0.8 : 1);
      g.stroke(this.paths[l]);
    }
    if (guide) this.drawRoute(guide, px, pz, scale);
    // exits of the current line
    if (line) {
      g.fillStyle = '#fff';
      g.font = `${Math.round(18 / scale)}px sans-serif`;
      for (const x of this.net.exits) {
        if (x.line !== line || !x.code) continue;
        const e = this.net.edges[x.edge];
        const ex = e.x[0];
        const ez = e.z[0];
        g.beginPath();
        g.arc(ex, ez, 6 / scale, 0, Math.PI * 2);
        g.fill();
        if (this.big && x !== guide?.destination) {
          g.fillStyle = '#ffd34d';
          g.fillText(x.code, ex + 8 / scale, ez - 8 / scale);
          g.fillStyle = '#fff';
        }
      }
    }
    const marker = this.big ? guide?.destination : guide?.turn && guide.turn.distance < 650 ? guide.turn.exit : null;
    if (marker) {
      const target = this.net.edges[marker.edge];
      g.save();
      g.translate(target.x[0], target.z[0]);
      if (!this.big) g.rotate(heading + Math.PI / 2);
      g.strokeStyle = '#ffd34d';
      g.lineWidth = 4 / scale;
      g.beginPath();
      g.arc(0, 0, (this.big ? 10 : 16) / scale, 0, Math.PI * 2);
      g.stroke();
      g.font = `bold ${(this.big ? 19 : 36) / scale}px sans-serif`;
      g.strokeStyle = '#121a20';
      g.fillStyle = '#ffd34d';
      const left = this.big && target.x[0] < px;
      g.textAlign = left ? 'right' : 'left';
      const dx = (left ? -18 : 18) / scale;
      const dy = (this.big ? 6 : -12) / scale;
      g.strokeText(marker.code, dx, dy);
      g.fillText(marker.code, dx, dy);
      g.restore();
    }
    // race opponents
    g.strokeStyle = '#000';
    g.lineWidth = 2 / scale;
    for (const o of others) {
      g.fillStyle = `#${o.color.toString(16).padStart(6, '0')}`;
      g.beginPath();
      g.arc(o.x, o.z, (this.big ? 9 : 8) / scale, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    // player
    g.save();
    g.translate(px, pz);
    g.rotate(heading);
    const s = (this.big ? (guide ? 15 : 26) : 18) / scale;
    g.fillStyle = '#ffd34d';
    g.strokeStyle = '#000';
    g.lineWidth = 2 / scale;
    g.beginPath();
    g.moveTo(s, 0);
    g.lineTo(-s * 0.7, s * 0.6);
    g.lineTo(-s * 0.35, 0);
    g.lineTo(-s * 0.7, -s * 0.6);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
    g.restore();
    // north arrow
    if (!this.big) {
      g.save();
      g.translate(W / 2, W / 2);
      g.rotate(-heading - Math.PI / 2);
      g.fillStyle = '#ff6b6b';
      g.font = 'bold 26px sans-serif';
      g.textAlign = 'center';
      g.fillText('N', 0, -W / 2 + 34);
      g.restore();
    }
  }
}
