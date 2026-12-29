// The chart: land, shoals, buoys, ports, and where you are.
import { type Boat } from './sim.ts';
import { HEIGHT, MARKS, PORTS, REEF, REEFS, WORLD } from './world.ts';

// Crop the empty sea round the edges of the map.
const VIEW = { x0: -400, z0: -4700, w: 6400 };
const W = 560, H = 700, FINE = 2; // drawing units, and canvas pixels to each so the big chart stays sharp
const K = W / VIEW.w;
type Spot = { name: string; x: number; z: number };

export class Chart {
  private g: CanvasRenderingContext2D;
  private base = document.createElement('canvas');

  constructor(canvas: HTMLCanvasElement) {
    this.base.width = canvas.width = W * FINE;
    this.base.height = canvas.height = H * FINE;
    this.g = canvas.getContext('2d')!;
    this.g.scale(FINE, FINE);
    const g = this.base.getContext('2d')!, img = g.createImageData(canvas.width, canvas.height);
    for (let v = 0; v < canvas.height; v++)
      for (let u = 0; u < canvas.width; u++) {
        const i = Math.round((VIEW.x0 + u / FINE / K - WORLD.x0) / WORLD.cell), j = Math.round((VIEW.z0 + v / FINE / K - WORLD.z0) / WORLD.cell);
        const h = HEIGHT[j * WORLD.nx + i];
        img.data.set(h > 0 ? [214, 196, 148, 255] : h > -3 ? [120, 176, 190, 255] : h > -8 ? [172, 208, 214, 255] : [226, 235, 232, 255], (v * canvas.width + u) * 4);
      }
    g.putImageData(img, 0, 0);
    g.scale(FINE, FINE);
    const colour = { red: '#c4342a', green: '#1f8a50', danger: '#b98900', berth: '' };
    for (const m of MARKS) {
      if (m.kind === 'berth') continue;
      g.fillStyle = colour[m.kind];
      g.beginPath();
      g.arc(this.x(m.x), this.y(m.z), m.kind === 'danger' ? 3 : 2, 0, 7);
      g.fill();
    }
    // Crosses for rocks, as on a real chart
    g.strokeStyle = '#7a1f14';
    g.lineWidth = 2;
    for (const r of REEF) {
      const x = this.x(r.x), y = this.y(r.z);
      g.beginPath();
      g.moveTo(x - 4, y); g.lineTo(x + 4, y);
      g.moveTo(x, y - 4); g.lineTo(x, y + 4);
      g.stroke();
    }
    g.fillStyle = '#14242b';
    g.font = '600 17px "Segoe UI", sans-serif';
    g.textAlign = 'center';
    for (const p of PORTS) g.fillText(p.name, Math.min(W - 52, Math.max(56, this.x(p.x))), this.y(p.z) - 14);
    g.font = '14px "Segoe UI", sans-serif';
    for (const f of REEFS) g.fillText(f.name, this.x(f.x), this.y(f.z) - 38);
  }

  private x(x: number) { return (x - VIEW.x0) * K; }
  private y(z: number) { return (z - VIEW.z0) * K; }

  /** Ring a port and put a coloured label over its plain name. */
  private port(p: Spot, word: string, colour: string) {
    const { g } = this, x = this.x(p.x), y = this.y(p.z), text = `${word} ${p.name}`;
    g.strokeStyle = g.fillStyle = colour;
    g.lineWidth = 3;
    g.beginPath();
    g.arc(x, y, 9, 0, 7);
    g.stroke();
    g.font = '600 17px "Segoe UI", sans-serif';
    g.textAlign = 'center';
    const half = g.measureText(text).width / 2 + 7, mid = Math.min(W - half - 4, Math.max(half + 4, x));
    g.fillRect(mid - half, y - 33, half * 2, 25);
    g.fillStyle = '#fff';
    g.fillText(text, mid, y - 14);
  }

  draw(b: Boat, windFrom: number, from: Spot, to: Spot | undefined) {
    const { g } = this;
    g.drawImage(this.base, 0, 0, W, H);
    this.port(from, 'From', '#1d5f8a');
    if (to) this.port(to, 'To', '#b3431f');
    const mark = (x: number, y: number, a: number, colour: string, path: [number, number][]) => {
      g.save();
      g.translate(x, y);
      g.rotate(a);
      g.fillStyle = colour;
      g.beginPath();
      for (const p of path) g.lineTo(...p);
      g.fill();
      g.restore();
    };
    const edge = (v: number, hi: number) => Math.min(hi - 8, Math.max(8, v));
    mark(edge(this.x(b.pos.x), W), edge(this.y(b.pos.z), H), b.heading, '#b3261e', [[0, -11], [6, 8], [0, 4], [-6, 8]]);
    // Wind arrow, blowing the way the wind goes
    mark(W - 24, H - 26, windFrom + Math.PI, '#14242b', [[0, -16], [7, -3], [2, -3], [2, 15], [-2, 15], [-2, -3], [-7, -3]]);
  }
}
