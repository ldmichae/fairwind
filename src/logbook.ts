// The ship's log: how far she has run, and where that and the compass say she must be. No rendering.
export type Entry = { at: string; heading: number; run: number; x: number; z: number };

/** Dead reckoning from the berth. It knows nothing of tide or leeway, so it drifts from the truth, as it would on paper. */
export class Logbook {
  run = 0; // m through the water
  entries: Entry[] = [];
  private x: number;
  private z: number;

  constructor(from: { x: number; z: number }, at: string, heading: number) {
    this.x = from.x;
    this.z = from.z;
    this.record(at, heading);
  }

  /** `speed` is through the water, m/s, and negative going astern. */
  update(dt: number, heading: number, speed: number) {
    this.run += Math.abs(speed) * dt;
    this.x += Math.sin(heading) * speed * dt;
    this.z -= Math.cos(heading) * speed * dt;
  }

  record(at: string, heading: number) {
    this.entries.push({ at, heading, run: this.run, x: this.x, z: this.z });
  }
}
