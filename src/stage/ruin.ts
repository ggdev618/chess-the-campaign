// A ruined gateway in a hillside, put together from scanned rocks and plants. Dark at the edges, light in the middle.
import {
  BufferGeometry, DoubleSide, Euler, FrontSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, MeshLambertNodeMaterial,
  Object3D, PlaneGeometry, Quaternion, Ray, Vector3, type Node, type Texture,
} from 'three/webgpu';
import { float, instanceIndex, length, mix, positionLocal, positionWorld, sin, smoothstep, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { seeded } from '../random.ts';
import { groundHeight } from './land.ts';
import { light } from './light.ts';
import { inked } from './material.ts';
import { cut, dressed, ivyLeaf, leafy, scanned, toned, type Three } from './pieces.ts';
import { cloudsAt } from './noise.ts';
import type { Scan, Scans } from './scans.ts';
import { loft } from './shape.ts';

/** How wide one paving stone is. The same size as a square of the board. */
export const SQUARE = 1.5;
export const PAVED = { left: -4, right: 4, near: 3, far: -2 };
export const onPaving = (x: number, z: number, edge = 0) =>
  x > PAVED.left * SQUARE - edge && x < PAVED.right * SQUARE + edge && z < PAVED.near * SQUARE + edge && z > PAVED.far * SQUARE - edge;

let random = seeded(1204);
const between = (low: number, high: number) => low + (high - low) * random();
const BACK = -4.2;
const HALF = 1.6;
const SPRING = 2.35;

const block = (at: Three, size: Three, turn: Three = [0, 0, 0], tone = between(0.8, 1.1), worn = 1) => cut(random, at, size, turn, tone, worn);

/** Moonlight comes down through a gap: strong on the doorway and whoever stands before it, faint toward the edges. */
export function moonPool(): Node<'float'> {
  const away = length(positionWorld.sub(vec3(-0.1, 1.3, -0.7)).mul(vec3(0.115, 0.125, 0.12)));
  const branches = smoothstep(0.34, 0.56, cloudsAt(positionWorld as Node<'vec3'>, 0.1).g);
  const pool = smoothstep(1.05, 0.28, away).mul(0.84).add(0.16).mul(mix(branches.mul(0.6).add(0.4), float(1), smoothstep(0.55, 0.25, away)));
  return mix(pool, float(1), light.open) as Node<'float'>;
}

export function ruin(scans: Scans): Group {
  const group = new Group();
  const { of } = scans;

  // Everything solid is also kept on its own for a while, so that plants can be dropped or pressed onto it.
  const solid: BufferGeometry[] = [];
  const piles = new Map<Texture, { scan: Scan; shapes: BufferGeometry[] }>();
  const rock = (scan: Scan, at: Three, size: number | Three, turn: Three, tone = between(0.85, 1.1), plants = true) => {
    const scale = typeof size === 'number' ? new Vector3(size, size, size) : new Vector3(...size);
    const shape = toned(scan.shape.clone(), tone).applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), scale));
    const pile = piles.get(scan.color) ?? { scan, shapes: [] };
    pile.shapes.push(shape);
    piles.set(scan.color, pile);
    if (plants) solid.push(shape);
  };
  const big = of.rock_moss_set_01;
  const small = of.rock_moss_set_02;
  const [tall, round, flat, knob] = [of.namaqualand_boulder_03[0]!, of.namaqualand_boulder_04[0]!, of.namaqualand_boulder_05[0]!, of.namaqualand_boulder_06[0]!];
  const [cliff, face, shelf] = [of.namaqualand_cliff_01[0]!, of.rock_face_01[0]!, of.rock_face_02[0]!];

  // The hillside behind, then the great slabs that hang over the arch.
  rock(cliff, [-6.6, -0.6, -6.4], 1.25, [0, 0.35, 0], 0.7);
  rock(face, [7.6, -0.4, -6.3], 1.45, [0, -0.3, 0], 0.85);
  rock(cliff, [1.5, 4.4, -8.2], 1.35, [0, 0.05, 0], 0.7);
  rock(face, [-6.2, 4.2, -7.6], 1.5, [0, 0.2, 0], 0.7);
  rock(shelf, [8.4, 4.4, -7.4], 2.1, [0, -0.35, 0], 0.8);
  rock(face, [6.6, 3.2, -6.0], [0.9, 0.7, 0.6], [0, -0.2, 0.1], 0.7);
  rock(cliff, [5.6, 0.2, -6.4], 0.7, [0, -0.1, 0], 0.55);
  rock(tall, [5.3, 1.6, -5.5], [1.1, 1.3, 0.7], [0, 0.4, 0.05], 0.7, false);
  // Rubble in the thickness of the wall, so that no gap shows straight through.
  for (const [x, y] of [[2.9, 0.9], [3.6, 2.2], [2.6, 3.1], [-2.6, 1.2], [-2.7, 2.7]] as const) rock(big[1]!, [x, y - 0.9, -5.0], [0.75, 1.1, 0.4], [0, 0.4 * x, 0], 0.5);
  rock(tall, [-1.9, 4.35, -4.7], [1.25, 0.95, 0.9], [0.1, 0.5, 0.06]);
  rock(big[1]!, [1.55, 4.2, -4.45], [1.25, 1.05, 0.85], [0.06, 1.35, -0.12]);
  rock(small[6]!, [0.0, 4.02, -3.95], [0.9, 0.55, 0.7], [0, 0.2, 0.03]);
  rock(round, [4.5, 3.75, -4.7], [1.35, 0.9, 1.1], [0.05, -0.4, 0.05]);
  rock(big[4]!, [-4.6, 3.5, -4.9], 1.35, [0, 1.2, 0.1]);
  // On the left a leaning rock keeps the light off, and catches the lantern instead.
  rock(big[3]!, [-3.95, -0.35, -3.25], [1.35, 1.75, 1.3], [0, 0.5, 0.05], 0.95);
  rock(big[0]!, [-6.0, -0.3, -2.6], 1.15, [0, 0.9, 0]);
  rock(round, [6.0, -0.3, -3.5], 1.15, [0, 2.2, 0]);
  rock(big[2]!, [4.85, -0.25, -2.75], 0.75, [0, 0.5, 0]);
  rock(small[1]!, [-2.75, -0.08, -2.95], 0.75, [0, 0.7, 0]);
  rock(small[3]!, [-3.6, -0.08, -2.1], 0.7, [0, 2.1, 0]);
  rock(small[2]!, [3.95, -0.1, -2.05], 0.8, [0, 1.3, 0]);
  rock(knob, [2.45, -0.08, -3.0], 0.6, [0, 1.9, 0]);
  rock(flat, [5.2, -0.06, -1.3], 0.9, [0, 0.4, 0]);
  // Half-buried slabs in the foreground and down both sides, clear of the board's middle.
  rock(small[4]!, [-5.9, -0.2, 0.6], 1.0, [0, 1.2, 0]);
  rock(small[0]!, [6.2, -0.1, 0.9], 1.1, [0, 0.3, 0]);
  rock(big[5]!, [-7.6, -0.4, 2.3], 0.9, [0, 0.2, 0]);
  rock(small[5]!, [7.6, -0.2, 3.0], 1.0, [0, 2.6, 0]);
  rock(flat, [-2.75, -0.12, 3.3], 0.95, [0, 0.35, 0]);
  rock(small[1]!, [3.3, -0.2, 3.1], 0.85, [0, 2.4, 0]);

  const blocks: BufferGeometry[] = [];
  const put = (...a: Parameters<typeof block>) => {
    const shape = block(...a);
    blocks.push(shape);
    solid.push(shape);
  };
  // The arch: wedge stones in a ring.
  const wedges = 11;
  for (let i = 0; i < wedges; i++) {
    const angle = Math.PI * ((i + 0.5) / wedges);
    const thick = between(0.6, 0.78);
    const out = HALF + thick / 2;
    put([Math.cos(angle) * out, SPRING + Math.sin(angle) * out, BACK + between(-0.05, 0.05)], [thick, ((Math.PI * out) / wedges) * 1.02, 1.3], [0, 0, angle]);
  }
  // Large courses either side, broken off unevenly at the top, more of them on the right.
  for (const side of [-1, 1]) {
    let y = -0.12;
    for (let row = 0; y < (side > 0 ? 4 : 3.2); row++) {
      const high = [0.62, 0.92, 0.74, 1.0, 0.8, 0.7][row]!;
      let x = HALF + between(-0.05, 0.05);
      const end = HALF + (side > 0 ? 3.1 - row * 0.32 : 1.3 - row * 0.12);
      while (x < end) {
        const wide = Math.min(between(0.8, 1.9), Math.max(0.5, end - x + 0.3));
        const clear = y + high > SPRING ? Math.max(0, Math.sqrt(Math.max(0, (HALF + 0.62) ** 2 - (y + high * 0.4 - SPRING) ** 2)) - HALF) : 0;
        if (x + wide * 0.4 > HALF + clear) put([side * (x + wide / 2), y + high / 2, BACK + between(-0.07, 0.07)], [wide * 1.0, high * 1.0, 1.2], [0, between(-0.015, 0.015), between(-0.008, 0.008)]);
        x += wide;
      }
      y += high;
    }
  }
  // A plain layer of masonry just behind, which shows wherever a facing stone has fallen out.
  // It has its own random numbers and carries no plants, so it changes nothing else in the picture.
  const usual = random;
  random = seeded(77);
  for (const side of [-1, 1]) {
    for (let row = 0; row < 5; row++) {
      const y = 0.4 + row * 0.86;
      const above = y - 0.45 - SPRING;
      const from = above > 0 ? Math.sqrt(Math.max(0, (HALF + 0.35) ** 2 - above ** 2)) : HALF + 0.02;
      const end = side > 0 ? 4.9 : 3.7;
      for (let x = from; x < end; x += 1.05) blocks.push(block([side * (x + 0.55), y, BACK - 0.32], [1.12, 0.9, 0.9], [0, 0, between(-0.01, 0.01)], between(0.5, 0.65), 0.6));
    }
  }
  random = usual;
  // Two worn steps up to the opening.
  for (let i = 0; i < 2; i++) {
    let x = -2.5 + i * 0.3;
    while (x < 2.4 - i * 0.3) {
      const wide = between(1.1, 2);
      put([x + wide / 2, 0.02 + i * 0.17, -3.05 - i * 0.55], [wide, 0.34, 1.0], [0, between(-0.03, 0.03), between(-0.012, 0.012)], between(0.95, 1.1), 1.4);
      x += wide;
    }
  }
  // Paving: one stone to a square, light and dark by turns.
  for (let i = PAVED.left; i < PAVED.right; i++) {
    for (let j = PAVED.far; j < PAVED.near; j++) {
      const [x, z] = [(i + 0.5) * SQUARE, (j + 0.5) * SQUARE];
      put([x + between(-0.015, 0.015), groundHeight(x, z) - 0.06 + between(-0.02, 0.012), z + between(-0.015, 0.015)], [SQUARE * between(0.95, 0.985), 0.26, SQUARE * between(0.95, 0.985)],
        [between(-0.014, 0.014), between(-0.02, 0.02), between(-0.014, 0.014)], (i + j) % 2 ? between(0.95, 1.08) : between(0.24, 0.3), 1.5);
    }
  }
  // A broken column, fluted.
  const flutes = (turn: number) => -0.016 * Math.abs(Math.sin(turn * Math.PI * 16)) ** 0.6;
  const shaft = loft([{ y: 0.32, wide: 0.17, deep: 0.17 }, { y: 1.1, wide: 0.16, deep: 0.16 }, { y: 1.95, wide: 0.15, deep: 0.15 }],
    { around: 192, up: 20, capped: true, push: flutes, move: (p, turn, along) => { if (along > 0.97) p.y += 0.09 * Math.sin(turn * 9) + 0.05 * Math.sin(turn * 23); } });
  const foot = loft([{ y: 0, wide: 0.29, deep: 0.29 }, { y: 0.1, wide: 0.29, deep: 0.29 }, { y: 0.14, wide: 0.23, deep: 0.23 }, { y: 0.24, wide: 0.23, deep: 0.23 }, { y: 0.33, wide: 0.175, deep: 0.175 }], { around: 64, up: 30 });
  for (const shape of [shaft, foot]) {
    shape.deleteAttribute('uv');
    blocks.push(toned(shape.translate(2.95, 0.05, -2.62), 1.15));
  }

  // Nearest first, so that whatever is hidden behind costs nothing.
  const show = (shape: BufferGeometry, material: MeshLambertNodeMaterial, order = 3) => {
    const mesh = new Mesh(shape, material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.renderOrder = order;
    group.add(mesh);
  };
  for (const { scan, shapes } of piles.values()) show(mergeGeometries(shapes)!, scanned(scan.color, scan.bumps), /cliff|face|drone/.test(scan.name) ? 5 : 3);
  show(mergeGeometries(blocks)!, dressed(scans.stone), 1);

  // Nothing at all inside. This is what the figure stands out against.
  const nothing = new Mesh(new PlaneGeometry(6, 4.6).translate(0, 2.2, BACK - 0.7), inked(new MeshBasicNodeMaterial({ color: 0x000000, fog: false }), 0));
  nothing.renderOrder = 2;
  group.add(nothing);

  // Plants.
  const outline = mergeGeometries(solid.map((shape) => new BufferGeometry().setIndex(shape.getIndex()).setAttribute('position', shape.getAttribute('position'))))!;
  const search = new MeshBVH(outline);
  const ray = new Ray();
  const hit = (from: Vector3, way: Vector3, far: number) => {
    const first = search.raycastFirst(ray.set(from, way), FrontSide, 0, far);
    return first && { point: first.point, normal: first.face!.normal };
  };
  const down = new Vector3(0, -1, 0);
  const UP = new Vector3(0, 1, 0);
  const plant = (shape: BufferGeometry, material: MeshLambertNodeMaterial, places: Matrix4[], shadows = true) => {
    if (!places.length) return;
    const mesh = new InstancedMesh(shape, material, places.length);
    places.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    group.add(mesh);
  };
  const stand = new Object3D();
  const standing = (point: Vector3, size: number, lean = 0.2): Matrix4 => {
    stand.position.copy(point);
    stand.rotation.set(between(-lean, lean), random() * Math.PI * 2, between(-lean, lean));
    stand.scale.setScalar(size);
    stand.updateMatrix();
    return stand.matrix.clone();
  };
  const spread = (scansOf: Scan[], tint: Three, bend: number, spots: { at: Vector3; size: number }[], shadows = true) => {
    const material = leafy(scansOf[0]!.color, scansOf[0]!.bumps, tint, bend);
    const share = scansOf.map(() => [] as Matrix4[]);
    for (const { at, size } of spots) share[Math.floor(random() * scansOf.length)]!.push(standing(at, size));
    scansOf.forEach((scan, i) => plant(scan.shape, material, share[i]!, shadows));
  };
  const floor = (x: number, z: number) => new Vector3(x, groundHeight(x, z) - 0.02, z);
  /** Places on top of the rocks, wherever something level enough is under the point. */
  const ledges = (count: number, box: [number, number, number, number], steep = 0.55) => {
    const found: Vector3[] = [];
    for (let i = 0; i < count; i++) {
      const spot = hit(new Vector3(between(box[0], box[1]), 9, between(box[2], box[3])), down, 9.5);
      if (spot && spot.normal.y > steep && spot.point.y > 0.3) found.push(spot.point.clone());
    }
    return found;
  };

  const tufts = of.grass_medium_01.filter((s) => /large|mid|small/.test(s.name));
  const stems = of.grass_medium_01.filter((s) => /tall/.test(s.name));
  const grassy: { at: Vector3; size: number }[] = [];
  // In the joints of the paving, thicker toward its edges.
  for (let i = 0; i < 900; i++) {
    const along = random() < 0.5;
    const line = Math.round(between(along ? PAVED.far : PAVED.left, along ? PAVED.near : PAVED.right)) * SQUARE;
    const other = along ? between(PAVED.left, PAVED.right) * SQUARE : between(PAVED.far, PAVED.near) * SQUARE;
    const [x, z] = along ? [other, line] : [line, other];
    const edge = Math.max(Math.abs(x) / 6, Math.abs(z - 0.75) / 3.8);
    if (random() < 0.12 + 0.88 * edge ** 1.6) grassy.push({ at: floor(x + between(-0.03, 0.03), z + between(-0.03, 0.03)), size: between(0.6, 1.15) });
  }
  // A thick fringe round the outside and along the foot of the rocks.
  for (let i = 0; i < 1300; i++) {
    const [x, z] = [between(-9, 9), between(-3.4, 5.6)];
    if (onPaving(x, z, -0.08) || (Math.abs(x) < 2.6 && z < 0)) continue;
    grassy.push({ at: floor(x, z), size: between(1.0, 1.9) });
  }
  // Tall grass and weeds in the two near corners, dark against the paving, which frame the picture.
  const frame: { at: Vector3; size: number }[] = [];
  for (let i = 0; i < 1100; i++) {
    const side = random() < 0.5 ? -1 : 1;
    const [x, z] = [side * between(1.4, 6), between(2.7, 4.8)];
    if (random() < (Math.abs(x) - 1.3) / 2 + (z - 3.6) * 0.5) frame.push({ at: floor(x, z), size: between(1.5, 2.5) });
  }
  const onTop = ledges(420, [-9, 9, -7, -2]);
  onTop.slice(0, 200).forEach((at) => grassy.push({ at, size: between(0.8, 1.5) }));
  spread(tufts, [3.6, 4.4, 1.3], 0.06, [...grassy, ...frame], false);
  spread(stems, [4.4, 4.6, 1.6], 0.1, frame.filter(() => random() < 0.6), false);
  spread(stems, [4.4, 4.6, 1.6], 0.1, grassy.filter(() => random() < 0.25).map(({ at }) => ({ at, size: between(1.1, 1.9) })), false);

  const near = (x: number, z: number, wide: number, count: number, low: number, high: number) =>
    Array.from({ length: count }, () => ({ at: floor(x + between(-wide, wide), z + between(-wide, wide) * 0.5), size: between(low, high) }));
  spread(of.fern_02, [2.2, 3, 0.9], 0.04, [
    ...near(-3.0, -2.3, 0.4, 3, 0.7, 1.0), ...near(3.6, -2.35, 0.4, 3, 0.6, 0.9), ...near(-5.0, -1.1, 0.6, 4, 0.8, 1.2), ...near(5.6, -0.5, 0.5, 4, 0.8, 1.1),
    ...near(-4.4, 4.9, 1.2, 5, 0.8, 1.2), ...near(4.9, 4.9, 1.2, 5, 0.8, 1.2), ...onTop.slice(200, 222).map((at) => ({ at, size: between(0.6, 1.1) })),
  ]);
  spread(of.nettle_plant.filter((s) => !/small_b/.test(s.name)), [2.5, 3.2, 1], 0.07, [
    ...near(-3.3, -1.75, 0.5, 12, 2, 3.4), ...near(3.5, -1.9, 0.5, 10, 1.8, 3), ...near(-6.4, 1.6, 0.6, 14, 2, 3.5), ...near(6.6, 2.0, 0.6, 14, 2, 3.5), ...onTop.slice(222, 250).map((at) => ({ at, size: between(1.6, 3) })),
  ]);
  spread(of.weed_plant_02, [2.3, 2.9, 0.9], 0.03, [
    ...near(-2.45, -2.45, 0.3, 5, 1, 1.5), ...near(2.3, -2.5, 0.25, 4, 0.8, 1.3), ...near(-5.6, 2.2, 0.8, 8, 1, 1.8), ...near(5.9, 1.2, 0.6, 8, 1, 1.8), ...near(0.2, 4.7, 3, 12, 0.9, 1.5),
  ]);
  spread(of.shrub_04, [2.8, 3.2, 1.2], 0.05, onTop.slice(250, 330).map((at) => ({ at, size: between(1.3, 2.4) })));

  // Ivy: strands that creep down over whatever they are laid on, and hang free where there is nothing.
  const leaves: Matrix4[] = [];
  const stalks: BufferGeometry[] = [];
  const facing = new Vector3(0, 0, 1);
  const inward = new Vector3(0, 0, -1);
  const strand = (x: number, top: number, long: number, thick: number) => {
    let [side, z] = [x, -2];
    const path: { p: Vector3; n: Vector3 }[] = [];
    const lean = between(-0.35, 0.35);
    const phase = random() * 9;
    for (let s = 0; s < long; s += 0.045) {
      const y = top - s;
      if (y < 0.1) break;
      side += 0.045 * (lean + 0.7 * Math.sin(s * 3.1 + phase) + 0.4 * Math.sin(s * 7.7 + phase * 2));
      const spot = hit(new Vector3(side, y, -1.2), inward, 4.2);
      const reach = spot ? spot.point.z : z;
      z = path.length ? z + Math.min(0.09, Math.max(-0.05, reach - z)) : reach;
      const n = spot && Math.abs(spot.point.z - z) < 0.12 ? spot.normal.clone() : facing.clone();
      path.push({ p: new Vector3(side, y, z).addScaledVector(n, 0.012), n });
    }
    path.forEach(({ p, n }, i) => {
      const thin = 1 - 0.5 * (i / path.length);
      for (let k = 0; k < thick; k++) {
        if (random() < 0.25) continue;
        const across = new Vector3().crossVectors(n, UP).normalize();
        stand.position.copy(p).addScaledVector(across, between(-0.09, 0.09) * thin).addScaledVector(n, between(0.005, 0.05));
        stand.up.copy(UP);
        stand.lookAt(stand.position.clone().add(n).add(new Vector3(between(-0.5, 0.5), between(0, 0.7), between(-0.2, 0.3))));
        stand.rotateZ(Math.PI + between(-0.9, 0.9));
        stand.scale.setScalar(between(0.05, 0.095) * thin);
        stand.updateMatrix();
        leaves.push(stand.matrix.clone());
      }
    });
    if (path.length > 4) {
      const stalk = loft(path.map(({ p }) => ({ y: p.y, wide: 0.006, deep: 0.006, x: p.x, z: p.z })), { around: 5, up: path.length });
      stalks.push(stalk);
    }
  };
  for (let i = 0; i < 13; i++) strand(between(-3.4, -1.75), between(3.4, 4.5), between(1.2, 3.2), 3);
  for (let i = 0; i < 9; i++) strand(between(1.9, 4.6), between(3.7, 4.4), between(0.7, 1.9), 3);
  for (let i = 0; i < 9; i++) strand((i % 2 ? 1 : -1) * between(0.55, 1.6), between(4.0, 4.5), between(0.5, 1.15), 2);
  for (let i = 0; i < 10; i++) strand(between(-7, -3.6), between(3, 5.5), between(0.8, 2.4), 3);
  const green = new MeshLambertNodeMaterial({ side: DoubleSide });
  const own = float(instanceIndex);
  green.colorNode = mix(vec3(0.09, 0.19, 0.025), vec3(0.27, 0.42, 0.06), sin(own.mul(12.9898)).mul(0.5).add(0.5)).mul(positionLocal.x.abs().mul(0).add(1));
  plant(ivyLeaf(), inked(green, 0.5), leaves);
  const bark = new MeshLambertNodeMaterial();
  bark.colorNode = vec3(0.06, 0.045, 0.035);
  show(mergeGeometries(stalks)!, inked(bark, 0.5));
  return group;
}
