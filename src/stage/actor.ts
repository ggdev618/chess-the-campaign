// Plays one person's part in a shot.
import type { Part, Step } from './shots.ts';
import type { Soldier } from './soldier.ts';
import { ARMS, blend, STANCES, walking, type Stance } from './stance.ts';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
/** Quickly up to speed, then steady, then quickly to a stop. */
const travel = (much: number) => {
  const p = clamp(much);
  const a = 0.16;
  const top = 1 / (1 - a);
  if (p < a) return (top * p * p) / (2 * a);
  if (p > 1 - a) return 1 - (top * (1 - p) ** 2) / (2 * a);
  return top * (p - a / 2);
};
/** The short way round. */
const turnTo = (from: number, to: number, share: number) => from + (Math.atan2(Math.sin(to - from), Math.cos(to - from))) * share;

export class Actor {
  readonly soldier: Soldier;
  readonly part: Part;
  private readonly floor: (x: number, z: number) => number;
  private readonly stances: (typeof STANCES)['spear'];
  private readonly own: number;

  constructor(soldier: Soldier, part: Part, floor: (x: number, z: number) => number, own: number) {
    this.soldier = soldier;
    this.part = part;
    this.floor = floor;
    this.own = own;
    this.stances = STANCES[ARMS[part.person.role]];
    soldier.wear(part.person.ribbon);
  }

  /** Whether they have been put somewhere else between two moments. */
  private jumped(since: number, time: number): boolean { return this.part.steps.some(({ jump, from }) => jump && from >= since && from < time); }
  private where(time: number) {
    const { part } = this;
    let [x, z] = part.at;
    let far = 0;
    for (const { from, over, to, steady, jump } of part.steps) {
      if (!to || time <= from) continue;
      if (jump) { [x, z] = to; continue; }
      const share = (steady ? clamp : travel)((time - from) / over);
      const long = Math.hypot(to[0] - x, to[1] - z);
      [x, z] = [x + (to[0] - x) * share, z + (to[1] - z) * share];
      far += long * share;
    }
    return { x, z, far };
  }

  play(time: number, beat: number): void {
    const { part, soldier } = this;
    soldier.visible = time >= (part.since ?? -1) && time < (part.until ?? Infinity);
    if (!soldier.visible) return;
    let stance: Stance = this.stances[part.stance];
    let face = part.face;
    let carry = part.carry ?? 'own';
    const share = (step: Step) => {
      const p = clamp((time - step.from) / step.over);
      return step.hard ? p * p : smooth(p);
    };
    for (const step of part.steps) {
      if (time <= step.from) continue;
      if (step.stance) stance = blend(stance, this.stances[step.stance], share(step));
      if (step.carry) carry = step.carry;
      if (step.face !== undefined) face = turnTo(face, step.face, share(step));
    }
    soldier.carry(carry);
    soldier.hold(part.holds && time >= part.holds.since ? part.holds.item : undefined);
    const now = this.where(time);
    // Somebody who has just been put somewhere else is judged by where they go next.
    const jumped = this.jumped(time - 1 / 12, time);
    const [before, then] = jumped ? [now, this.where(time + 1 / 12)] : [this.where(time - 1 / 12), now];
    const speed = Math.hypot(then.x - before.x, then.z - before.z) * 12;
    // Stepping back when they go the other way from where they look.
    const onward = (then.x - before.x) * Math.sin(face) + (then.z - before.z) * Math.cos(face) >= -1e-6 ? 1 : -1;
    const down = Math.max(Math.abs(stance.tip[0]), Math.abs(stance.tip[1])) > 0.2 || stance.dropped[0] > 0.5;
    const much = down ? 0 : clamp(speed / 0.7);
    soldier.position.set(now.x, this.floor(now.x, now.z), now.z);
    soldier.rotation.y = face;
    soldier.take(walking(stance, now.far * onward, much, clamp((speed - 1.7) / 1.4), clamp((speed - 3.2) / 2)), beat + this.own, speed * onward);
  }
}
