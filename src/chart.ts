// The chart: land, shoals, buoys, ports, and where you are.
import { type Boat } from './sim.ts';
import { HEIGHT, MARKS, PORTS, REEF, WORLD } from './world.ts';

// Crop the empty sea round the edges of the map.
const VIEW = { x0: 200, z0: -2500, w: 4100, h: 2900 };

export class Chart {
  private g: CanvasRenderingContext2D;
  private base = document.createElement('canvas');
  private k: number;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.k = canvas.width / VIEW.w;
    this.g = canvas.getContext('2d')!;
    this.base.width = canvas.width;
    this.base.height = canvas.height;
    const g = this.base.getContext('2d')!, img = g.createImageData(canvas.width, canvas.height);
    for (let v = 0; v < canvas.height; v++)
      for (let u = 0; u < canvas.width; u++) {
        const i = Math.round((VIEW.x0 + u / this.k - WORLD.x0) / WORLD.cell), j = Math.round((VIEW.z0 + v / this.k - WORLD.z0) / WORLD.cell);
        const h = HEIGHT[j * WORLD.nx + i];
        img.data.set(h > 0 ? [214, 196, 148, 255] : h > -3 ? [120, 176, 190, 255] : h > -8 ? [172, 208, 214, 255] : [226, 235, 232, 255], (v * canvas.width + u) * 4);
      }
    g.putImageData(img, 0, 0);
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
      g.moveTo(x - 5, y); g.lineTo(x + 5, y);
      g.moveTo(x, y - 5); g.lineTo(x, y + 5);
      g.stroke();
    }
    g.fillStyle = '#14242b';
    g.font = '600 17px "Segoe UI", sans-serif';
    g.textAlign = 'center';
    for (const p of PORTS) g.fillText(p.name, Math.min(canvas.width - 48, Math.max(52, this.x(p.x))), this.y(p.z) - 14);
    g.font = '14px "Segoe UI", sans-serif';
    g.fillText('The Combs', this.x((PORTS[0].x + PORTS[1].x) / 2), this.y((PORTS[0].z + PORTS[1].z) / 2) - 40);
  }

  private x(x: number) { return (x - VIEW.x0) * this.k; }
  private y(z: number) { return (z - VIEW.z0) * this.k; }

  draw(b: Boat, windFrom: number, dest: { x: number; z: number } | null) {
    const { g } = this;
    g.drawImage(this.base, 0, 0);
    if (dest) {
      g.strokeStyle = '#c8503c';
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(this.x(dest.x), this.y(dest.z), 8, 0, 7);
      g.stroke();
    }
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
    mark(edge(this.x(b.pos.x), this.canvas.width), edge(this.y(b.pos.z), this.canvas.height), b.heading, '#b3261e', [[0, -11], [6, 8], [0, 4], [-6, 8]]);
    // Wind arrow, blowing the way the wind goes
    mark(this.canvas.width - 24, this.canvas.height - 26, windFrom + Math.PI, '#14242b', [[0, -16], [7, -3], [2, -3], [2, 15], [-2, 15], [-2, -3], [-7, -3]]);
  }
}
