import { expect, test } from 'vitest';
import { blend, Body, paceOf, walking } from '../src/stage/motion.ts';
import { STANCES } from '../src/stage/stance.ts';

const { carry, stand, wind, strike } = STANCES.sword;

test('a foot on the ground stays where it is, at any pace', () => {
  for (const speed of [0.6, 1.2, 2.4, 3.6, 5.3]) {
    const { stride } = paceOf(speed);
    let [slid, gone] = [0, 0];
    let last: number[] | undefined;
    for (let far = 0; far < stride * 2; far += 0.01) {
      const { feet } = walking(carry, { phase: far / stride, much: 1, speed });
      const k = feet[1] < feet[4] ? 0 : 3;
      // Really on the ground, and not just the lower one of two in the air.
      if (last && feet[k + 1]! < 0.115 && last[k + 1]! < 0.115) { slid += Math.abs(feet[k + 2]! + 0.01 - last[k + 2]!); gone += 0.01; }
      last = feet;
    }
    expect(slid / gone, `${speed} m/s`).toBeLessThan(0.3);
  }
});

test('steps never jump, not even from one cycle to the next or from one gait to another', () => {
  let last: number[] | undefined;
  for (let i = 0; i <= 600; i++) {
    const { feet, hips } = walking(carry, { phase: i / 100, much: 1, speed: i / 110 });
    const now = [...feet, ...hips];
    if (last) for (const [k, n] of now.entries()) expect(Math.abs(n - last[k]!)).toBeLessThan(0.09);
    last = now;
  }
});

test('a body gets where it is going, a blow lands on time, and the same moment always looks the same', () => {
  const plan = (t: number) => (t < 1 ? stand : t < 2 ? blend(stand, wind, Math.min(1, (t - 1) / 0.35)) : blend(wind, strike, Math.min(1, (t - 2) / 0.2) ** 2));
  const body = new Body();
  let hit: number[] = [];
  for (let t = 0; t < 5; t += 1 / 60) {
    const { grip } = body.at(t, plan);
    if (Math.abs(t - 2.2) < 1 / 120) hit = grip;
  }
  // Most of the way there when it is said to land.
  const share = (hit[2]! - wind.grip[2]) / (strike.grip[2] - wind.grip[2]);
  expect(share).toBeGreaterThan(0.6);
  const end = body.at(5, plan);
  strike.grip.forEach((n, i) => expect(end.grip[i]).toBeCloseTo(n, 2));
  // Coming in later gives the same picture as having watched from the start.
  new Body().at(5, plan).chest.forEach((n, i) => expect(n).toBeCloseTo(end.chest[i]!, 2));
});
