// The two palaces, one at each end of the valley: a cobbled court between two wings, a gatehouse, and through its arch a second
// court with the great hall behind it. Arden's is pale stone with blue slates. Carrow's is dark and square, under the mountains.
import { CylinderGeometry, Float32BufferAttribute, Group, Mesh, PlaneGeometry, SphereGeometry, TorusGeometry, type Node } from 'three/webgpu';
import { abs, float, fract, max, mix, mx_noise_float, normalWorld, positionLocal, positionWorld, sin, smoothstep, step, texture, transformNormalToView, uv, vec2, vec3 } from 'three/tsl';
import { MeshLambertNodeMaterial } from 'three/webgpu';
import { clothesOf } from './gear.ts';
import { beat } from './light.ts';
import { lancet, Masonry, panes, round } from './masonry.ts';
import { cloth, inked, steel } from './material.ts';
import { cloudsAt } from './noise.ts';
import { built, covered, type Three } from './pieces.ts';
import type { Place } from './places.ts';
import type { Scans, Surface } from './scans.ts';
import { Setting } from './setting.ts';
import { sky } from './sky.ts';

/** The gateway: how wide on each side of the middle, and where its arch begins. The grating fits it. */
const [HALF, SPRING] = [1.42, 2.5];
/** The face of the gatehouse, and of the lower walls beside it. */
const [FRONT, BESIDE] = [-3.4, -4.7];
/** How far out the wings stand. */
const WING = 10.6;
/** Where people come running in from the side: there is an arch there. */
const [SIDE_GATE, SIDE_HALF] = [1.7, 1.55];

const LOOKS = {
  arden: { mood: 'arden', seed: 1101, flag: [0.088, 0.012, 0.036], gold: [0.66, 0.42, 0.12], sides: 0, roof: 2.5, flip: 1 },
  carrow: { mood: 'carrow', seed: 1808, flag: [0.13, 0.02, 0.014], gold: [0.42, 0.2, 0.09], sides: 4, roof: 0, flip: -1 },
} as const;

export function palace(scans: Scans, whose: keyof typeof LOOKS): Place {
  const look = LOOKS[whose];
  const dark = whose === 'carrow';
  const { flip, sides, roof } = look;
  const { of } = scans;
  /** Three broad steps up to the gateway. */
  const rise = (x: number, z: number) => (Math.abs(x) > 3.3 ? 0 : z < -3.0 ? 0.3 : z < -2.72 ? 0.2 : z < -2.44 ? 0.1 : 0);
  const s = new Setting(scans, look.seed, () => 0, { moss: 0, tint: [1, 1, 1] });
  const m = new Masonry(s.random);
  /** Something small that stands on the ground, or on something else. */
  const thing = (name: 'wine_barrel_01' | 'wooden_crate_01' | 'wooden_bucket_01' | 'wicker_basket_01' | 'wooden_ladder' | 'large_castle_door', x: number, y: number, z: number, turn = s.random() * 6, size = 1, tip = 0) =>
    s.rock(of[name][0]!, [x, y, z], size, [tip, turn, 0], s.between(0.9, 1.1));

  // The gatehouse.
  const [half, high] = [4.0, 6.3];
  const lights: [number, number, number, number, number][] = [[0, 4.72, 0.42, 1.28, 1], [-2.62, 3.75, 0.3, 1.7, 0], [2.62, 3.75, 0.3, 1.7, 0]];
  m.wall('wall', half * 2, high, 0.9, [[round(HALF + 0.04, SPRING), half, 0], ...lights.map(([x, y, w, h]): [ReturnType<typeof lancet>, number, number] => [lancet(w, h, 0.02), half + x, y])], [-half, 0, FRONT]);
  for (const [x, y, w, h, posts] of lights) m.window(x, y, FRONT, w, h, 0, { posts });
  // Rings of moulding round the arch, one inside the other, on thin columns.
  for (const [i, by] of [0.06, 0.3, 0.55].entries()) {
    const z = FRONT + 0.02 + i * 0.1;
    m.put('trim', new TorusGeometry(HALF + by + 0.06, 0.085, 10, 48, Math.PI).translate(0, SPRING, z), i % 2 ? 0.86 : 1.06);
    if (i < 2) for (let n = 0; n < 19; n++) {
      const angle = (Math.PI * (n + 0.5)) / 19;
      const out = HALF + by + 0.19;
      m.block('trim', [0, 0, 0, 0.17, (Math.PI * out) / 19 - 0.012, 0.16], [0, 0, 0], s.between(0.86, 1.08));
      m.last('trim').rotateZ(angle).translate(Math.cos(angle) * out, SPRING + Math.sin(angle) * out, z - 0.03);
    }
    for (const side of [-1, 1]) {
      const x = side * (HALF + by + 0.06);
      m.put('trim', new CylinderGeometry(0.085, 0.085, SPRING - 0.62, 14).translate(x, 0.42 + (SPRING - 0.62) / 2, z), i % 2 ? 0.86 : 1.04);
      m.put('trim', new CylinderGeometry(0.17, 0.09, 0.2, 14).translate(x, SPRING - 0.1, z), 1.05);
      m.block('trim', [x, SPRING + 0.02, z, 0.36, 0.07, 0.36]);
      m.put('trim', new CylinderGeometry(0.1, 0.16, 0.12, 14).translate(x, 0.42, z), 1);
      m.block('trim', [x, 0.33, z, 0.36, 0.14, 0.36]);
    }
  }
  // Corner stones, long and short by turns.
  for (const side of [-1, 1]) for (let i = 0; i < 14; i++) m.block('trim', [side * (half - (i % 2 ? 0.2 : 0.29)), 0.24 + i * 0.44, FRONT - 0.1, i % 2 ? 0.44 : 0.62, 0.42, 0.26], [0, 0, 0], s.between(0.93, 1.07));
  for (const y of [4.25, high - 0.55]) m.block('trim', [0, y, FRONT + 0.02, half * 2 + 0.1, 0.13, 0.2], [0, 0, 0], 1.04);
  m.battlements([-half, FRONT], [half, FRONT], high, { out: 0.32 });
  m.block('wall', [0, high / 2 + 2.4, -8.8, half * 2, high - 4.8, 0.4], [0, 0, 0], 0.9, 0);
  m.block('trim', [0, high - 0.1, -6.3, half * 2, 0.2, 5], [0, 0, 0], 0.7, 0);
  // The way through, with an arched roof, and out into the light again.
  m.wall('wall', 3.9, 4.85, 4.7, [[round(HALF + 0.14, SPRING), 1.95, 0]], [-1.95, 0, FRONT - 0.88], 0, 0.95);
  for (const z of [-4.8, -6.3, -7.8]) m.put('trim', new TorusGeometry(HALF + 0.14, 0.09, 8, 36, Math.PI).translate(0, SPRING, z), 0.95);
  for (const side of [-1, 1]) {
    // Great doors, standing open.
    m.block('wood', [side * (HALF + 0.05), 1.85, -4.75, 0.09, 3.1, 1.25], [0, 0, 0], 0.85);
    for (const y of [0.8, 1.9, 3.0]) m.block('iron', [side * (HALF - 0.01), y, -4.75, 0.03, 0.09, 1.2], [0, 0, 0], 1, 0);
    m.wall('wall', half - 1.9, high, 0.4, [], [side > 0 ? 1.9 : -half, 0, -8.6], 0, 0.9);
  }
  // The steps.
  for (const [front, y, wide] of [[-2.44, 0.05, 3.3], [-2.72, 0.15, 3.05], [-3.0, 0.25, 2.8]] as const) for (let x = -wide; x < wide - 0.1; x += wide / 2) m.block('trim', [x + wide / 4, y - 0.06, front - 0.7, wide / 2 - 0.012, 0.22, 1.4], [0, 0, 0], s.between(0.86, 1), 0.03);

  // A tower on either side of it.
  for (const side of [-1, 1]) {
    m.tower(side * 5.15, FRONT - 0.55, 1.3, 9.2, { sides, roof, slits: [0.3, 0.68], bands: [0.46, 0.8], flag: !dark });
    if (dark) m.tower(side * 5.15, FRONT - 0.75, 0.75, 12.2, { sides, roof: 1.5, foot: false, slits: [0.93], bands: [] });
  }

  // Lower walls beside the towers, with tall windows between buttresses, and roofs behind them.
  for (const side of [-1, 1]) {
    const [from, to] = side > 0 ? [6.2, WING] : [-WING, -6.2];
    const wide = to - from;
    const tops = dark ? 5.6 : 4.9;
    const at = [0.27, 0.73].map((share) => from + wide * share);
    m.wall('wall', wide, tops, 0.7, at.map((x): [ReturnType<typeof lancet>, number, number] => [lancet(0.5, 2.7, 0.02), x - from, 1.35]), [from, 0, BESIDE]);
    for (const x of at) m.window(x, 1.35, BESIDE, 0.5, 2.7, 0, { posts: 1 });
    for (const share of [0.02, 0.5, 0.98]) {
      const x = from + wide * share;
      m.block('trim', [x, 0.5, BESIDE + 0.3, 0.52, 1.0, 0.72], [0, 0, 0], 1);
      m.block('trim', [x, 2.0, BESIDE + 0.2, 0.44, 2.2, 0.5], [0, 0, 0], 0.97);
      m.block('trim', [x, 3.55, BESIDE + 0.1, 0.38, 1.3, 0.32], [0, 0, 0], 1);
    }
    m.block('trim', [(from + to) / 2, 1.0, BESIDE + 0.03, wide, 0.12, 0.16], [0, 0, 0], 1.04);
    m.battlements([from, BESIDE], [to, BESIDE], tops, { out: 0.26 });
    m.gable('roof', [from - 1.2, to + 4], [BESIDE - 6.2, BESIDE - 0.9], tops + 0.5, dark ? 2.6 : 3.3, 'x', undefined, 0.1);
    m.chimney(side * 7.6, BESIDE - 2.6, tops, tops + (dark ? 4.1 : 4.9));
    m.chimney(side * 11.4, BESIDE - 4, tops, tops + 5.2);
    // Little windows in the slope of the roof.
    if (!dark) for (const x of at) {
      m.wall('trim', 0.86, 1.05, 0.9, [[lancet(0.26, 0.76), 0.43, 0.12]], [x - 0.43, tops + 1.1, BESIDE - 1.35]);
      m.window(x, tops + 1.22, BESIDE - 1.35, 0.26, 0.76, 0, { posts: 0, sill: false });
      m.gable('roof', [x - 0.5, x + 0.5], [BESIDE - 3, BESIDE - 1.25], tops + 2.1, 0.62, 'z', 'trim', 0.12);
    }
  }

  // The wings, down both sides of the court, each with an arch through it. Below they are stone, and above plaster and timber.
  for (const side of [-1, 1]) {
    const [near, end] = [13, BESIDE - 1];
    const long = near - end;
    const turn = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    const upper = dark ? 5.4 : 2.95;
    const wingTop = dark ? 5.4 : 5.6;
    /** Along the wall, from its left foot as you look at it. */
    const along = (z: number) => (side < 0 ? near - z : z - end);
    const doors = [round(SIDE_HALF, 2.3), round(0.55, 1.75)] as const;
    const small = [-2.6, 4.9, 6.9, 10.9];
    for (const [x, tone] of [[side * WING, 1], [side * (WING + 4.4), 0.9]] as const) {
      m.wall('wall', long, upper, 0.6, [
        [doors[0], along(SIDE_GATE), 0], ...(tone === 1 ? [[doors[1], along(8.9), 0] as [typeof doors[1], number, number], ...small.map((z): [ReturnType<typeof lancet>, number, number] => [lancet(0.3, 1.15, 0.02), along(z), 1.15])] : []),
        ...(dark && tone === 1 ? small.map((z): [ReturnType<typeof lancet>, number, number] => [lancet(0.34, 1.4, 0.02), along(z), 3.4]) : []),
      ], [x, 0, side < 0 ? near : end], turn, tone);
    }
    for (const z of small) { m.window(side * WING, 1.15, z, 0.3, 1.15, turn, { posts: 0 }); if (dark) m.window(side * WING, 3.4, z, 0.34, 1.4, turn, { posts: 1 }); }
    // The arch, and the walls and roof of the way through it.
    for (let n = 0; n < 15; n++) {
      const angle = (Math.PI * (n + 0.5)) / 15;
      const out = SIDE_HALF + 0.19;
      m.block('trim', [0, 0, 0, 0.34, (Math.PI * out) / 15 - 0.012, 0.22], [0, 0, 0], s.between(0.86, 1.08));
      m.last('trim').rotateZ(angle).rotateY(turn).translate(side * WING, 2.3 + Math.sin(angle) * out, SIDE_GATE + Math.cos(angle) * out * -side);
    }
    for (const by of [-1, 1]) {
      m.block('wall', [side * (WING + 2.2), 1.6, SIDE_GATE + by * (SIDE_HALF + 0.2), 4.2, 3.2, 0.4], [0, 0, 0], 0.9, 0);
      for (let i = 0; i < 5; i++) m.block('trim', [side * (WING + 0.12), 0.24 + i * 0.46, SIDE_GATE + by * (SIDE_HALF + (i % 2 ? 0.15 : 0.21)), 0.3, 0.44, i % 2 ? 0.3 : 0.42], [0, 0, 0], s.between(0.92, 1.06));
    }
    m.block('wood', [side * (WING + 2.2), 3.95, SIDE_GATE, 4.2, 0.16, SIDE_HALF * 2 + 0.6], [0, 0, 0], 0.6, 0);
    m.block('wood', [side * (WING + 0.3), 1.15, 8.9, 0.1, 2.3, 1.06], [0, 0, 0], 0.8);
    if (!dark) {
      // The upper floor leans out over the court on the ends of its beams.
      const face = side * (WING - 0.35);
      m.wall('plaster', long, wingTop - upper, 0.2, [-3.4, -0.6, 2.4, 5.2, 8, 10.8].map((z): [ReturnType<typeof lancet>, number, number] => [lancet(0.36, 1.12, 0.02), along(z), 0.95]), [face, upper, side < 0 ? near : end], turn, 1);
      for (const z of [-3.4, -0.6, 2.4, 5.2, 8, 10.8]) m.window(face, upper + 0.95, z, 0.36, 1.12, turn, { posts: 0 });
      const plane = face - side * 0.02;
      for (const y of [upper + 0.06, upper + 0.8, wingTop - 0.12]) m.block('wood', [plane, y, (near + end) / 2, 0.12, 0.17, long], [0, 0, 0], 0.75);
      for (let z = end + 0.1, i = 0; z <= near; z += 1.38, i++) {
        m.block('wood', [plane, (upper + wingTop) / 2, z, 0.13, wingTop - upper, 0.16], [0, 0, 0], s.between(0.65, 0.85));
        m.block('wood', [side * (WING - 0.1), upper - 0.06, z, 0.75, 0.16, 0.15], [0, 0, 0], 0.7);
        if (i % 2) m.beam('wood', [plane, upper + 0.1, z], [plane, wingTop - 0.15, z + (i % 4 === 1 ? 1.3 : -1.3)], 0.12, 0.11, 0.75);
      }
    } else m.battlements(side < 0 ? [side * WING, near] : [side * WING, end], side < 0 ? [side * WING, end] : [side * WING, near], wingTop, { out: 0.26 });
    const [left, right] = side < 0 ? [-WING - 4.4, -WING + 0.35] : [WING - 0.35, WING + 4.4];
    m.gable(dark ? 'roof' : 'tiles', dark ? [left - 0.2, right - side * 0 - (side < 0 ? 1.1 : 0)] : [left, right], [end, near], wingTop + (dark ? 0.4 : 0.02), dark ? 1.9 : 2.7, 'z', dark ? 'wall' : 'plaster', dark ? 0.05 : 0.45);
    m.chimney(side * (WING + 2), 6.4, wingTop, wingTop + 4);
    m.chimney(side * (WING + 2.6), -1.6, wingTop, wingTop + 4.1);
  }

  // The second court, and the great hall behind it.
  const HALL = -17.5;
  const hallTop = dark ? 10.5 : 9.4;
  const tall: number[] = [-7.6, -4.6, 4.6, 7.6];
  m.wall('wall', 22, hallTop, 1, [[round(1.0, 2.3), 11, 0.3], ...tall.map((x): [ReturnType<typeof lancet>, number, number] => [lancet(0.72, 5, 0.02), 11 + x, 2.4]), [lancet(1.3, 3.9, 0.02), 11, 4.5]], [-11, 0, HALL], 0, 1);
  for (const x of tall) m.window(x, 2.4, HALL, 0.72, 5, 0, { posts: 2 });
  m.window(0, 4.5, HALL, 1.3, 3.9, 0, { posts: 3 });
  for (const x of [-9.6, -6.1, -3.1, 3.1, 6.1, 9.6]) { m.block('trim', [x, 3.6, HALL + 0.4, 0.62, 7.2, 0.95]); m.block('trim', [x, 7.6, HALL + 0.25, 0.5, 1.6, 0.55]); if (!dark) { m.put('trim', new CylinderGeometry(0.01, 0.24, 1.7, 4).rotateY(Math.PI / 4).translate(x, 9.2, HALL + 0.25), 1); } }
  s.rock(of.large_castle_door[0]!, [0.05, 0.3, HALL - 0.3], [1.05, 1.05, 1], [0, 0, 0], 0.9);
  m.battlements([-11, HALL], [11, HALL], hallTop, { out: 0.3 });
  m.gable('roof', [-11, 11], [HALL - 9.5, HALL - 1], hallTop + 0.4, dark ? 5 : 7.4, 'x', 'wall', 0.1);
  for (const x of [-8.6, 2.2, 8.9]) m.chimney(x, HALL - 3.6, hallTop, hallTop + (dark ? 5.5 : 7.6));
  // Towers going up behind, no two alike.
  m.tower(-7.4 * flip, -24.5, 3.1, 19, { sides: 4, roof: dark ? 0 : 1.7, lights: [0.62, 0.82], slits: [], bands: [0.4, 0.7], flag: true });
  m.tower(-9.1 * flip, -22.4, 0.95, 22, { sides, roof: 2.6, slits: [0.8, 0.9], bands: [0.8] });
  m.tower(9.4 * flip, -22, 1.9, 16.5, { sides, roof: dark ? 1.3 : 2.4, slits: [0.72, 0.88], lights: [0.8], bands: [0.6, 0.78] });
  m.tower(3.4 * flip, -29, 1.6, 21, { sides: 8, roof: 3.6, lights: [0.86], bands: [0.7, 0.93], flag: true });
  for (const [x, z, w, h] of [[-15.2, -13, 2.1, 10.5], [15.6, -15, 2.2, 12], [-20, -24, 2, 11], [21, -27, 2.2, 12.5]] as const) m.tower(x, z, w, h, { sides, roof: dark ? 0 : 1.9, slits: [0.55, 0.8], bands: [0.5] });
  for (const side of [-1, 1]) { m.wall('wall', 9, 7, 1, [], [side > 0 ? 11 : -20, 0, -19], 0, 0.95); m.battlements([side > 0 ? 11 : -20, -19], [side > 0 ? 20 : -11, -19], 7); }

  // People live here: barrels, a well, a cart, firewood, and a shed that leans on the wall.
  const shed = -8.4 * flip;
  m.lean('tiles', [shed - 2, shed + 2], [BESIDE + 0.55, BESIDE + 2.35], 2.85, 2.15);
  for (const x of [-1.85, 0, 1.85]) { m.beam('wood', [shed + x, 0, BESIDE + 2.2], [shed + x, 2.2, BESIDE + 2.2], 0.14, 0.14, 0.8); m.beam('wood', [shed + x, 1.65, BESIDE + 2.2], [shed + x + (x > 0 ? -0.5 : 0.5), 2.15, BESIDE + 2.2], 0.09, 0.09, 0.75); }
  m.beam('wood', [shed - 2, 2.18, BESIDE + 2.2], [shed + 2, 2.18, BESIDE + 2.2], 0.14, 0.14, 0.75);
  for (let i = 0; i < 46; i++) {
    const [row, one] = [Math.floor(i / 12), i % 12];
    m.put('wood', new CylinderGeometry(0.07, 0.075, 0.9, 8).rotateX(Math.PI / 2 + s.between(-0.04, 0.04)).translate(shed - 1.65 + one * 0.145 + (row % 2) * 0.07, 0.08 + row * 0.13, BESIDE + 1.15), s.between(0.8, 1.5));
  }
  thing('wine_barrel_01', shed + 0.7, 0, BESIDE + 1.1); thing('wine_barrel_01', shed + 1.45, 0, BESIDE + 1.05); thing('wine_barrel_01', shed + 1.05, 0.87, BESIDE + 1.1);
  thing('wooden_bucket_01', shed + 0.3, 0, BESIDE + 1.9, 1, 1.15);
  const other = -shed;
  thing('wooden_crate_01', other - 0.9, 0, BESIDE + 0.95, 0.1, 1.35); thing('wooden_crate_01', other - 0.75, 0.46, BESIDE + 0.95, -0.15, 1.2); thing('wooden_crate_01', other + 0.4, 0, BESIDE + 1.0, 0.5, 1.3);
  thing('wicker_basket_01', other - 0.1, 0, BESIDE + 1.7, 1, 1.7); thing('wine_barrel_01', other + 1.35, 0, BESIDE + 0.9);
  thing('wooden_ladder', other + 2.05, 0, BESIDE + 0.75, 1.5, 1.9);
  thing('wine_barrel_01', -3.75, 0, -2.75); thing('wooden_bucket_01', 3.7, 0, -2.6, 2, 1.1);
  // The well, by the side of the court.
  const [wx, wz] = [7.9 * flip, -1.9];
  for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 12; i++) {
    const angle = ((i + ring * 0.5) / 12) * Math.PI * 2;
    m.block('trim', [0, 0, 0, 0.36, 0.27, 0.26], [0, 0, 0], s.between(0.75, 1));
    m.last('trim').rotateY(angle).translate(wx + Math.sin(angle) * 0.66, 0.14 + ring * 0.275, wz + Math.cos(angle) * 0.66);
  }
  m.put('iron', new CylinderGeometry(0.55, 0.55, 0.02, 20).translate(wx, 0.35, wz), 0.2);
  for (const by of [-0.72, 0.72]) m.beam('wood', [wx + by, 0, wz], [wx + by, 2.05, wz], 0.13, 0.13, 0.8);
  m.beam('wood', [wx - 0.85, 1.75, wz], [wx + 0.85, 1.75, wz], 0.12, 0.12, 0.7);
  m.gable('tiles', [wx - 0.95, wx + 0.95], [wz - 0.55, wz + 0.55], 2.0, 0.55, 'x', undefined, 0.12);
  thing('wooden_bucket_01', wx + 0.1, 0.85, wz + 0.62, 1, 0.9);
  // A cart with its shafts on the ground.
  const [cx, cz] = [-7.7 * flip, -0.9];
  m.block('wood', [cx, 0.78, cz, 2.0, 0.08, 1.1], [0, 0, 0], 0.95);
  for (const by of [-0.55, 0.55]) { m.block('wood', [cx, 1.0, cz + by, 2.0, 0.36, 0.05], [0, 0, 0], 0.9); m.beam('wood', [cx + 0.8 * flip, 0.72, cz + by * 0.8], [cx + 2.35 * flip, 0.1, cz + by * 0.8], 0.08, 0.08, 0.85); }
  for (const by of [-0.7, 0.7]) {
    m.put('wood', new TorusGeometry(0.5, 0.055, 8, 28).translate(cx - 0.15 * flip, 0.55, cz + by), 0.8);
    m.put('iron', new TorusGeometry(0.55, 0.02, 6, 28).translate(cx - 0.15 * flip, 0.55, cz + by), 0.6);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI; m.beam('wood', [cx - 0.15 * flip - Math.cos(a) * 0.5, 0.55 - Math.sin(a) * 0.5, cz + by], [cx - 0.15 * flip + Math.cos(a) * 0.5, 0.55 + Math.sin(a) * 0.5, cz + by], 0.05, 0.05, 0.85); }
    m.put('wood', new CylinderGeometry(0.1, 0.1, 0.16, 10).rotateX(Math.PI / 2).translate(cx - 0.15 * flip, 0.55, cz + by), 0.7);
  }
  thing('wicker_basket_01', cx - 0.5, 0.82, cz, 0.4, 1.9); thing('wicker_basket_01', cx + 0.3, 0.82, cz + 0.1, 1.4, 1.9); thing('wooden_crate_01', cx - 0.05, 0.82, cz - 0.3, 0.05, 0.9);

  // Trees in the second court, and over the roofs of the wings.
  const trees: [number, number, number, number][] = [[4, -2.5, -13.4, 0.75], [3, 3.4, -14.6, 0.82], [5, -7.5, -13, 0.8], [4, 7.6, -13.2, 0.9], [6, -17.5, -7, 1], [3, -18, 1, 1.5], [6, 18.5, -5, 1.05], [3, 18, 4, 1.4], [6, -24, -14, 1.2], [6, 25, -17, 1.2], [3, -21, 8, 1.5], [4, 21, 10, 1.8]];
  for (const [kind, x, z, size] of trees) s.tree(dark && x * x > 200 ? (kind + 1) % 3 : kind, x, z, size * (dark && x * x > 200 ? 1.1 : 1), Math.abs(x) < 9 ? 0.28 : 0);
  // Something green climbs the walls.
  const ivy: { at: Three; wide: number; flat: 'x' | 'z' }[] = [];
  const climb = (x: number, z: number, top: number, wide: number, flat: 'x' | 'z') => { for (let y = 0.1; y < top; y += 0.32) { const w = wide * (1 - 0.6 * (y / top)) * s.between(0.7, 1.15); const off = Math.sin(y * 1.3 + x) * 0.22; ivy.push({ at: flat === 'z' ? [x + off, y, z] : [x, y, z + off], wide: w, flat }); } };
  climb(-3.55 * flip, FRONT + 0.06, 3.6, 0.5, 'z'); climb(9.9 * flip, BESIDE + 0.05, 4.2, 0.8, 'z'); climb(-10.2 * flip, BESIDE + 0.05, 2.6, 0.5, 'z');
  climb(-(WING - 0.08), -2.0, 2.5, 0.7, 'x'); climb(WING - 0.08, 6, 2.6, 0.8, 'x'); climb(-6.5, HALL + 0.1, 6.5, 1.1, 'z'); climb(6.4, HALL + 0.1, 5.4, 1, 'z');
  s.leaves(ivy, 46, [0.13, 0.21, 0.05], 0.085);
  // Grass where nobody walks: along the foot of the walls.
  const tufts = of.grass_medium_01.filter((g) => /mid|small/.test(g.name));
  const foot = (x: number, z: number) => (Math.abs(x) > 6.3 && z < BESIDE + 0.45) || (Math.abs(x) > WING - 0.5 && Math.abs(z - SIDE_GATE) > 2) || (Math.abs(x) < 3.9 && Math.abs(x) > 3.35 && z < -3.0);
  s.plants(tufts, [2.6, 3, 1.3], 0.03, s.scatter(2600, [-WING, WING, BESIDE, 8], [0.45, 1.0], foot));
  s.plants(of.weed_plant_02, [1.9, 2.4, 1], 0.02, s.scatter(700, [-WING, WING, BESIDE, 6], [0.5, 0.9], foot));

  // The ground: fields outside, cobbles in the court, and a worn way of flat stones up the middle.
  s.ground(scans.grassy, [0.95, 1.0, 0.8], { scale: 0.22, own: true, melt: [32, 75] }).position.y = -0.03;
  s.add(new PlaneGeometry(WING * 2 + 0.6, 22, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, 5.4), yard(scans.cobbles, scans.flags, dark ? [0.72, 0.7, 0.68] : [1, 0.95, 0.86]), 6, false);
  s.add(new PlaneGeometry(22, 14.8, 1, 1).rotateX(-Math.PI / 2).translate(0, 0.3, -10.4), yard(scans.cobbles, scans.flags, dark ? [0.72, 0.7, 0.68] : [1, 0.95, 0.86]), 6, false);

  const all = s.done();
  const clothes = clothesOf(dark);
  const pale: Three = dark ? [0.44, 0.41, 0.39] : [1.12, 1.0, 0.82];
  m.done(all, {
    wall: dark ? built(scans.rubble, { scale: 0.32, tint: [0.46, 0.49, 0.54], stain: 0.5 }) : built(scans.ashlar, { scale: 0.36, tint: [0.98, 1.06, 1.3], stain: 0.45, damp: 0.8 }),
    trim: built(scans.stone, { scale: 0.5, tint: pale, stain: 0.3, damp: 0.6, bump: 0.6 }),
    roof: covered(scans.slates, { scale: 0.42, tint: dark ? [0.6, 0.6, 0.64] : [0.95, 1.05, 1.25] }), tiles: covered(scans.tiles, { scale: 0.45, tint: dark ? [0.34, 0.38, 0.42] : [0.44, 0.52, 0.56] }),
    wood: built(scans.planks, { scale: 0.6, tint: [0.85, 0.7, 0.55], damp: 0.4, stain: 0.3 }), plaster: built(scans.plaster, { scale: 0.3, tint: [1.5, 1.42, 1.3], stain: 0.5, damp: 0.3 }),
    glass: panes(), iron: built(scans.stone, { tint: [0.09, 0.09, 0.1], stain: 0.6 }), gold: dark ? clothes.trim : steel({ shine: 0.9, tint: [1, 0.72, 0.34], dents: 0.3 }),
  });

  // Long banners on either side of the gateway, and on the towers.
  const flag = cloth([...look.flag], { worn: 0.35 });
  const loose = uv().y.oneMinus();
  flag.positionNode = positionLocal.add(vec3(sin(beat.mul(0.9).add(positionLocal.x).add(loose.mul(3))).mul(0.03), 0, sin(beat.mul(1.3).add(positionLocal.x.mul(2)).add(loose.mul(5))).mul(0.045)).mul(loose));
  // A swallow's tail at the bottom, and a border and a crown worked in gold.
  const across = abs(uv().x.sub(0.5));
  flag.maskNode = uv().y.greaterThan(float(0.1).sub(across.mul(0.2)));
  const border = max(step(0.4, across).mul(step(across, 0.45)), step(0.955, uv().y));
  const at = vec2(uv().x.sub(0.5), uv().y.sub(0.66).mul(3.6));
  const crown = step(abs(at.x), 0.25).mul(step(-0.12, at.y)).mul(step(at.y, abs(fract(at.x.mul(4)).sub(0.5)).mul(0.44).add(0.02)));
  flag.colorNode = mix(vec3(...look.flag).mul(mx_noise_float(positionLocal.mul(5)).mul(0.25).add(1)), vec3(...look.gold), max(border, crown).mul(0.85));
  const hang = (x: number, top: number, z: number, wide: number, long: number) => {
    const cloths = new Mesh(new PlaneGeometry(wide, long, 10, 28).translate(x, top - long / 2, z), flag);
    const bar = new Mesh(new CylinderGeometry(0.025, 0.025, wide + 0.2, 8).rotateZ(Math.PI / 2).translate(x, top, z), clothes.trim);
    const ends = [-1, 1].map((side) => new Mesh(new SphereGeometry(0.045, 10, 8).translate(x + side * (wide / 2 + 0.1), top, z), clothes.trim));
    for (const one of [cloths, bar, ...ends]) { one.castShadow = one.receiveShadow = true; all.add(one); }
  };
  for (const side of [-1, 1]) {
    hang(side * 2.62, 3.4, FRONT + 0.2, 0.7, 2.3);
    hang(side * 5.15, 7.0, FRONT - 0.55 + (dark ? 0.99 : 1.36), 0.78, 3.2);
    hang(side * 6.1, 8.3, HALL + 1.0, 0.9, 4.2);
  }
  all.add(sky());
  return {
    all: all as Group, mood: look.mood, lantern: [3.75, -2.2], back: -1.9, floor: (x, z) => 0.0 + rise(x, z),
    wide: [{ from: [4.5, 1.5, 15.5], at: [0, 4.3, -3], fov: 46 }, { from: [-7, 3.4, 14.5], at: [0.5, 3.9, -4], fov: 46 }],
  };
}

/** The palace of Carrow as it looks from the other end of the valley, on its hill. `y` is how high the hill is. */
export function farPalace(scans: Scans, seed = 5): Group {
  const s = new Setting(scans, seed, () => 0);
  const m = new Masonry(s.random);
  for (const [x, z, w, h, roof] of [[-13, 2, 3, 17, 0], [13, 2, 3, 17, 0], [-26, -4, 3.4, 13, 0], [28, -5, 3.6, 14, 0], [-7, -14, 5, 30, 1.3], [10, -16, 3.2, 26, 2.2], [1, -22, 3, 36, 2.8], [-20, -20, 3.2, 21, 0], [21, -22, 3, 23, 1.8]] as const) m.tower(x, z, w, h, { sides: 4, roof, slits: [], lights: [0.7], bands: [0.5] });
  for (const [a, b, z, h] of [[-26, -13, 0, 9], [-12, 12, 2, 12], [13, 28, 0, 9]] as const) { m.wall('wall', b - a, h, 2, [], [a, 0, z], 0, 0.95); m.battlements([a, z], [b, z], h, { deep: 1, tooth: 1.4, gap: 1, brackets: false }); }
  for (const x of [-7, 0, 7]) m.window(x, 4, 2, 0.9, 4.4, 0, { posts: 1 });
  m.gable('roof', [-15, 16], [-14, -2], 11, 9, 'x', 'wall', 0.2);
  // The hill that it stands on, with trees at its foot.
  const hill = new SphereGeometry(1, 48, 20).scale(62, 16, 42).translate(0, -15.2, -6);
  for (let i = 0; i < 70; i++) { const a = s.between(-1.7, 1.7); const r = s.between(0.85, 1.08); const [x, z] = [Math.sin(a) * 60 * r, Math.cos(a) * 42 * r - 6]; s.tree(Math.floor(s.random() * 7), x, z, s.between(0.8, 1.4), -13.5 * Math.min(1, r * r) - 0.6); }
  const all = s.done();
  const green = new Mesh(hill, built(scans.grassy, { scale: 0.06, damp: 0 }));
  hill.setAttribute('tone', new Float32BufferAttribute(new Float32Array(hill.getAttribute('position').count).fill(0.8), 1));
  all.add(green);
  // Darker than it is, or in the haze it would be as bright as the sky, and gone.
  const wall = built(scans.rubble, { scale: 0.2, tint: [0.2, 0.195, 0.19], stain: 0.6, damp: 0 });
  const slate = covered(scans.slates, { scale: 0.3, tint: [0.34, 0.33, 0.36] });
  m.done(all, { wall, trim: wall, roof: slate, tiles: slate, wood: wall, plaster: wall, glass: panes(), iron: wall, gold: wall });
  return all;
}

/** Cobbles, with a way of flat stones up the middle, and earth and moss where nobody walks. */
function yard(cobbles: Surface, flags: Surface, tint: Three): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial();
  const at = positionWorld.xz as Node<'vec2'>;
  const [one, two] = [at.mul(0.36), at.mul(0.3)];
  const rough = cloudsAt(positionWorld as Node<'vec3'>, 0.31).r.sub(0.5).mul(0.9);
  const middle = smoothstep(0.06, -0.06, positionWorld.x.abs().sub(1.55).add(rough.mul(0.5)));
  const earth = smoothstep(0.5, 0.66, cloudsAt(positionWorld as Node<'vec3'>, 0.13).g.add(smoothstep(6, 10.5, positionWorld.x.abs()).mul(0.12)));
  const patches = cloudsAt(positionWorld as Node<'vec3'>, 0.05).r.mul(0.7).add(0.65);
  const stones = mix(texture(cobbles.color, one).rgb, texture(flags.color, two).rgb.mul(vec3(0.95, 1.05, 1.1)), middle);
  const dirt = mix(vec3(0.17, 0.13, 0.085), vec3(0.1, 0.12, 0.04), cloudsAt(positionWorld as Node<'vec3'>, 0.09).r).mul(texture(cobbles.color, one.yx.mul(2.1)).r.add(0.5));
  material.colorNode = mix(stones.mul(vec3(...tint)), dirt, earth.mul(middle.oneMinus()).mul(0.75)).mul(patches) as Node<'vec3'>;
  const lean = mix(texture(cobbles.bumps, one).xy, texture(flags.bumps, two).xy, middle).mul(2).sub(1);
  material.normalNode = transformNormalToView(normalWorld.add(vec3(lean.x, 0, lean.y.negate()).mul(1.1)).normalize());
  return inked(material, 1);
}
