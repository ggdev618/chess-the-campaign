// Weapons and shields for each kind of person, in the colours of each army, as they were about the year 1350.
import type { Role } from 'chessops/types';
import {
  BufferGeometry, CatmullRomCurve3, CylinderGeometry, Float32BufferAttribute, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type Material, type Mesh, type Object3D,
} from 'three/webgpu';
import { attribute, mix, smoothstep, vec3 } from 'three/tsl';
import { blotch, cloth, steel } from './material.ts';
import { badge } from './person.ts';
import { loft, near, type Ring } from './shape.ts';

type Three = [number, number, number];
export type Add = (to: Object3D, shape: BufferGeometry, material: Material, x?: number, y?: number, z?: number) => Mesh;
const ring = (y: number, wide: number, deep = wide, z = 0, x = 0): Ring => ({ y, wide, deep, z, x });

/** The colours of Arden and of Carrow. */
export const COLORS: Record<'arden' | 'carrow', { main: Three; second: Three }> = {
  arden: { main: [0.088, 0.012, 0.034], second: [0.62, 0.53, 0.37] },
  carrow: { main: [0.036, 0.035, 0.037], second: [0.3, 0.042, 0.016] },
};
function wardrobe(black: boolean) {
  const { main, second } = COLORS[black ? 'carrow' : 'arden'];
  /** A shield: linen glued over wood and painted, and chipped by now. */
  const painted = cloth(main, { worn: 0.3 });
  const at = attribute<'vec2'>('uv', 'vec2');
  const chips = smoothstep(0.62, 0.68, blotch(26, 4));
  painted.colorNode = mix(mix(vec3(...main), vec3(...second), badge(black, at.x, at.y, 1.5)), vec3(0.16, 0.1, 0.055), chips.mul(0.85)).mul(blotch(5, 3).mul(0.2).add(1));
  painted.roughness = 0.6;
  return {
    color: main,
    plate: black ? steel({ tint: [0.36, 0.35, 0.35], dents: 0.7, rough: 0.42 }) : steel({ tint: [0.6, 0.6, 0.59], dents: 0.5, rough: 0.32 }),
    dark: steel({ tint: black ? [0.2, 0.19, 0.19] : [0.36, 0.36, 0.36], dents: 0.8, rough: 0.5 }),
    trim: black ? steel({ tint: [0.8, 0.5, 0.2], dents: 0.3, rough: 0.36 }) : steel({ tint: [0.94, 0.62, 0.24], dents: 0.25, rough: 0.28 }),
    cloth: cloth(main, { worn: 0.3 }), second: cloth(second, { worn: 0.3 }), painted,
    leather: cloth(black ? [0.05, 0.032, 0.022] : [0.085, 0.043, 0.021], { worn: 0.6 }),
    wood: cloth(black ? [0.12, 0.078, 0.05] : [0.25, 0.165, 0.09], { worn: 0.5 }),
    pole: cloth(black ? [0.16, 0.11, 0.07] : [0.34, 0.235, 0.14], { worn: 0.5 }),
    void: cloth([0.002, 0.002, 0.004], { worn: 0 }),
  };
}
export type Wardrobe = ReturnType<typeof wardrobe>;
const made: Partial<Record<'arden' | 'carrow', Wardrobe>> = {};
/** Shared by a whole army, so the computer only has to learn each surface once. */
export const clothesOf = (black: boolean): Wardrobe => (made[black ? 'carrow' : 'arden'] ??= wardrobe(black));

/** The iron hat of a foot soldier. Origin at the top of the neck. */
export function kettle(head: Object3D, w: Wardrobe, add: Add): void {
  add(head, loft([ring(0.275, 0.004), ring(0.27, 0.035, 0.04), ring(0.245, 0.078, 0.09), ring(0.2, 0.106, 0.124), ring(0.15, 0.116, 0.136), ring(0.142, 0.13, 0.15), ring(0.126, 0.185, 0.208), ring(0.115, 0.196, 0.219), ring(0.11, 0.19, 0.213), ring(0.128, 0.115, 0.135)],
    { around: 64, up: 46, push: (turn) => 0.007 * (near(turn, 0, 0.04) + near(turn, 0.5, 0.04)) }), w.plate);
  add(head, new TorusGeometry(0.193, 0.004, 6, 56).rotateX(Math.PI / 2).scale(1, 1, 1.11), w.dark, 0, 0.114);
}

/** Two edges, and a groove down the middle. */
function blade(long: number, wide: number): BufferGeometry {
  return loft([ring(0, wide, 0.006), ring(long * 0.1, wide * 0.98, 0.0055), ring(long * 0.7, wide * 0.72, 0.0045), ring(long * 0.93, wide * 0.5, 0.0035), ring(long, 0.0006, 0.0006)],
    { around: 24, up: 40, square: 1.05, push: (turn, along) => -0.0022 * (near(turn, 0, 0.05) + near(turn, 0.5, 0.05)) * (along < 0.72 ? 1 : 0) });
}

/** A crook is turned so that it can be seen from the front and from the side. */
const CROOK = 1.05;
/** Origin where the right hand holds it, pointing up. */
export function weapon(role: Role, hand: Object3D, w: Wardrobe, add: Add): void {
  if (role === 'pawn') {
    // A plain ash spear with a leaf-shaped head and a ridge down each face.
    add(hand, new CylinderGeometry(0.0125, 0.0145, 2.25, 14), w.pole, 0, -0.08);
    add(hand, loft([ring(0, 0.018), ring(0.05, 0.016), ring(0.11, 0.013)], { around: 14 }), w.dark, 0, 1.0);
    add(hand, loft([ring(0, 0.01, 0.009), ring(0.03, 0.02, 0.009), ring(0.08, 0.036, 0.008), ring(0.15, 0.028, 0.007), ring(0.24, 0.012, 0.005), ring(0.3, 0.0006, 0.0006)], { around: 24, up: 36, square: 1.05 }), w.plate, 0, 1.1);
    for (const y of [0.98, 0.94]) add(hand, new TorusGeometry(0.0145, 0.003, 6, 14).rotateX(Math.PI / 2), w.leather, 0, y);
    return;
  }
  if (role === 'bishop') {
    // A crozier: a shepherd's crook of gilded metal on a long staff.
    add(hand, new CylinderGeometry(0.0125, 0.0145, 1.94, 16), w.wood, 0, -0.2);
    add(hand, loft([ring(0, 0.014), ring(0.012, 0.024), ring(0.03, 0.017), ring(0.05, 0.031), ring(0.075, 0.034), ring(0.1, 0.03), ring(0.12, 0.016), ring(0.14, 0.02), ring(0.155, 0.012)], { around: 24 }), w.trim, 0, 0.74);
    const curl: Vector3[] = [new Vector3(0, 0.88, 0), new Vector3(0, 0.96, 0)];
    for (let i = 0; i <= 26; i++) {
      const turn = (i / 26) * Math.PI * 2 * 1.45;
      const out = 0.088 * (1 - i / 34);
      curl.push(new Vector3(0, 1.045 + Math.sin(turn) * out, 0.088 - Math.cos(turn) * out));
    }
    add(hand, new TubeGeometry(new CatmullRomCurve3(curl), 120, 0.0115, 12).rotateY(CROOK), w.trim);
    // Small leaves along the back of the crook.
    for (let i = 0; i < 9; i++) {
      const turn = (i / 8) * Math.PI * 1.1 + 0.1;
      const out = 0.1 * (1 - (turn / (Math.PI * 2 * 1.45)) * 0.76);
      add(hand, new SphereGeometry(0.009, 10, 8).scale(0.8, 1.3, 0.8).translate(0, 1.045 + Math.sin(turn) * out, 0.088 - Math.cos(turn) * out).rotateY(CROOK), w.trim);
    }
    return;
  }
  if (role === 'rook') {
    // A mace with seven flanges.
    add(hand, new CylinderGeometry(0.013, 0.015, 0.74, 16), w.wood, 0, 0.2);
    for (let i = 0; i < 6; i++) add(hand, new TorusGeometry(0.0155, 0.0024, 6, 16).rotateX(Math.PI / 2 + 0.12), w.leather, 0, -0.08 + i * 0.03);
    add(hand, loft([ring(0.5, 0.018), ring(0.52, 0.026), ring(0.62, 0.026), ring(0.66, 0.018), ring(0.7, 0.003)], { around: 20 }), w.dark);
    for (let i = 0; i < 7; i++) add(hand, loft([ring(0, 0.0035, 0.004), ring(0.03, 0.0035, 0.024), ring(0.06, 0.0045, 0.036), ring(0.1, 0.0035, 0.02), ring(0.13, 0.002, 0.003)], { around: 12, up: 16 }).translate(0, 0, 0.03).rotateY((i / 7) * Math.PI * 2), w.plate, 0, 0.51);
    return;
  }
  const great = role === 'king';
  const long = great ? 0.94 : role === 'queen' ? 0.7 : 0.82;
  const guard = great ? w.trim : role === 'queen' ? w.trim : w.dark;
  add(hand, blade(long, role === 'queen' ? 0.023 : 0.028), w.plate, 0, 0.085);
  // A plain cross-piece, and a round pommel like a wheel.
  const across = great ? 0.125 : 0.1;
  add(hand, new TubeGeometry(new CatmullRomCurve3([-1, -0.5, 0, 0.5, 1].map((x) => new Vector3(x * across, 0.07 + 0.012 * x * x, 0))), 24, 0.0088, 10), guard);
  for (const side of [-1, 1]) add(hand, new SphereGeometry(0.0115, 12, 10), guard, side * across, 0.082);
  const low = great ? -0.13 : 0;
  add(hand, new CylinderGeometry(0.0135, 0.0125, great ? 0.24 : 0.14, 14), w.leather, 0, low / 2);
  const pommel = low - (great ? 0.07 : 0.09);
  add(hand, new CylinderGeometry(0.026, 0.026, 0.016, 24).rotateX(Math.PI / 2), guard, 0, pommel);
  add(hand, new CylinderGeometry(0.016, 0.016, 0.026, 20).rotateX(Math.PI / 2), guard, 0, pommel);
}

/** Faces +z. Origin where the left hand holds it. A knight's has three sides, and a rook's is as tall as their chest. */
export function shield(role: 'knight' | 'rook', to: Object3D, w: Wardrobe, add: Add): void {
  const tower = role === 'rook';
  const [tall, half, bend] = tower ? [1.14, 0.29, 0.1] : [0.74, 0.27, 0.085];
  /** Half the width, from the top (0) to the bottom (1). */
  const wide = (v: number) => (tower ? half * (1 - 0.1 * v ** 3) : half * Math.sqrt(Math.max(0, 1 - Math.max(0, (v - 0.16) / 0.84) ** 1.9)));
  const at = (u: number, v: number, out = 0) => new Vector3(u * wide(v), tall * ((tower ? 0.34 : 0.4) - v) + (tower ? 0.03 * (1 - u * u) * (1 - v) : 0), 0.07 - bend * u * u + (tower ? 0.03 * near(u, 0, 0.16) : 0) + out);
  const middle = tall * ((tower ? 0.34 : 0.4) - (tower ? 0.4 : 0.36));
  const face = (out: number): BufferGeometry => {
    const [across, down] = [28, 34];
    const [points, uvs, index]: [number[], number[], number[]] = [[], [], []];
    for (let j = 0; j <= down; j++) {
      for (let i = 0; i <= across; i++) {
        const p = at((i / across) * 2 - 1, j / down, out);
        points.push(...p.toArray());
        // Metres from the middle of what is painted on it.
        uvs.push(p.x, p.y - middle);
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
  add(to, face(-0.014), w.wood);
  const edge: Vector3[] = [];
  for (let i = 0; i <= 10; i++) edge.push(at((i / 10) * 2 - 1, 0, -0.007));
  for (let i = 1; i <= 14; i++) edge.push(at(1, (i / 14) * (tower ? 1 : 0.995), -0.007));
  if (tower) for (let i = 1; i <= 8; i++) edge.push(at(1 - i / 4, 1, -0.007));
  for (let i = 13; i >= 1; i--) edge.push(at(-1, (i / 14) * (tower ? 1 : 0.995), -0.007));
  // Bound with rawhide, or with iron.
  add(to, new TubeGeometry(new CatmullRomCurve3(edge, true, 'catmullrom', 0.2), 150, 0.0095, 8, true), tower ? w.dark : w.leather);
  if (tower) for (const [u, v] of [[-0.86, 0.06], [0.86, 0.06], [-0.86, 0.5], [0.86, 0.5], [-0.86, 0.94], [0.86, 0.94]] as const) add(to, new SphereGeometry(0.011, 12, 8).scale(1, 1, 0.6), w.dark, ...at(u, v, 0.002).toArray());
}
