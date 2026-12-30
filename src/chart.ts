// The chart: land, shoals, buoys, ports, and where you are.
import type { Entry } from './logbook.ts';
import { type Boat, type Env } from './sim.ts';
import { BANKS, HEIGHT, lightOf, MARKS, PORTS, type Port, REEF, REEFS, SEED, SURVEYED, WORLD, seabed } from './world.ts';

const W = 560, H = 700, FINE = 2; // drawing units, and canvas pixels to each so the big chart stays sharp

const BOLD = '600 17px "Segoe UI", sans-serif';

function flashing(i: number) {
  const { flashes, colour } = lightOf(i);
  return `${flashes}${colour === 'white' ? '' : ` ${colour}`} flash${flashes > 1 ? 'es' : ''}`;
}

export class Chart {
  private g: CanvasRenderingContext2D;
  private base = document.createElement('canvas');
  private words = document.createElement('canvas'); // names of ports, rocks and banks
  names = true; // whether to show them, since they hide what is underneath
  private depths = document.createElement('canvas'); // the figures, too fine to read on the small chart

  private cover = document.createElement('canvas'); // blank paper over the waters you have no chart of
  private shown = '';
  private view = { x0: -400, z0: -4700, k: W / 6400 }; // the corner, and drawing units to the metre. The hand-drawn map always fits

  constructor(canvas: HTMLCanvasElement) {
    this.base.width = canvas.width = W * FINE;
    this.base.height = canvas.height = H * FINE;
    this.words.width = W * FINE;
    this.words.height = H * FINE;
    this.g = canvas.getContext('2d')!;
    this.g.scale(FINE, FINE);
  }

  private paint(known: number[]) {
    const { x0, z0, k } = this.view, { width, height } = this.base, g = this.base.getContext('2d')!, img = g.createImageData(width, height);
    const cells = (at: number, n: number) => Math.min(n - 1, Math.max(0, Math.round(at / WORLD.cell))); // open sea past the edges
    for (let v = 0; v < height; v++)
      for (let u = 0; u < width; u++) {
        const h = HEIGHT[cells(z0 + v / FINE / k - WORLD.z0, WORLD.nz) * WORLD.nx + cells(x0 + u / FINE / k - WORLD.x0, WORLD.nx)];
        img.data.set(h > 0 ? [214, 196, 148, 255] : h > -2 ? [98, 158, 176, 255] : h > -5 ? [138, 188, 200, 255] : h > -10 ? [184, 214, 219, 255] : [226, 235, 232, 255], (v * width + u) * 4);
      }
    g.putImageData(img, 0, 0);
    g.setTransform(FINE, 0, 0, FINE, 0, 0);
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
    this.name(known);
    this.sound();
  }

  private name(known: number[]) {
    const g = this.words.getContext('2d')!;
    g.setTransform(FINE, 0, 0, FINE, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#14242b';
    g.textAlign = 'center';
    for (const p of known.map((i) => PORTS[i])) {
      const at = this.inland(p);
      g.font = BOLD;
      g.fillText(p.name, at.x, at.y);
    }
    g.font = '14px "Segoe UI", sans-serif';
    for (const f of REEFS) g.fillText(f.name, this.x(f.x), this.y(f.z) - (f.buoys.length ? 38 : 10));
    g.font = 'italic 13px "Segoe UI", sans-serif';
    for (const b of BANKS) g.fillText(b.name, this.x(b.x), this.y(b.z) + 4);
  }

  /** Draw the ports you know and the water between them, on blank paper for as long as there are others. */
  private survey(known: number[]) {
    if (this.shown === known.join()) return;
    this.shown = known.join();
    if (SEED) {
      // Move out to take in every port you know, and what lies round them.
      const xs = known.map((i) => PORTS[i].x), zs = known.map((i) => PORTS[i].z), lo = (l: number[]) => Math.min(...l), hi = (l: number[]) => Math.max(...l);
      const k = Math.min(W / 6400, W / (hi(xs) - lo(xs) + 2 * SURVEYED), H / (hi(zs) - lo(zs) + 2 * SURVEYED));
      this.view = { k, x0: (lo(xs) + hi(xs) - W / k) / 2, z0: (lo(zs) + hi(zs) - H / k) / 2 };
    }
    this.paint(known);
    this.cover.width = W * FINE; // which also clears it
    this.cover.height = H * FINE;
    const g = this.cover.getContext('2d')!;
    g.scale(FINE, FINE);
    if (known.length < PORTS.length) {
      g.fillStyle = '#ece4cf';
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'destination-out';
      g.lineWidth = 2 * SURVEYED * this.view.k;
      g.lineCap = 'round';
      g.beginPath();
      for (const a of known) for (const b of known) if (a < b) {
        g.moveTo(this.x(PORTS[a].x), this.y(PORTS[a].z));
        g.lineTo(this.x(PORTS[b].x), this.y(PORTS[b].z));
      }
      g.stroke();
      g.globalCompositeOperation = 'source-over';
      g.lineCap = 'butt';
    }
    // A rose and a scale, for working out a course and how long it will take
    g.fillStyle = '#14242b';
    g.font = '14px "Segoe UI", sans-serif';
    g.textAlign = 'center';
    g.strokeStyle = '#14242b';
    g.lineWidth = 1;
    const cx = 66, cy = 590, mile = 1852 * this.view.k;
    g.beginPath();
    for (let a = 0; a < 360; a += 10) {
      const s = Math.sin((a * Math.PI) / 180), c = -Math.cos((a * Math.PI) / 180), from = a % 90 ? (a % 30 ? 33 : 28) : 0;
      g.moveTo(cx + s * from, cy + c * from);
      g.lineTo(cx + s * 38, cy + c * 38);
    }
    g.moveTo(16, 678); g.lineTo(16, 686); g.lineTo(16 + mile, 686); g.lineTo(16 + mile, 678);
    g.moveTo(16 + mile / 2, 681); g.lineTo(16 + mile / 2, 686);
    g.stroke();
    for (const [t, x, y] of [['000', 0, -43], ['090', 52, 5], ['180', 0, 53], ['270', -52, 5], ['1 mile', mile / 2 - 50, 82]] as const) g.fillText(t, cx + x, cy + y);
  }

  private x(x: number) { return (x - this.view.x0) * this.view.k; }
  private y(z: number) { return (z - this.view.z0) * this.view.k; }

  /** Depths in metres. Each figure is the shallowest water round about, set down where it was found, as on a real chart. */
  private sound() {
    this.depths.width = W * FINE;
    this.depths.height = H * FINE;
    const g = this.depths.getContext('2d')!, STEP = 34, { x0, z0, k } = this.view;
    g.scale(FINE, FINE);
    g.fillStyle = '#33505c';
    g.font = '10px "Segoe UI", sans-serif';
    g.textAlign = 'center';
    const land = (x: number, z: number) => [[70, 0], [-70, 0], [0, 70], [0, -70]].some(([i, j]) => seabed.ground(x + i, z + j) > 0);
    const found: { x: number; y: number; h: number }[] = [];
    for (let v = 0; v < H; v += STEP) for (let u = 0; u < W; u += STEP) {
      const best = { x: 0, y: 0, h: -99 };
      for (let j = 2; j < STEP; j += 1.5) for (let i = 2; i < STEP; i += 1.5) {
        const X = x0 + (u + i) / k, Z = z0 + (v + j) / k, h = seabed.ground(X, Z);
        if (h > best.h && h < -0.05 && !land(X, Z)) Object.assign(best, { x: u + i, y: v + j, h });
      }
      if (best.h > -99) found.push(best);
    }
    // Where two would overlap, the shallower one is the one to know about.
    const kept: typeof found = [];
    for (const f of found.sort((p, q) => q.h - p.h)) {
      if (kept.some((k) => Math.abs(k.x - f.x) < 22 && Math.abs(k.y - f.y) < 12)) continue;
      kept.push(f);
      g.fillText(f.h > -10 ? (-f.h).toFixed(1) : (-f.h).toFixed(0), Math.min(W - 10, Math.max(10, f.x)), Math.min(H - 4, f.y + 3));
    }
  }

  /** Arrows for the tidal stream, longer where it runs harder. */
  private tide(kn: number) {
    const { g } = this, { x0, z0, k } = this.view, s = { x: 0, z: 0 };
    g.strokeStyle = 'rgb(20 80 120 / .55)';
    g.lineWidth = 1.5;
    g.beginPath();
    for (let u = 22; u < W; u += 44) for (let v = 22; v < H; v += 44) {
      seabed.stream(x0 + u / k, z0 + v / k, s);
      const dx = s.x * kn * 12, dy = s.z * kn * 12, l = Math.hypot(dx, dy);
      if (l < 3) continue;
      const x = u + dx / 2, y = v + dy / 2, c = 4 / l;
      g.moveTo(u - dx / 2, v - dy / 2);
      g.lineTo(x, y);
      g.moveTo(x - (dx + dy * 0.7) * c, y - (dy - dx * 0.7) * c);
      g.lineTo(x, y);
      g.lineTo(x - (dx - dy * 0.7) * c, y - (dy + dx * 0.7) * c);
    }
    g.stroke();
  }

  /** Where to write a port's name: on the land side of its berth, clear of the way in. */
  private inland(p: Port) {
    this.g.font = BOLD;
    const half = this.g.measureText(`From ${p.name}`).width / 2 + 7, tall = 21, RING = 12;
    const d = Math.min((half + RING) / Math.abs(p.ux), (tall + RING) / Math.abs(p.uz));
    return { x: Math.min(W - half - 4, Math.max(half + 4, this.x(p.x) - p.ux * d)), y: Math.min(H - tall - 4, Math.max(tall + 4, this.y(p.z) - p.uz * d)) - 1 };
  }

  /** Ring a port and put a coloured label over its plain name. */
  private port(p: Port, word: string, colour: string) {
    const { g } = this, x = this.x(p.x), y = this.y(p.z), text = `${word} ${p.name}`;
    g.strokeStyle = g.fillStyle = colour;
    g.lineWidth = 3;
    g.beginPath();
    g.arc(x, y, 9, 0, 7);
    g.stroke();
    if (!this.names) return;
    const at = this.inland(p);
    g.font = BOLD;
    g.textAlign = 'center';
    const half = g.measureText(text).width / 2 + 7;
    g.fillRect(at.x - half, at.y - 19, half * 2, 25);
    g.fillStyle = '#fff';
    g.fillText(text, at.x, at.y);
  }

  /** Pencil lines from entry to entry in the log, which is where you ought to be and not where you are. */
  private plot(log: Entry[], times: boolean) {
    const { g } = this;
    g.strokeStyle = g.fillStyle = '#5b2a86';
    g.lineWidth = 2;
    g.beginPath();
    for (const e of log) g.lineTo(this.x(e.x), this.y(e.z));
    for (const e of log.slice(1)) {
      const x = this.x(e.x), y = this.y(e.z);
      g.moveTo(x + 4, y);
      g.arc(x, y, 4, 0, 7);
    }
    g.stroke();
    if (!times) return;
    g.font = '600 12px "Segoe UI", sans-serif';
    g.textAlign = 'left';
    for (const e of log.slice(1)) g.fillText(e.at, Math.min(W - 36, this.x(e.x) + 8), this.y(e.z) - 6);
  }

  /** Without `gps` the chart is only paper: no boat, and nothing that gives your place away. */
  draw(b: Boat, env: Env, from: Port, to: Port | undefined, big: boolean, gps: boolean, known: number[], log: Entry[]) {
    const { g } = this;
    this.survey(known);
    g.drawImage(this.base, 0, 0, W, H);
    if (this.names) g.drawImage(this.words, 0, 0, W, H);
    if (big) {
      g.drawImage(this.depths, 0, 0, W, H);
      if (env.tideKn) this.tide(env.tideKn);
    }
    g.drawImage(this.cover, 0, 0, W, H);
    if (big && this.names) {
      g.fillStyle = '#14242b';
      g.font = '14px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      for (const i of known) {
        const at = this.inland(PORTS[i]);
        g.font = '14px "Segoe UI", sans-serif';
        g.fillText(flashing(i), at.x, at.y + 20);
      }
    }
    this.port(from, 'From', '#1d5f8a');
    if (to) this.port(to, 'To', '#b3431f');
    this.plot(log, big && this.names);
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
    if (gps) mark(edge(this.x(b.pos.x), W), edge(this.y(b.pos.z), H), b.heading, '#b3261e', [[0, -11], [6, 8], [0, 4], [-6, 8]]);
    // Wind arrow, blowing the way the wind goes
    mark(W - 24, H - 26, env.windFrom + Math.PI, '#14242b', [[0, -16], [7, -3], [2, -3], [2, 15], [-2, 15], [-2, -3], [-7, -3]]);
  }
}
