// The places where scenes happen, one for each part of the field that the story can name.
// In each, people stand near the middle, the camera looks from +z, and everything worth seeing is behind them.
import { CylinderGeometry, Group, InstancedMesh, Mesh, Object3D, PlaneGeometry, SphereGeometry, TorusGeometry } from 'three/webgpu';
import { mx_noise_float, positionLocal, sin, uv, vec2, vec3 } from 'three/tsl';
import { coals, fire, smoke } from './fire.ts';
import { clothesOf } from './gear.ts';
import { grass, ground, groundHeight, wheat } from './land.ts';
import { beat, type MoodName } from './light.ts';
import { cloth } from './material.ts';
import { lancet, Masonry, round } from './masonry.ts';
import { farPalace, palace } from './palace.ts';
import { built, covered } from './pieces.ts';
import { onPaving, ruin } from './ruin.ts';
import type { Scans } from './scans.ts';
import { Setting, type Height } from './setting.ts';
import { loft } from './shape.ts';
import type { View } from './shots.ts';
import { sky } from './sky.ts';
import { Tents } from './tents.ts';
import { water } from './water.ts';

export interface Place {
  all: Group;
  mood: MoodName;
  /** Where the lantern stands, or the fire burns. */
  lantern: [x: number, z: number];
  fire?: boolean;
  floor: Height;
  /** Seen from far off: to begin a scene with. For somebody who comes from the left. */
  wide: View[];
  /** How near to the camera there is a clear way from left to right, for whoever runs. */
  lane?: number;
  /** How far back others can stand, or not at all. */
  back?: number;
}
/** The places as they are built. Each square of the board has one of these: see `setOf`. */
export type SetName = 'gate' | 'wheat' | 'village' | 'woods' | 'river' | 'camp' | 'tower' | 'yourPalace' | 'theirPalace' | 'dungeon';
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Your own lines: the ruined gate. */
function gate(scans: Scans): Place {
  const all = new Group();
  const clear = (x: number, z: number, chance: number) => !onPaving(x, z, 0.02) && !(Math.abs(x) < 2.8 && z < 0 && z > -4.4) && chance > 0.1;
  const s = new Setting(scans, 12, groundHeight);
  for (const [kind, x, z, size] of [[3, -11, -8, 1.1], [5, -8.5, -10, 1.2], [6, -15, -14, 1], [4, 11.5, -9, 1.2], [3, 15, -12, 1.2], [0, 19, -20, 1], [1, 16.5, -19, 1.1], [0, -21, -22, 1], [6, 22, -16, 0.9], [2, -18, -19, 1]] as const) s.tree(kind, x, z, size);
  all.add(sky(), ground(), grass({ count: 60_000, reach: 26, size: 0.62, where: clear }), ruin(scans), s.done());
  return {
    all, mood: 'gate', lantern: [1.5, -1.55], back: -2.2,
    wide: [{ from: [4, 2.6, 16], at: [0, 2.7, -3], fov: 40 }, { from: [-6, 1.2, 12], at: [0.4, 2.6, -3], fov: 42 }],
    floor: (x, z) => groundHeight(x, z) + 0.07 + (Math.abs(x) < 2.4 ? (z < -3.1 ? 0.29 : z < -2.55 ? 0.12 : 0) : 0),
  };
}

/** The edge of the woods: great trunks going up into the dark, and mist between them. */
function woods(scans: Scans): Place {
  const height: Height = (x, z) => 0.06 * Math.sin(x * 1.1 + 1) * Math.cos(z * 0.9) + 0.03 * Math.sin(x * 2.3 + z * 1.9)
    + 0.75 * smooth(2.4, 6, Math.abs(x)) + 0.5 * smooth(-2.6, -7, z) + 0.25 * Math.sin(x * 0.5 + z * 0.3) * smooth(3, 9, Math.hypot(x, z));
  const s = new Setting(scans, 402, height);
  const { of } = scans;
  s.ground(scans.leaves, [1.25, 1.02, 0.76], { scale: 0.42, moss: 0.4, melt: [24, 46] });
  // Three great trees behind, then smaller ones going away into the mist.
  s.trunk(-2.7, -3.3, 0.62, 17, [0.02, -0.02]);
  s.trunk(2.95, -4.0, 0.7, 17, [-0.03, 0]);
  s.trunk(0.55, -7.2, 0.5, 17);
  for (const [x, z, thick] of [[-5.2, -1.6, 0.5], [5.4, -1.9, 0.46], [-1.5, -9.8, 0.42], [-4.9, -7.4, 0.46], [4.9, -8, 0.48], [2.3, -11.6, 0.4], [-7.8, -4.8, 0.5], [7.9, -5.4, 0.52]] as const) s.trunk(x, z, thick, 16);
  for (let i = 0; i < 12; i++) s.trunk(s.between(-14, 14), s.between(-17, -11), s.between(0.18, 0.36), 17);
  // Whole trees behind them, and between them.
  for (let i = 0; i < 44; i++) {
    const [x, z] = [s.between(-24, 24), s.between(-30, -9)];
    const kind = [0, 1, 2, 6, 6, 3, 5][Math.floor(s.random() * 7)]!;
    s.tree(kind, x, z, s.between(0.8, 1.25));
  }
  for (const [kind, x, z, size] of [[5, -9.5, -6.5, 0.8], [5, 9.8, -7.4, 0.9], [3, -12, -9, 0.8], [5, 1.8, -10.4, 0.7], [3, 13, -10, 0.9]] as const) s.tree(kind, x, z, size);
  // Bare limbs crossing above.
  s.limb([-2.6, 3.3, -3.3], [-0.3, 4.1, -2.6], 0.13, 0.35);
  s.limb([2.85, 3.0, -4.0], [0.6, 3.5, -3.5], 0.14, 0.4);
  s.limb([3.0, 4.2, -4.0], [4.9, 4.8, -2.9], 0.12, 0.2);
  s.limb([-2.7, 4.3, -3.3], [-4.9, 4.5, -2.4], 0.12, 0.3);
  s.limb([0.5, 4.0, -7.2], [-1.9, 5.0, -6.4], 0.1, 0.3);
  s.rock(of.dead_tree_trunk_02[0]!, [2.1, -0.06, -2.35], 0.95, [0, 0.22, 0], 0.9);
  s.rock(of.tree_stump_01[0]!, [-1.55, -0.04, -2.6], 0.85, [0, 1, 0], 1);
  s.rock(of.root_cluster_01[0]!, [-4.3, -0.15, -2.1], 0.9, [0, 0.5, 0], 0.85);
  s.rock(of.rock_moss_set_01[3]!, [4.3, -0.25, -2.4], 0.95, [0, 1.1, 0], 0.9);
  s.rock(of.rock_moss_set_01[1]!, [-0.55, -0.35, -5.2], 1.1, [0, 0.4, 0], 0.8);
  for (const [x, z, size] of [[-3.1, 0.7, 0.6], [3.4, 0.9, 0.7], [-3.6, 2.5, 0.8], [1.2, -3.4, 0.6], [-6, -4, 1.2], [6.2, -3.4, 1.1]] as const) s.rock(of.rock_moss_set_02[Math.floor(s.random() * 6)]!, [x, -0.12, z], size);
  const beside = (x: number, z: number) => !(Math.abs(x) < 3.1 && z > -1.75 && z < 2.3);
  s.plants(of.fern_02, [1.9, 2.8, 1.0], 0.04, [
    ...s.scatter(130, [-8, 8, -9, -1.7], [0.8, 1.6], beside), ...s.scatter(24, [-6, 6, 1.4, 4.4], [0.7, 1.1], (x) => Math.abs(x) > 2.5),
  ], true);
  s.plants(of.shrub_04, [1.9, 2.6, 1.1], 0.05, s.scatter(60, [-9, 9, -10, -2.4], [1.6, 3], beside));
  s.plants(of.weed_plant_02, [1.9, 2.5, 0.9], 0.03, s.scatter(110, [-6, 6, -5, 3.6], [0.6, 1.2], beside));
  s.plants(of.grass_medium_01.filter((g) => /large|mid|small/.test(g.name)), [2.6, 3.6, 1.2], 0.06, s.scatter(420, [-8, 8, -8, 4], [0.7, 1.5], (x, z) => beside(x, z) || s.random() < 0.12));
  s.leaves([
    ...Array.from({ length: 30 }, () => ({ at: [s.between(-7, 7), s.between(4.1, 6.4), s.between(-7, -2.6)] as [number, number, number], wide: s.between(0.6, 1.2) })),
    { at: [-0.3, 4.0, -2.6], wide: 0.5 }, { at: [0.6, 3.5, -3.5], wide: 0.5 }, { at: [4.9, 4.7, -2.9], wide: 0.6 }, { at: [-4.9, 4.3, -2.4], wide: 0.7 },
  ], 210, [0.1, 0.17, 0.05], 0.1);
  const all = s.done();
  all.add(sky());
  return { all, mood: 'woods', lantern: [1.45, -1.5], back: -2, wide: [{ from: [0, 1.6, 13], at: [0, 3.2, -5], fov: 44 }, { from: [5, 0.7, 10.5], at: [-0.5, 3, -4], fov: 46 }], floor: (x, z) => height(x, z) + 0.01 };
}

/** The river: a stony bank, black water with the moon on it, and the far side in mist. */
function river(scans: Scans): Place {
  const edge = (x: number) => -1.95 + 0.25 * Math.sin(x * 0.7) + 0.12 * Math.sin(x * 1.9 + 1);
  const height: Height = (x, z) => {
    const bank = 0.16 + 0.04 * Math.sin(x * 1.3 + z) + 0.35 * smooth(2.8, 7, Math.abs(x)) * smooth(-2, 1, z);
    const bed = -0.9 + 2.6 * smooth(-19, -26, z + Math.sin(x * 0.3)) + 3 * smooth(-28, -50, z);
    return bank + (bed - bank) * smooth(0.5, -1.4, z - edge(x));
  };
  const s = new Setting(scans, 95, height);
  const { of } = scans;
  s.ground(scans.pebbles, [1.05, 1.0, 0.92], { scale: 0.5, moss: 0.4, melt: [34, 60] });
  s.add(new PlaneGeometry(120, 60).rotateX(-Math.PI / 2).translate(0, -0.06, -29.5), water(), 7, false);
  // The far side: a low bank with trees and bushes along it, and a few rocks.
  s.rock(of.namaqualand_cliff_01[0]!, [-15, -0.9, -25.5], [1.5, 0.7, 1.2], [0, 0.4, 0], 0.8);
  s.rock(of.rock_face_01[0]!, [15.5, -0.9, -26], [1.6, 0.6, 1.2], [0, -0.3, 0], 0.8);
  for (let i = 0; i < 26; i++) s.tree([3, 4, 5, 6, 3, 5][i % 6]!, -28 + i * 2.25 + s.between(-0.8, 0.8), s.between(-34, -27), s.between(0.75, 1.25));
  for (let i = 0; i < 18; i++) s.tree(i % 3 ? 5 : 4, -25 + i * 2.9 + s.between(-1, 1), s.between(-26, -24.5), s.between(0.35, 0.6));
  // Boulders in the water and along the edge.
  const big = of.rock_moss_set_01;
  s.rock(big[3]!, [-3.7, 0.0, -2.9], [1.25, 1.5, 1.2], [0, 0.5, 0], 0.95);
  s.rock(of.namaqualand_boulder_04[0]!, [4.1, 0.15, -3.5], 1.05, [0, 2.2, 0], 0.95);
  s.rock(big[0]!, [2.35, 0.1, -5.6], 1.0, [0, 0.8, 0], 0.9);
  s.rock(big[2]!, [-1.75, 0.25, -5.0], 0.72, [0, 2, 0], 0.95);
  s.rock(big[4]!, [-7.5, 0.1, -7.5], 1.7, [0, 1, 0], 0.85);
  s.rock(of.namaqualand_boulder_03[0]!, [8.4, 0, -9], 1.8, [0, 1, 0], 0.85);
  s.rock(big[1]!, [0.75, 0.55, -10.5], 1.2, [0, 1, 0], 0.85);
  for (const [x, z, size] of [[-1.3, -2.45, 0.5], [2.75, -2.05, 0.6], [1.9, -2.75, 0.45], [-2.4, -1.75, 0.55], [-4.2, 0.6, 0.8], [4.4, 0.1, 0.9], [-3.2, 2.6, 0.7], [3.3, 2.9, 0.6], [0.3, -3.1, 0.4]] as const) s.rock(of.rock_moss_set_02[Math.floor(s.random() * 7)]!, [x, -0.1, z], size);
  s.rock(of.dead_tree_trunk_02[0]!, [-5.6, 0.05, -2.2], 1.0, [0.05, -0.5, 0.1], 0.95);
  const reeds = of.grass_medium_01.filter((g) => /tall/.test(g.name));
  const byWater = (x: number, z: number) => Math.abs(z - edge(x) + 0.35) < 0.45 && Math.sin(x * 1.7) > -0.2 && Math.abs(x) > 1.2;
  s.plants(reeds, [3.4, 3.9, 1.5], 0.1, s.scatter(1500, [-9, 9, -3.2, -1], [1.8, 3], byWater));
  s.plants(of.grass_medium_01.filter((g) => /large|mid|small/.test(g.name)), [3.0, 3.8, 1.3], 0.07, s.scatter(900, [-9, 9, -2, 5], [0.8, 1.7], (x, z) => (Math.abs(x) > 2.6 || z > 2.6) && z > edge(x) + 0.2 && Math.sin(x * 2.1 + z * 1.4) > -0.3));
  s.plants(of.nettle_plant.filter((g) => !/small_b/.test(g.name)), [2.2, 3, 1], 0.07, s.scatter(40, [-7, 7, -1.6, 2.4], [1.6, 2.8], (x) => Math.abs(x) > 3.2));
  const all = s.done();
  all.add(sky());
  return { all, mood: 'river', lantern: [1.55, -1.25], back: -1.3, wide: [{ from: [0, 3.4, 14], at: [0, 1.5, -10], fov: 42 }, { from: [7, 1.7, 9], at: [-3, 1.6, -9], fov: 42 }], floor: (x, z) => height(x, z) + 0.01 };
}

/** The middle of the field: wheat to the waist, a few old standing stones, and a castle a long way off. */
function field(scans: Scans): Place {
  const s = new Setting(scans, 31, groundHeight);
  const { of } = scans;
  // Trodden flat where people stand, and open toward the camera.
  const trodden = (x: number, z: number) => (x / 3.1) ** 2 + ((z - 0.1) / 1.95) ** 2 < 1 + 0.18 * Math.sin(x * 3 + z * 2);
  const open = (x: number, z: number) => !trodden(x, z) && !(z > 0.9 && Math.abs(x) < 2.7 + z * 0.2);
  s.stone([-2.75, 1.05, -3.6], [0.85, 2.5, 0.5], [0.05, 0.3, 0.06], 0.95, 1.8);
  s.stone([3.1, 0.85, -4.3], [0.95, 2.1, 0.55], [-0.04, -0.4, -0.09], 0.9, 1.8);
  s.stone([0.85, 1.3, -8.6], [1.0, 3.0, 0.6], [0.02, 0.2, 0.03], 0.85, 1.8);
  s.stone([-6.6, 1.0, -7.6], [1.0, 2.5, 0.6], [0, 0.6, -0.12], 0.85, 1.8);
  s.stone([6.9, 0.9, -8.4], [1.0, 2.3, 0.6], [0, -0.6, 0.1], 0.85, 1.8);
  s.stone([4.55, 0.18, -2.0], [2.0, 0.5, 0.75], [0.03, 0.5, 0.05], 0.9, 1.8);
  s.rock(of.rock_moss_set_02[1]!, [-3.5, -0.1, -1.6], 0.75, [0, 0.7, 0]);
  s.rock(of.rock_moss_set_02[3]!, [2.3, -0.1, -2.6], 0.6, [0, 2, 0]);
  // Two old trees at the edge of the field.
  s.tree(5, -8.2, -12, 1.15);
  s.tree(4, 11.5, -15, 1.1);
  s.plants(of.weed_plant_02, [2.3, 2.6, 1], 0.03, s.scatter(26, [-4, 4, -2, 2], [0.7, 1.2], (x, z) => !trodden(x * 1.25, z)));
  s.ground(scans.path, [0.95, 0.82, 0.62], { scale: 0.4, own: true });
  s.plants(of.grass_medium_01.filter((g) => /large|mid|small/.test(g.name)), [6.5, 4.6, 1.7], 0.06, s.scatter(1100, [-4.5, 4.5, -2.2, 5], [0.5, 1.1], (x, z) => s.random() < (trodden(x, z) ? 0.3 : 1)));
  const all = s.done();
  const far = farPalace(scans);
  far.position.set(-88, 4, -290);
  all.add(
    sky(), far,
    wheat({ count: 7_500, reach: 13, where: open }),
    // Farther off, stalks without the ears are enough.
    grass({ count: 60_000, reach: 40, size: 1.75, where: (x, z) => open(x, z) && z < 3 }),
  );
  return { all, mood: 'field', lantern: [1.55, -0.95], back: -7, wide: [{ from: [3, 4.2, 16], at: [0, 1.9, -6], fov: 38 }, { from: [-8, 1.7, 9.5], at: [0.5, 2.3, -6], fov: 40 }, { from: [6, 2.4, 13], at: [-3.4, 3.2, -8], fov: 38 }], floor: (x, z) => groundHeight(x, z) };
}

/** The commander's lines: burnt ground, a wall of stakes, and a pyre for the dead. */
function camp(scans: Scans): Place {
  const height: Height = (x, z) => 0.05 * Math.sin(x * 0.9 + 2) * Math.cos(z * 1.1) + 0.5 * smooth(3.4, 7.5, Math.abs(x)) + 0.35 * smooth(-3, -7, z);
  const s = new Setting(scans, 1666, height);
  const { of } = scans;
  s.ground(scans.path, [0.7, 0.68, 0.6], { scale: 0.3, own: true, melt: [30, 60] });
  const tents = new Tents(scans, [0.19, 0.035, 0.025]);
  const at = (x: number, z: number): [number, number, number] => [x, height(x, z) - 0.05, z];
  tents.pavilion(...at(-4.3, -6.8), 1.75, 4.1, 0.35);
  tents.pavilion(...at(5.0, -7.2), 1.6, 3.8, -0.4);
  tents.pavilion(...at(0.9, -11.5), 2.1, 4.9, 0);
  tents.pavilion(...at(-9.6, -11), 1.7, 3.9, 0.6);
  tents.pavilion(...at(10.6, -12.5), 1.7, 4, -0.6);
  for (const [x, z, turn] of [[-7.6, -5.4, 1.1], [8.4, -5.6, -1.0], [-2.2, -9.4, 0.9], [3.6, -9.8, -1.2], [-6, -13.5, 1.0], [6.6, -14.5, -0.8], [-13.5, -8, 1.2], [14, -8.5, -1.2], [-1.5, -16.5, 0], [-12, -17, 0.3], [12, -18, -0.3]] as const) tents.ridge(...at(x, z), 1.15, 2.7, 1.95, turn);
  for (let i = 0; i < 30; i++) { const x = s.between(-32, 32); s.tree(Math.floor(s.random() * 3), x, s.between(-40, -22) + Math.abs(x) * 0.25, s.between(0.8, 1.2)); }
  for (const [kind, x, z, size] of [[0, -15.5, -12, 0.9], [1, 17, -11, 1], [2, -18, -9, 0.9]] as const) s.tree(kind, x, z, size);
  // Barrels, boxes, and spears stood together.
  for (const [name, x, y, z, size, turn] of [['wine_barrel_01', -5.5, 0, -4.6, 1, 1], ['wine_barrel_01', -4.8, 0, -4.5, 1, 2], ['wooden_crate_01', 4.6, 0, -4.7, 1.4, 0.3], ['wooden_crate_01', 4.7, 0.48, -4.7, 1.2, 0.1], ['wooden_crate_01', 5.6, 0, -4.9, 1.3, 1.3], ['wine_barrel_01', 6.3, 0, -4.6, 1, 1], ['wicker_basket_01', -3.9, 0, -4.4, 1.8, 1], ['wooden_bucket_01', 1.5, 0, -2.6, 1.1, 1]] as const) s.rock(of[name][0]!, [x, y, z], size, [0, turn, 0], 0.95);
  // Stakes, sharpened and leaning out, with a way through them.
  for (let i = 0; i < 46; i++) {
    const x = -7.4 + i * 0.33 + s.between(-0.07, 0.07);
    if (x > -1.15 && x < 0.95) continue;
    const z = -3.5 - 0.35 * Math.cos(x * 0.5) + s.between(-0.12, 0.12);
    const ground = height(x, z);
    s.limb([x, ground - 0.2, z], [x + s.between(-0.14, 0.14), ground + s.between(1.9, 2.85), z + s.between(0.1, 0.5)], s.between(0.085, 0.12), 0.0, 0.18);
  }
  for (const y of [0.75, 1.5]) {
    s.limb([-7.4, y + 0.45, -3.6], [-1.15, y, -3.55], 0.055, 0.02, 0.15);
    s.limb([7.6, y + 0.5, -3.6], [0.95, y, -3.55], 0.055, 0.02, 0.15);
  }
  // The pyre.
  const [px, pz] = [-0.1, -2.75];
  for (let layer = 0; layer < 4; layer++) {
    for (let i = 0; i < 4; i++) {
      const off = -0.36 + i * 0.24 + s.between(-0.04, 0.04);
      const y = height(px, pz) + 0.1 + layer * 0.15;
      const reach = 0.72 - layer * 0.09;
      if (layer % 2) s.limb([px + off, y, pz - reach], [px + off + s.between(-0.05, 0.05), y, pz + reach], 0.085, 0, 0.4);
      else s.limb([px - reach, y, pz + off], [px + reach, y, pz + off + s.between(-0.05, 0.05)], 0.085, 0, 0.4);
    }
  }
  for (const [x, z, size] of [[-3.6, -2.0, 0.8], [4.3, -1.7, 0.9], [-4.4, 1.4, 0.9], [4.2, 1.9, 0.7], [-2.2, -3.0, 0.5]] as const) s.rock(of.rock_moss_set_02[Math.floor(s.random() * 7)]!, [x, -0.1, z], size, [0, s.random() * 6, 0], 0.5);
  s.plants(of.grass_medium_01.filter((g) => /large|mid|small/.test(g.name)), [2.8, 3.1, 1.3], 0.06, s.scatter(1500, [-12, 12, -16, 4.5], [0.6, 1.4], (x, z) => (Math.abs(x) > 3 || z < -4) && Math.sin(x * 1.7 + z * 1.3) > -0.2));
  s.plants(of.weed_plant_02, [1.8, 2.3, 0.9], 0.03, s.scatter(90, [-8, 8, -6, 3.5], [0.6, 1.1], (x) => Math.abs(x) > 3));
  const all = s.done();
  all.add(sky());
  // Two long banners.
  const banner = cloth([0.13, 0.02, 0.014], { worn: 0.3 });
  const loose = uv().y.oneMinus();
  banner.positionNode = positionLocal.add(vec3(sin(beat.mul(1.1).add(loose.mul(3))).mul(0.07), 0, sin(beat.mul(1.7).add(loose.mul(5)).add(uv().x.mul(2))).mul(0.09)).mul(loose));
  banner.maskNode = uv().y.greaterThan(mx_noise_float(vec2(uv().x.mul(9), 3)).mul(0.09).add(0.09));
  for (const [x, z] of [[-2.15, -3.25], [2.0, -3.3]] as const) {
    const y = height(x, z);
    const pole = new Mesh(loft([{ y: 0, wide: 0.05, deep: 0.05 }, { y: 4.1, wide: 0.03, deep: 0.03 }], { around: 12 }).translate(x, y, z), clothesOf(true).wood);
    const bar = new Mesh(loft([{ y: -0.45, wide: 0.02, deep: 0.02 }, { y: 0.45, wide: 0.02, deep: 0.02 }], { around: 8 }).rotateZ(Math.PI / 2).translate(x, y + 3.85, z + 0.06), clothesOf(true).wood);
    const flag = new Mesh(new PlaneGeometry(0.78, 2.5, 12, 30).translate(x, y + 2.58, z + 0.1), banner);
    for (const part of [pole, bar, flag]) part.castShadow = part.receiveShadow = true;
    all.add(pole, bar, flag);
  }
  all.add(tents.group, fire(px, height(px, pz) + 0.55, pz, 0.85));
  return { all, mood: 'camp', lane: 3.1, lantern: [px, pz], fire: true, back: -2, wide: [{ from: [3, 2.8, 14], at: [0, 2.2, -5], fov: 40 }, { from: [-5.5, 1.1, 10.5], at: [0.4, 2.3, -4], fov: 42 }], floor: height };
}

/** A street between houses that burned. What is left is chimneys, posts and doorways. */
function village(scans: Scans): Place {
  const height: Height = (x, z) => 0.05 * Math.sin(x * 0.8 + 1) * Math.cos(z * 0.9) + 0.22 * smooth(2.6, 4.2, Math.abs(x)) - 0.03 * smooth(1.5, 0, Math.abs(x));
  const s = new Setting(scans, 613, height);
  const { of } = scans;
  s.ground(scans.path, [0.74, 0.72, 0.66], { scale: 0.3, own: true, melt: [30, 60] });
  const m = new Masonry(s.random);
  const embers: [number, number, number, number][] = [];
  const smoking: [number, number, number, number][] = [];
  /** `way` is the side of the street that it looks onto. What burned is the roof and the floors. The walls stand, more or less. */
  const house = (x: number, z: number, way: 1 | -1, wide: number, deep: number) => {
    const [front, rear] = [x, x - way * deep];
    const [near, far] = [z + wide / 2, z - wide / 2];
    const ground = height(x, z) - 0.15;
    const tall = s.between(2.7, 3.1);
    const turn = (way * Math.PI) / 2;
    const door = round(0.52, 1.6);
    const light = lancet(0.34, 1.0);
    // The front, with a door and two windows, then the two ends, then the back.
    const opening = wide / 2 + s.between(-0.2, 0.2);
    m.ruined('wall', wide, [tall * s.between(0.7, 1), tall, tall * 0.98, tall * s.between(0.5, 1), tall * s.between(0.4, 0.8)], 0.42, [[door, opening, 0.12], [light, opening - 1.2, 1.15], [light, opening + 1.15, 1.15]], [front, ground, way > 0 ? near : far], turn, s.between(0.85, 1.05));
    const peak = tall + deep * 0.52;
    m.ruined('wall', deep, [tall, peak * 0.86, peak * s.between(0.75, 1.1), peak * s.between(0.5, 0.85), tall * s.between(0.4, 1)], 0.42, [[light, deep / 2, 1.3]], [Math.min(front, rear), ground, near], 0, 0.95);
    m.ruined('wall', deep, [tall * 0.8, peak * 0.8, peak, peak * 0.8, tall], 0.42, [], [Math.min(front, rear), ground, far + 0.42], 0, 0.8);
    m.ruined('wall', wide, [tall * 0.8, tall * 0.5, tall * 0.9], 0.42, [[light, wide / 2, 1.15]], [rear + way * 0.42, ground, way > 0 ? near : far], turn, 0.75);
    for (const by of [-0.62, 0.62]) for (let i = 0; i < 4; i++) m.block('trim', [front + way * 0.02, ground + 0.4 + i * 0.44, (way > 0 ? near - opening : far + opening) + by, 0.16, 0.42, i % 2 ? 0.2 : 0.3], [0, 0, 0], s.between(0.85, 1.05));
    m.block('trim', [front + way * 0.02, ground + 2.28, way > 0 ? near - opening : far + opening, 0.17, 0.2, 1.5]);
    // Rafters, black, some of them fallen in, and what is left of the tiles.
    const middle = (front + rear) / 2;
    for (let i = 0; i < 6; i++) {
      const at = far + 0.4 + ((wide - 0.8) * i) / 5;
      const sound = s.random() < 0.62;
      if (sound) { m.beam('wood', [front, tall - 0.1, at], [middle, peak + s.between(-0.1, 0.05), at + s.between(-0.12, 0.12)], 0.13, 0.13, s.between(0.12, 0.3)); }
      if (sound && s.random() < 0.75) m.beam('wood', [rear, tall - 0.2, at], [middle, peak, at], 0.13, 0.13, s.between(0.12, 0.25));
      else m.beam('wood', [middle + s.between(-0.8, 0.8), ground, at], [front - way * s.between(0.2, 0.9), tall * s.between(0.6, 1), at + s.between(-0.7, 0.7)], 0.13, 0.13, 0.14);
    }
    m.beam('wood', [middle, peak, far + 0.2], [middle, peak - s.between(0, 0.3), near - s.between(0.2, 1.4)], 0.15, 0.15, 0.16);
    if (s.random() < 0.55) m.lean('tiles', way > 0 ? [-(z - 0.05), -(far + 0.1)] : [far + 0.1, z - 0.05], [0, deep / 2 + 0.3], peak + 0.12, tall - 0.15, { at: [middle, 0, 0], by: turn });
    // The chimney is what stays whole.
    const [cx, cz] = [rear + way * 0.35, z + wide * 0.18];
    m.block('wall', [cx, 1.4, cz, 1.1, 2.8, 1.3], [0, 0, 0], 0.8, 0.05); m.block('wall', [cx, peak * 0.5 + 1.6, cz, 0.72, peak + 0.4, 0.78], [0, 0, 0], 0.85, 0.04); m.block('trim', [cx, peak + 1.75, cz, 0.9, 0.16, 0.96]);
    for (let i = 0; i < 16; i++) m.block(i % 3 ? 'wall' : 'tiles', [front + way * s.between(-0.6, 0.9), ground + s.between(0.1, 0.24), s.between(far, near), s.between(0.14, 0.42), s.between(0.12, 0.26), s.between(0.14, 0.36)], [s.between(-0.5, 0.5), s.random() * 3, s.between(-0.5, 0.5)], s.between(0.6, 1));
    for (let i = 0; i < 3; i++) embers.push([s.between(Math.min(front, rear) + 0.5, Math.max(front, rear) - 0.5), 0.05, s.between(far + 0.4, near - 0.4), s.between(0.12, 0.3)]);
    if (s.random() < 0.6) smoking.push([middle, 0.8, z, s.between(9, 14)]);
  };
  house(-3.5, -3.2, 1, 4, 3.6);
  house(3.6, -4.4, -1, 4.2, 3.8);
  house(-3.8, -9.0, 1, 4.8, 4);
  house(3.9, -10.4, -1, 4.8, 4);
  house(-4.3, -15.4, 1, 4.8, 4);
  house(4.6, -16.8, -1, 5, 4);
  house(-8.6, 0.6, 1, 3.8, 3.6);
  house(8.8, 0.2, -1, 3.8, 3.6);
  // At the end of the street, the church. Its roof has fallen in, and you can see the sky through its windows.
  const [cx, cz] = [0.4, -25];
  m.ruined('wall', 9, [4.6, 6.4, 8.6, 9.6, 8.2, 6.6, 4.8], 0.9, [[lancet(0.95, 3.0), 4.5, 0], [lancet(0.8, 2.6), 4.5, 4.6], [lancet(0.4, 2.2), 1.7, 2.0], [lancet(0.4, 2.2), 7.3, 2.0]], [cx - 4.5, 0, cz], 0, 1.05);
  for (const by of [0.1, 0.34]) m.put('trim', new TorusGeometry(1.05 + by, 0.1, 8, 28, Math.PI).translate(cx, 1.65, cz + 0.05), 1.05);
  for (const by of [-4.4, -2.0, 2.0, 4.4]) { m.block('trim', [cx + by, 2.2, cz + 0.35, 0.6, 4.4, 0.8]); m.block('trim', [cx + by, 5, cz + 0.2, 0.5, 1.4, 0.5]); }
  m.ruined('wall', 10, [6, 5.6, 4.4, 5.4, 3.4], 0.7, [2, 5, 8].map((x): [ReturnType<typeof lancet>, number, number] => [lancet(0.45, 2.3), x, 1.9]), [cx - 3.8, 0, cz - 0.9], Math.PI / 2, 0.8);
  m.ruined('wall', 10, [4.4, 5.6, 5.2, 6], 0.7, [2, 5, 8].map((x): [ReturnType<typeof lancet>, number, number] => [lancet(0.45, 2.3), x, 1.9]), [cx + 3.8, 0, cz - 10.9], -Math.PI / 2, 0.8);
  // Its tower stands, but the top is broken off.
  const [tx, tz] = [cx + 6.6, cz - 1.5];
  for (const [turn, x, z] of [[0, -1.8, 1.8], [Math.PI / 2, 1.8, 1.8], [-Math.PI / 2, -1.8, -1.8], [Math.PI, 1.8, -1.8]] as const) m.ruined('wall', 3.6, [12.6 + s.between(-1.4, 1.4), 13.6 + s.between(-1, 1), 12 + s.between(-1.4, 1.4)], 0.5, [[lancet(0.55, 2.4), 1.8, 8.6], [lancet(0.22, 1.2), 1.8, 4.4]], [tx + x, 0, tz + z], turn, 1);
  for (const y of [3.6, 7.8]) m.block('trim', [tx, y, tz, 3.9, 0.2, 3.9], [0, 0, 0], 1);
  // The well.
  for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 11; i++) {
    const angle = (i + ring * 0.5) / 11 * Math.PI * 2;
    s.stone([-1.55 + Math.cos(angle) * 0.62, 0.14 + ring * 0.27, -3.9 + Math.sin(angle) * 0.62], [0.3, 0.28, 0.38], [0, -angle, 0], s.between(0.6, 0.9), 1.5, 9);
  }
  for (const x of [-2.2, -0.9]) s.limb([x, -0.1, -3.9], [x, 1.9, -3.9], 0.07, 0, 0.1);
  s.limb([-2.4, 1.85, -3.9], [-0.7, 1.85, -3.9], 0.075, 0, 0.1);
  for (const [x, z, size] of [[2.3, -1.6, 0.42], [-2.5, 1.7, 0.5], [2.8, 2.2, 0.55], [1.1, -6.2, 0.4]] as const) s.rock(of.rock_moss_set_02[Math.floor(s.random() * 7)]!, [x, -0.08, z], size, undefined, 0.6);
  // Fallen beams in the street.
  m.beam('wood', [1.9, 0.1, -2.1], [3.7, 0.75, -1.5], 0.15, 0.15, 0.2);
  m.beam('wood', [-3.6, 0.1, 0.4], [-2.2, 0.14, -0.9], 0.14, 0.14, 0.2);
  // Trees behind the houses, and what people left.
  for (const [kind, x, z, size] of [[3, -10.5, -6, 1.2], [5, -11, -12, 1.3], [6, -14, -20, 1], [4, 11, -7, 1.3], [3, 12.5, -13, 1.4], [6, 15, -22, 1], [5, -9, -22, 1.2], [6, 5, -40, 0.9], [3, -5, -38, 1.5], [0, 18, -30, 1], [0, -20, -30, 1]] as const) s.tree(kind, x, z, size);
  s.rock(of.wine_barrel_01[0]!, [2.75, 0.33, -2.95], 1, [Math.PI / 2, 0, 0.7], 0.8);
  s.rock(of.wooden_bucket_01[0]!, [-0.75, 0.02, -3.15], 1.1, [0, 1, 0], 0.9);
  s.rock(of.wicker_basket_01[0]!, [-2.75, 0.02, -1.0], 1.6, [0, 0.4, 0], 0.8);
  s.rock(of.wooden_ladder[0]!, [3.25, 0, -6.6], 1.9, [0, 3.1, 0], 0.6);
  s.plants(of.grass_medium_01.filter((g) => /large|mid|small/.test(g.name)), [2.8, 3.2, 1.3], 0.06, s.scatter(900, [-10, 10, -22, 4], [0.6, 1.4], (x, z) => Math.abs(x) > 2.4 && Math.sin(x * 1.9 + z) > -0.3));
  s.plants(of.weed_plant_02, [1.8, 2.2, 0.9], 0.03, s.scatter(120, [-6, 6, -10, 4], [0.6, 1.1], (x) => Math.abs(x) > 2.3));
  const all = s.done();
  m.done(all, {
    wall: built(scans.rubble, { scale: 0.42, tint: [0.72, 0.72, 0.72], stain: 0.85 }), trim: built(scans.stone, { scale: 0.5, tint: [0.72, 0.68, 0.6], stain: 0.6 }),
    roof: covered(scans.slates), tiles: covered(scans.tiles, { scale: 0.45, tint: [0.4, 0.42, 0.42] }), wood: built(scans.planks, { scale: 0.7, tint: [0.7, 0.62, 0.55], damp: 0, bump: 0.4 }),
    plaster: built(scans.plaster), glass: coals(), iron: coals(), gold: coals(),
  });
  const heaps = new InstancedMesh(new SphereGeometry(1, 14, 8), coals(), embers.length);
  const stand = new Object3D();
  embers.forEach(([x, y, z, size], i) => {
    stand.position.set(x, height(x, z) + y - 0.03, z);
    stand.scale.set(size, size * 0.25, size * 0.8);
    stand.updateMatrix();
    heaps.setMatrixAt(i, stand.matrix);
  });
  heaps.frustumCulled = false;
  all.add(sky(), heaps, ...smoking.map(([x, y, z, tall]) => smoke(x, y, z, tall, 0.55)));
  return {
    all, mood: 'village', lantern: [1.6, -1.7], floor: height, lane: 3.3, back: -5.5,
    wide: [{ from: [0.6, 2.3, 13], at: [0, 2.9, -8], fov: 44 }, { from: [-2.2, 0.8, 9], at: [0.7, 2.9, -8], fov: 48 }, { from: [2, 7, 15], at: [0, 1.2, -6], fov: 40 }],
  };
}

/** The top of a tower, a long way above everything. */
function tower(scans: Scans): Place {
  const below = -27;
  const height: Height = (x, z) => (Math.hypot(x, z) < 4 ? -0.4 : below + 1.5 * Math.sin(x * 0.03) * Math.cos(z * 0.04));
  const s = new Setting(scans, 88, height);
  s.ground(scans.grassy, [1.0, 1.05, 0.8], { scale: 0.035, own: true, reach: 900, melt: [190, 420] });
  const flat = (x: number, y: number, z: number) => y - height(x, z);
  // The floor, in rings.
  for (const [radius, count, deep] of [[0, 1, 1.1], [1.05, 7, 1.02], [2.05, 13, 1.02], [3.05, 19, 1.02], [4.05, 25, 1.02]] as const) for (let i = 0; i < count; i++) {
    const angle = ((i + (count % 3) * 0.3) / count) * Math.PI * 2;
    const [x, z] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
    s.stone([x, flat(x, -0.16 + s.between(-0.015, 0.02), z), z], radius ? [deep, 0.3, (Math.PI * 2 * radius) / count + 0.03] : [1.25, 0.3, 1.25], [0, -angle, 0], s.between(0.6, 0.95), 0.9, 12);
  }
  s.carved(new CylinderGeometry(4.55, 4.5, 0.5, 60).translate(0, -0.42, 0), 0.5);
  // The wall round the edge: low all the way, with teeth. The front has none, or they would be in the way.
  for (let i = 0; i < 34; i++) {
    const angle = (i / 34) * Math.PI * 2;
    const [x, z] = [Math.cos(angle) * 4.75, Math.sin(angle) * 4.75];
    s.stone([x, flat(x, 0.1, z), z], [0.6, 0.72, 0.9], [0, -angle, 0], s.between(0.65, 0.95), 1.3, 12);
    if (i % 3 !== 0 && z < 1.5) s.stone([x, flat(x, 0.82, z), z], [0.52, 0.8, 0.82], [0, -angle, s.between(-0.03, 0.03)], s.between(0.65, 1), 1.5, 14);
  }
  // Down to the ground, leaning out a little, with a ledge under the top.
  for (let ring = 0; ring < 15; ring++) {
    const y = -0.75 - ring * 0.95;
    const radius = ring < 2 ? 5.02 - ring * 0.16 : 4.6 + ring * 0.03;
    for (let i = 0; i < 24; i++) {
      const angle = ((i + (ring % 2) * 0.5) / 24) * Math.PI * 2;
      const [x, z] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
      if (z > -2.4) s.stone([x, flat(x, y, z), z], [0.7, 0.93, (Math.PI * 2 * radius) / 24 - 0.02], [0, -angle, 0], s.between(0.55, 0.9), 1.3, 6);
    }
  }
  s.carved(new CylinderGeometry(4.7, 5.6, 26, 48, 8, true).translate(0, -14, 0), 0.55);
  // The stairs come up through the floor.
  s.stone([-2.4, flat(-2.4, 0.16, -2.3), -2.3], [1.5, 0.34, 0.25], [0, 0.75, 0], 0.8, 1.2, 14);
  s.stone([-3.05, flat(-3.05, 0.16, -1.6), -1.6], [0.25, 0.34, 1.2], [0, 0.75, 0], 0.8, 1.2, 14);
  const all = s.done();
  // The woods below, on the right, and the river on the left.
  const wood = new Setting(scans, 89, height);
  for (let i = 0; i < 620; i++) {
    const [x, z] = [24 + 110 * wood.random() ** 1.2, wood.between(-210, -10)];
    wood.tree(wood.random() < 0.7 ? Math.floor(wood.random() * 3) : 6, x + 7 * Math.sin(z * 0.05), z, wood.between(0.7, 1.15), below);
  }
  for (let i = 0; i < 130; i++) {
    const z = wood.between(-240, -14);
    wood.tree(3 + Math.floor(wood.random() * 3), -40 + 11 * Math.sin((z + 150) * 0.025) + (wood.random() < 0.5 ? -1 : 1) * wood.between(8.5, 15), z, wood.between(0.8, 1.6), below);
  }
  const stream = new PlaneGeometry(13, 320, 4, 90).rotateX(-Math.PI / 2);
  const at = stream.getAttribute('position');
  for (let i = 0; i < at.count; i++) at.setX(i, at.getX(i) - 40 + 11 * Math.sin(at.getZ(i) * 0.025));
  // Smoke from the camp, and from the village.
  const far = [smoke(4, below, -150, 26, 0.32), smoke(-9, below, -138, 20, 0.28), smoke(-14, below, -66, 24, 0.5), smoke(-6, below, -74, 17, 0.4)];
  const keep = farPalace(scans);
  keep.position.set(34, below + 15, -330);
  all.add(sky(), keep, wood.done(), new Mesh(stream.translate(0, below + 1.8, -150), water(9)), ...far);
  return {
    all, mood: 'tower', lantern: [2.3, -2.2], floor: () => 0.02, back: -2.6,
    wide: [{ from: [7, 6, 19], at: [0.5, -0.6, -4], fov: 46 }, { from: [-12, 4.4, 14], at: [1, -0.4, -3], fov: 44 }],
  };
}

/** Under a tower: a long hall of pillars, with cells down both sides. */
function dungeon(scans: Scans): Place {
  const s = new Setting(scans, 1313, () => 0);
  const { of } = scans;
  s.ground(scans.burnt, [0.5, 0.55, 0.66], { scale: 0.4 });
  for (let z = 3; z > -26; z -= 1.15) for (let x = -5.2; x < 5.3; x += 1.3) {
    if (s.random() < 0.06) continue;
    s.stone([x + s.between(-0.03, 0.03), -0.11 + s.between(-0.02, 0.02), z], [1.27, 0.24, 1.12], [s.between(-0.012, 0.012), 0, s.between(-0.012, 0.012)], s.between(0.5, 0.85), 0.9, z > -4 ? 12 : 6);
  }
  for (let row = 0; row < 7; row++) {
    const z = 0.2 - row * 4 - 1.6;
    const fine = row < 2 ? 14 : 7;
    for (const side of [-1, 1]) {
      const x = side * 2.75;
      s.stone([x, 0.2, z], [1.15, 0.42, 1.15], [0, 0, 0], 0.75, 1.2, fine);
      for (let i = 0; i < 6; i++) s.stone([x, 0.68 + i * 0.52, z], [0.82, 0.53, 0.82], [0, s.between(-0.1, 0.1), 0], s.between(0.6, 0.9), 1.2, fine);
      s.stone([x, 3.92, z], [1.2, 0.36, 1.2], [0, 0, 0], 0.8, 1.2, fine);
      // Half an arch out to the wall, and along to the next pillar.
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 0.5 + 0.12;
        s.stone([x + side * (2.5 - Math.cos(angle) * 2.5), 4.1 + Math.sin(angle) * 1.7, z], [0.66, 0.62, 0.7], [0, 0, side * (Math.PI / 2 - angle)], s.between(0.5, 0.8), 1.2, 6);
      }
    }
    for (let i = 0; i <= 10; i++) {
      const angle = (i / 10) * Math.PI;
      s.stone([Math.cos(angle) * 2.72, 4.1 + Math.sin(angle) * 2.5, z], [0.92, 0.66, 0.72], [0, 0, angle + Math.PI / 2], s.between(0.5, 0.85), 1.2, row < 2 ? 12 : 6);
    }
  }
  // Walls with cells in them.
  for (const side of [-1, 1]) for (let z = 1.4; z > -26; z -= 1.05) {
    const cell = Math.abs((((z + 1.6) % 4) + 4) % 4 - 2) < 0.9;
    for (let y = cell ? 2.6 : 0.3; y < 6.4; y += 0.62) s.stone([side * 5.9, y, z], [0.7, 0.64, 1.07], [0, 0, 0], s.between(0.4, 0.7), 1.2, z > -6 ? 9 : 5);
  }
  for (let x = -6; x <= 6; x += 1.2) for (let y = 0.4; y < 8; y += 0.8) if (!(Math.abs(x) < 1.1 && y < 3.4)) s.stone([x, y, -27], [1.22, 0.82, 0.8], [0, 0, 0], s.between(0.4, 0.7), 1.2, 5);
  s.carved(new CylinderGeometry(6.6, 6.6, 34, 30, 1, true, Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 1.2, -13), 0.32);
  for (const [x, z, size] of [[-4.4, -1.2, 0.5], [4.6, 0.6, 0.6], [-4.8, -6, 0.6], [4.5, -9, 0.7]] as const) s.rock(of.rock_moss_set_02[Math.floor(s.random() * 7)]!, [x, -0.06, z], size, undefined, 0.6);
  const all = s.done();
  const iron = clothesOf(true).dark;
  const bars: Object3D[] = [];
  const stand = new Object3D();
  for (const side of [-1, 1]) for (let row = 0; row < 7; row++) for (let i = 0; i < 9; i++) {
    stand.position.set(side * 5.62, 1.25, 0.4 - row * 4 - 0.88 + i * 0.22 - 0.2);
    stand.updateMatrix();
    bars.push(stand.clone());
  }
  const grate = new InstancedMesh(new CylinderGeometry(0.022, 0.022, 2.5, 8), iron, bars.length);
  bars.forEach((one, i) => { one.updateMatrix(); grate.setMatrixAt(i, one.matrix); });
  grate.frustumCulled = false;
  grate.castShadow = true;
  all.add(grate);
  return {
    all, mood: 'dungeon', lantern: [2.1, -2.4], floor: () => 0.02,
    wide: [{ from: [0.4, 1.5, 7.5], at: [0, 2.5, -9], fov: 50 }, { from: [-1.6, 0.6, 6.5], at: [0.5, 2.6, -8], fov: 54 }],
  };
}

export const PLACES: Record<SetName, (scans: Scans) => Place> = { wheat: field, gate, village, woods, river, tower, camp, yourPalace: (scans) => palace(scans, 'arden'), theirPalace: (scans) => palace(scans, 'carrow'), dungeon };
export const NAMES = Object.keys(PLACES) as SetName[];
