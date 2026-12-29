import { Boat, DT, Env, helm } from './sim.ts';

export function run(b: Boat, e: Env, seconds: number, steer?: number, each?: () => void) {
  for (let t = 0; t < seconds; t += DT) {
    if (steer !== undefined) b.rudder = helm(b, steer);
    e.update(DT, b.pos.x, b.pos.z);
    b.step(DT, e);
    each?.();
  }
}
