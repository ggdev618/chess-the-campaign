// What tells people apart: helmets, weapons and shields for each kind of soldier, in the colours of each army.
import type { Role } from 'chessops/types';
import {
  BoxGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, OctahedronGeometry, SphereGeometry, TorusGeometry, TubeGeometry,
  CatmullRomCurve3, Vector3, type Material, type Mesh, type Object3D,
} from 'three/webgpu';
import { cloth, mail, steel } from './material.ts';
import { loft, near, type Ring } from './shape.ts';

type Three = [number, number, number];
export type Add = (to: Object3D, shape: BufferGeometry, material: Material, x?: number, y?: number, z?: number) => Mesh;
const ring = (y: number, wide: number, deep = wide, z = 0, x = 0): Ring => ({ y, wide, deep, z, x });

function wardrobe(black: boolean) {
  // Ash for Carrow. It can't be mistaken for purple by moonlight or by lamplight.
  const color: Three = black ? [0.2, 0.19, 0.18] : [0.2, 0.015, 0.1];
  return {
    color,
    plate: black ? steel({ shine: 0.95, tint: [0.36, 0.34, 0.39], dents: 0.7 }) : steel({ dents: 0.3, shine: 1.4 }),
    dark: black ? steel({ shine: 0.3, tint: [0.3, 0.28, 0.32], dents: 0.7 }) : steel({ shine: 0.45, tint: [0.62, 0.64, 0.7], dents: 0.3 }),
    trim: black ? steel({ shine: 0.7, tint: [0.62, 0.34, 0.2], dents: 0.4 }) : steel({ shine: 1.5, tint: [1, 0.68, 0.3], dents: 0.3 }),
    mail: mail([46, 20]),
    // Bluer than the cape, because a lamp turns purple red.
    cloth: cloth(black ? color : [0.15, 0.02, 0.17], { worn: 0.35 }),
    cowl: cloth(black ? [0.03, 0.028, 0.03] : [0.11, 0.012, 0.075], { worn: 0.4 }),
    padding: cloth(black ? [0.02, 0.018, 0.02] : [0.05, 0.05, 0.065], { worn: 0.5 }),
    painted: cloth(black ? [0.085, 0.08, 0.08] : [0.13, 0.02, 0.16], { worn: 0.5 }),
    leather: cloth(black ? [0.045, 0.03, 0.026] : [0.2, 0.105, 0.06], { worn: 0.7 }),
    wood: cloth(black ? [0.13, 0.085, 0.06] : [0.46, 0.33, 0.24], { worn: 0.6 }),
    void: cloth([0.002, 0.002, 0.004], { worn: 0 }),
  };
}
export type Wardrobe = ReturnType<typeof wardrobe>;
const made: Partial<Record<'black' | 'silver', Wardrobe>> = {};
/** Shared by a whole army, so the computer only has to learn each surface once. */
export const clothesOf = (black: boolean): Wardrobe => (made[black ? 'black' : 'silver'] ??= wardrobe(black));

/** Goes on top of the plain closed helmet, or replaces it. Origin at the top of the neck. */
export const CLOSED: ReadonlySet<Role> = new Set(['knight', 'queen', 'king']);
export function helmet(role: Role, head: Object3D, w: Wardrobe, add: Add): void {
  const face = (y = 0.17) => add(head, loft([ring(y, 0.095, 0.112, 0.0), ring(0.05, 0.098, 0.12, 0.002), ring(-0.05, 0.07, 0.086)], { around: 32 }), w.void);
  if (CLOSED.has(role)) {
    // A brass band above the eyes.
    add(head, loft([ring(0.142, 0.111, 0.131, 0.008), ring(0.14, 0.117, 0.138, 0.008), ring(0.124, 0.119, 0.14, 0.008), ring(0.122, 0.113, 0.133, 0.008)], { around: 56, up: 8 }), w.trim);
  }
  if (role === 'pawn') {
    // A round hat of iron with a wide brim, over a hood of mail.
    add(head, loft([ring(0.275, 0.004), ring(0.27, 0.035, 0.04), ring(0.245, 0.078, 0.09), ring(0.2, 0.106, 0.124), ring(0.15, 0.116, 0.136), ring(0.142, 0.13, 0.15), ring(0.126, 0.185, 0.208), ring(0.115, 0.196, 0.219), ring(0.11, 0.19, 0.213), ring(0.128, 0.115, 0.135)],
      { around: 64, up: 46, push: (turn) => 0.007 * (near(turn, 0, 0.04) + near(turn, 0.5, 0.04)) }), w.plate);
    add(head, new TorusGeometry(0.193, 0.005, 6, 56).rotateX(Math.PI / 2).scale(1, 1, 1.11), w.trim, 0, 0.114);
    add(head, loft([ring(0.15, 0.108, 0.127, -0.004), ring(0.06, 0.11, 0.128, -0.006), ring(0.0, 0.1, 0.112, -0.004), ring(-0.05, 0.125, 0.125)], { around: 60, up: 26, from: 0.115, to: 0.885 }), w.mail);
    add(head, loft([ring(0.02, 0.092, 0.112, 0.004), ring(-0.02, 0.09, 0.105, 0.002), ring(-0.06, 0.11, 0.12)], { around: 40, up: 12 }), w.mail);
    face();
  } else if (role === 'knight') {
    // A horse's head for a crest, with a mane down the back.
    add(head, loft([ring(0.235, 0.05, 0.075, -0.02), ring(0.29, 0.034, 0.058, -0.024), ring(0.36, 0.028, 0.046, -0.012), ring(0.42, 0.026, 0.04, 0.008), ring(0.445, 0.012, 0.02, 0.014)], { around: 28, up: 26 }), w.trim);
    const muzzle = loft([ring(0, 0.022, 0.03), ring(0.03, 0.028, 0.038), ring(0.08, 0.022, 0.03), ring(0.13, 0.015, 0.018), ring(0.165, 0.017, 0.019), ring(0.18, 0.004, 0.006)], { around: 22, up: 26 });
    add(head, muzzle.rotateX(Math.PI / 2 + 0.55), w.trim, 0, 0.425, -0.012);
    for (const side of [-1, 1]) add(head, new ConeGeometry(0.01, 0.045, 8).rotateZ(-side * 0.2), w.trim, side * 0.015, 0.462, 0.0);
    for (let i = 0; i < 13; i++) {
      const t = i / 12;
      const [y, z] = [0.46 - t * 0.33, -0.022 - Math.sin(t * 2.2) * 0.1];
      add(head, new SphereGeometry(1, 10, 8).scale(0.013, 0.036, 0.034).rotateX(0.7 + t * 0.5), w.cloth, 0.004 * Math.sin(i * 2.4), y, z);
    }
  } else if (role === 'bishop') {
    // A round, heavy cowl like a monk's, open in front, over a plain steel mask.
    add(head, loft([ring(0.278, 0.01, 0.012, -0.03), ring(0.27, 0.05, 0.062, -0.028), ring(0.235, 0.098, 0.12, -0.018), ring(0.16, 0.128, 0.152, -0.004), ring(0.07, 0.13, 0.155, 0.0), ring(-0.01, 0.128, 0.146, -0.002), ring(-0.07, 0.15, 0.15, -0.008)],
      { from: 0.13, to: 0.87, around: 90, up: 50, push: (turn, along) => 0.008 * Math.sin(turn * 40 + along * 8) * along + 0.016 * near(Math.min(turn, 1 - turn), 0.14, 0.022) }), w.cowl);
    add(head, loft([ring(0.262, 0.03, 0.05, 0.03), ring(0.24, 0.1, 0.13, 0.012), ring(0.2, 0.118, 0.15, 0.008)], { from: -0.16, to: 0.16, around: 40, up: 12 }), w.cowl);
    face(0.2);
    add(head, loft([ring(0.19, 0.09, 0.112, 0.004), ring(0.12, 0.098, 0.122, 0.004), ring(0.05, 0.092, 0.122, 0.006), ring(-0.02, 0.06, 0.1, 0.004)], { from: -0.2, to: 0.2, around: 60, up: 34, push: (turn, along) => 0.02 * near(turn, 0, 0.035) * near(along, 0.5, 0.25) }), w.dark);
    for (const side of [-1, 1]) add(head, new BoxGeometry(0.036, 0.01, 0.01), w.void, side * 0.036, 0.122, 0.122).rotation.y = side * 0.34;
  } else if (role === 'rook') {
    // A great flat-topped helm, with a brass cross and two slits.
    add(head, loft([ring(0.262, 0.01), ring(0.262, 0.085, 0.1, 0.004), ring(0.25, 0.105, 0.124, 0.004), ring(0.15, 0.121, 0.143, 0.006), ring(0.142, 0.126, 0.149, 0.006), ring(0.134, 0.122, 0.144, 0.006), ring(0.03, 0.117, 0.146, 0.008), ring(-0.05, 0.1, 0.128, 0.008), ring(-0.056, 0.092, 0.12, 0.008)],
      { around: 64, up: 50, push: (turn) => 0.012 * near(turn, 0, 0.05) }), w.plate);
    const front = (x: number, y: number, wide: number, tall: number, material: Material, out = 0) => add(head, new BoxGeometry(wide, tall, 0.012), material, x, y, 0.158 - Math.abs(x) * 0.42 + out).rotation.set(0, Math.sign(x) * 0.5, 0);
    front(0, 0.1, 0.02, 0.29, w.trim, 0.006);
    for (const side of [-1, 1]) {
      front(side * 0.048, 0.128, 0.078, 0.02, w.trim, 0.003);
      front(side * 0.048, 0.104, 0.062, 0.014, w.void, 0.005);
      for (let i = 0; i < 6; i++) front(side * (0.035 + (i % 3) * 0.018), 0.05 - Math.floor(i / 3) * 0.028, 0.006, 0.012, w.void, 0.002);
    }
  } else if (role === 'queen') {
    // Wings swept back from the temples.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const long = 0.27 - i * 0.03;
        const feather = loft([ring(0, 0.004, 0.012), ring(long * 0.3, 0.005, 0.024), ring(long * 0.75, 0.004, 0.02), ring(long, 0.001, 0.003)], { around: 12, up: 14 });
        add(head, feather.rotateX(-0.28 - i * 0.24).rotateZ(-side * (0.24 - i * 0.02)), w.trim, side * 0.122, 0.13 - i * 0.012, -0.004 - i * 0.012);
      }
      add(head, new SphereGeometry(0.026, 18, 14).scale(0.5, 1, 1), w.trim, side * 0.121, 0.128, 0.004);
    }
  } else {
    // The crown.
    add(head, loft([ring(0.205, 0.108, 0.127, 0.006), ring(0.206, 0.116, 0.136, 0.006), ring(0.165, 0.122, 0.143, 0.007), ring(0.16, 0.128, 0.149, 0.007), ring(0.15, 0.124, 0.145, 0.007)], { around: 72, up: 18 }), w.trim);
    for (let i = 0; i < 10; i++) {
      const angle = (i / 10) * Math.PI * 2;
      const tall = i % 2 ? 0.07 : 0.115;
      add(head, new ConeGeometry(0.017, tall, 4).scale(1, 1, 0.4).rotateY(angle), w.trim, Math.sin(angle) * 0.116, 0.2 + tall / 2, 0.006 + Math.cos(angle) * 0.136);
      add(head, new IcosahedronGeometry(i % 2 ? 0.007 : 0.011, 1), w.trim, Math.sin(angle) * 0.116, 0.205 + tall, 0.006 + Math.cos(angle) * 0.136);
    }
  }
}

function blade(long: number, wide: number): BufferGeometry {
  return loft([ring(0, wide, 0.006), ring(long * 0.1, wide * 0.98, 0.0055), ring(long * 0.7, wide * 0.72, 0.0045), ring(long * 0.93, wide * 0.5, 0.0035), ring(long, 0.0006, 0.0006)], { around: 24, up: 40, square: 1.05 });
}

/** Origin where the right hand holds it, pointing up. A spear is made by the soldier. */
export function weapon(role: Role, hand: Object3D, w: Wardrobe, add: Add): void {
  if (role === 'bishop') {
    add(hand, new CylinderGeometry(0.0135, 0.016, 2.05, 14), w.wood, 0, -0.14);
    add(hand, loft([ring(0, 0.015), ring(0.02, 0.026), ring(0.05, 0.018), ring(0.08, 0.024), ring(0.1, 0.012)], { around: 20 }), w.trim, 0, 0.86);
    add(hand, new TorusGeometry(0.075, 0.011, 10, 40), w.trim, 0, 1.03);
    for (let i = 0; i < 4; i++) add(hand, new ConeGeometry(0.012, 0.05, 6).translate(0, 0.1, 0).rotateZ((i / 4) * Math.PI * 2 + Math.PI / 4), w.trim, 0, 1.03);
    add(hand, new OctahedronGeometry(0.024), w.trim, 0, 1.03);
    return;
  }
  if (role === 'rook') {
    add(hand, new CylinderGeometry(0.014, 0.016, 0.78, 14), w.wood, 0, 0.2);
    add(hand, loft([ring(0.52, 0.02), ring(0.54, 0.034), ring(0.64, 0.034), ring(0.67, 0.022), ring(0.72, 0.004)], { around: 20 }), w.dark);
    for (let i = 0; i < 7; i++) add(hand, new BoxGeometry(0.008, 0.12, 0.05).translate(0, 0, 0.045).rotateY((i / 7) * Math.PI * 2), w.plate, 0, 0.59);
    return;
  }
  const great = role !== 'knight';
  const long = great ? 1.02 : 0.82;
  add(hand, blade(long, great ? 0.034 : 0.029), w.plate, 0, 0.085);
  // The cross-piece, turned up a little at the ends.
  const across = great ? 0.16 : 0.12;
  add(hand, new TubeGeometry(new CatmullRomCurve3([-1, -0.5, 0, 0.5, 1].map((x) => new Vector3(x * across, 0.07 + 0.025 * x * x, 0))), 24, 0.011, 10), w.trim);
  for (const side of [-1, 1]) add(hand, new SphereGeometry(0.016, 12, 10), w.trim, side * across, 0.095);
  add(hand, new CylinderGeometry(0.014, 0.013, great ? 0.27 : 0.15, 12), w.leather, 0, great ? -0.065 : 0);
  add(hand, new SphereGeometry(0.026, 16, 12).scale(1, 1, 0.6), w.trim, 0, great ? -0.215 : -0.095);
}

/** Faces +z. Origin where the left hand holds it. */
export function shield(role: 'knight' | 'rook', to: Object3D, w: Wardrobe, add: Add): void {
  const tower = role === 'rook';
  const [tall, half, bend] = tower ? [1.2, 0.34, 0.13] : [0.86, 0.26, 0.09];
  /** Half the width, from the top (0) to the bottom (1). */
  const wide = (v: number) => (tower ? half * (1 - 0.1 * v) : half * Math.sqrt(Math.max(0, 1 - Math.max(0, (v - 0.22) / 0.78) ** 2.1)));
  const top = (u: number) => (tower ? 0.05 * (1 - u * u) : 0.03 * u * u);
  const at = (u: number, v: number, out = 0) => new Vector3(u * wide(v), tall * ((tower ? 0.32 : 0.42) - v) + top(u) * (1 - v), 0.07 - bend * u * u + out);
  const face = (out: number, squeeze = 1): BufferGeometry => {
    const [across, down] = [18, 30];
    const points: number[] = [];
    const uvs: number[] = [];
    const index: number[] = [];
    for (let j = 0; j <= down; j++) {
      for (let i = 0; i <= across; i++) {
        points.push(...at(((i / across) * 2 - 1) * squeeze, j / down, out).toArray());
        uvs.push(i / across, j / down);
        const k = j * (across + 1) + i;
        if (i < across && j < down) index.push(k, k + across + 1, k + 1, k + 1, k + across + 1, k + across + 2);
      }
    }
    const shape = new BufferGeometry();
    shape.setAttribute('position', new Float32BufferAttribute(points, 3));
    shape.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    shape.setIndex(index);
    shape.computeVertexNormals();
    return shape;
  };
  add(to, face(0), w.painted);
  add(to, face(-0.02), w.leather);
  const edge: Vector3[] = [];
  for (let i = 0; i <= 10; i++) edge.push(at((i / 10) * 2 - 1, 0));
  for (let i = 1; i <= 14; i++) edge.push(at(1, (i / 14) * (tower ? 1 : 0.995)));
  if (tower) for (let i = 1; i <= 8; i++) edge.push(at(1 - i / 4, 1));
  for (let i = 13; i >= 1; i--) edge.push(at(-1, (i / 14) * (tower ? 1 : 0.995)));
  add(to, new TubeGeometry(new CatmullRomCurve3(edge, true, 'catmullrom', 0.2), 150, 0.012, 8, true), w.trim);
  // A bar down the middle and one across, and a boss where they meet.
  const bar = (points: Vector3[]) => add(to, new TubeGeometry(new CatmullRomCurve3(points), 30, 0.013, 6).scale(1, 1, 1), w.trim);
  bar([0, 0.25, 0.5, 0.75, tower ? 1 : 0.97].map((v) => at(0, v, 0.004)));
  bar([-1, -0.5, 0, 0.5, 1].map((u) => at(u, 0.36, 0.004)));
  add(to, new SphereGeometry(tower ? 0.075 : 0.05, 24, 16).scale(1, 1, 0.6), w.plate, ...at(0, 0.36, 0.008).toArray());
}
