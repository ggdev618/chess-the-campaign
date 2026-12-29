// The two palaces, one at each end of the valley: a great court, a gateway between towers, and tall windows with light in
// them. Arden's is pale stone, violet and gold. Carrow's is black, narrower and taller, with bronze and open fires.
import {
  BoxGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicNodeMaterial, MeshLambertNodeMaterial, Path, PlaneGeometry, Shape, ShapeGeometry, SphereGeometry,
  type BufferGeometry, type Material, type Node,
} from 'three/webgpu';
import { abs, atan, color, cos, float, floor, fract, max, mix, mx_noise_float, positionLocal, positionWorld, sin, smoothstep, step, uv, vec2, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fire } from './fire.ts';
import { clothesOf } from './gear.ts';
import { hills, sky } from './land.ts';
import { beat } from './light.ts';
import { cloth, inked, steel } from './material.ts';
import type { Place } from './places.ts';
import type { Scans } from './scans.ts';
import { Setting } from './setting.ts';
import { loft } from './shape.ts';

/** The gateway: how wide on each side of the middle, and where its arch begins. The grating fits it. */
const [HALF, SPRING] = [1.42, 2.2];
/** The face of the wall. */
const FRONT = -3.4;

const LOOKS = {
  arden: {
    mood: 'arden', seed: 1101, tint: [2.3, 2.02, 1.72], dark: 0.3, tall: 1, thin: 1, lit: 0.86, sides: 12,
    glass: ['#ffd98c', '#e8842c'], roof: [0.03, 0.026, 0.06], flag: [0.13, 0.012, 0.085],
  },
  carrow: {
    mood: 'carrow', seed: 1808, tint: [0.4, 0.385, 0.42], dark: 0.45, tall: 1.28, thin: 0.72, lit: 0.6, sides: 4,
    glass: ['#ffb04a', '#c2410c'], roof: [0.018, 0.017, 0.022], flag: [0.075, 0.022, 0.01],
  },
} as const;

/** A tall window with a pointed top, standing on (0, 0). */
function lancet(half: number, tall: number, grow = 0): Shape {
  const w = half + grow;
  const top = tall + grow * 1.4;
  const spring = tall - half * 1.75;
  const shape = new Shape();
  shape.moveTo(-w, -grow);
  shape.lineTo(w, -grow);
  shape.lineTo(w, spring);
  shape.quadraticCurveTo(w, spring + (top - spring) * 0.62, 0, top);
  shape.quadraticCurveTo(-w, spring + (top - spring) * 0.62, -w, spring);
  shape.lineTo(-w, -grow);
  return shape;
}

export function palace(scans: Scans, whose: keyof typeof LOOKS): Place {
  const look = LOOKS[whose];
  const { tall, thin } = look;
  const black = whose === 'carrow';
  const clothes = clothesOf(black);
  /** Three broad steps up to the gateway. */
  const rise = (x: number, z: number) => (Math.abs(x) > 3.3 ? 0 : z < -3.0 ? 0.3 : z < -2.72 ? 0.2 : z < -2.44 ? 0.1 : 0);
  const s = new Setting(scans, look.seed, () => 0, { moss: 0, tint: [...look.tint] });
  const glass: BufferGeometry[] = [];
  const roofs: BufferGeometry[] = [];
  const gold: BufferGeometry[] = [];
  const wall = (x: number, y: number, z: number, size: [number, number, number], turn: [number, number, number] = [0, 0, 0], tone = s.between(0.78, 1), fine = 6) => s.stone([x, y, z], size, turn, tone, 0.35, fine);
  /** Straight courses of stone from left to right, wherever `solid` says there is wall. */
  const courses = (left: number, right: number, high: number, z: number, deep: number, solid: (x: number, y: number, half: number) => boolean = () => true, stone: [number, number] = [0.98, 0.62]) => {
    const [wide, each] = stone;
    for (let row = 0; row * each < high; row++) {
      for (let x = left - (row % 2) * wide * 0.5; x < right; x += wide) {
        const [a, b] = [Math.max(left, x), Math.min(right, x + wide)];
        const y = (row + 0.5) * each;
        if (b - a > 0.08 && solid((a + b) / 2, y, (b - a) / 2)) wall((a + b) / 2, y, z + s.between(-0.012, 0.012), [b - a - 0.012, each - 0.012, deep]);
      }
    }
  };

  /** A window with light behind it, in a carved frame. */
  const window = (x: number, y: number, z: number, half: number, high: number, lit = true) => {
    const frame = lancet(half, high, 0.17);
    frame.holes.push(new Path(lancet(half, high).getPoints(14)));
    s.carved(new ExtrudeGeometry(frame, { depth: 0.2, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2, curveSegments: 14 }).translate(x, y, z), 1.02);
    // A sill, and a thin post up the middle.
    s.carved(new BoxGeometry(half * 2 + 0.55, 0.13, 0.34).translate(x, y - 0.2, z + 0.12), 1.05);
    if (half > 0.3) s.carved(new BoxGeometry(0.07, high * 0.8, 0.1).translate(x, y + high * 0.4, z + 0.08), 0.95);
    if (lit) glass.push(new ShapeGeometry(lancet(half, high), 14).translate(x, y, z + 0.035));
    else s.carved(new ShapeGeometry(lancet(half, high), 14).translate(x, y, z + 0.035), 0.05);
  };
  /** A round or eight-sided tower with a band under the top, teeth, and a roof like a needle. */
  const tower = (x: number, z: number, wide: number, high: number, { around = Math.min(8, look.sides), spire = 3.4, windows = 0, seen = 1 } = {}) => {
    // A square one has sharp corners.
    const sharp = (shape: BufferGeometry) => { if (around > 6) return shape; const flat = shape.toNonIndexed(); flat.computeVertexNormals(); return flat; };
    const drum = (top: number, bottom: number, tall: number) => sharp(new CylinderGeometry(top, bottom, tall, around).rotateY(Math.PI / around));
    s.carved(drum(wide, wide * 1.05, high).translate(x, high / 2, z), 0.86 * seen);
    for (const at of [0.34, 0.67]) s.carved(drum(wide * 1.09, wide * 1.09, 0.16).translate(x, high * at, z), 1 * seen);
    s.carved(drum(wide * 1.3, wide * 1.02, wide * 0.55).translate(x, high + wide * 0.25, z), 0.95 * seen);
    for (let i = 0; i < around; i++) {
      const angle = ((i + 0.5) / around) * Math.PI * 2;
      s.carved(new BoxGeometry(wide * 0.5, wide * 0.5, wide * 0.18).rotateY(angle).translate(x + Math.sin(angle) * wide * 1.16, high + wide * 0.74, z + Math.cos(angle) * wide * 1.16), 1 * seen);
    }
    const roof = wide * spire;
    roofs.push(sharp(new ConeGeometry(wide * (around < 6 ? 1.3 : 1.12), roof, around < 6 ? 4 : around * 2, 6).rotateY(Math.PI / around)).translate(x, high + wide * 0.5 + roof / 2, z));
    gold.push(new SphereGeometry(wide * 0.13, 10, 8).translate(x, high + wide * 0.52 + roof, z), new CylinderGeometry(0.015, 0.03, wide * 1.1, 6).translate(x, high + wide * 1.0 + roof, z));
    for (let i = 0; i < windows; i++) {
      const y = high * (0.42 + (0.46 * i) / Math.max(1, windows - 1));
      glass.push(new ShapeGeometry(lancet(wide * 0.15, wide * 0.85), 6).translate(x + (i % 2 ? 0.16 : -0.16) * wide, y, z + wide * Math.cos(Math.PI / around) * 1.06));
    }
  };
  /** A tall slim column with a carved foot and head. */
  const column = (x: number, z: number, high: number, wide: number) => {
    const ring = (y: number, w: number) => ({ y, wide: w * wide, deep: w * wide });
    s.carved(loft([ring(0, 1.7), ring(0.16, 1.7), ring(0.2, 1.42), ring(0.34, 1.42), ring(0.42, 1.06), ring(high * 0.5, 1.0), ring(high - 0.62, 0.92), ring(high - 0.52, 1.18), ring(high - 0.44, 1.0), ring(high - 0.16, 1.62), ring(high, 1.72)],
      { around: 40, up: 64, push: (turn, along) => (along > 0.09 && along < 0.88 ? -0.09 * wide * Math.abs(Math.sin(turn * Math.PI * 10)) ** 0.7 : 0) }).translate(x, 0, z), 1.02);
    s.carved(new BoxGeometry(wide * 3.7, 0.16, wide * 3.7).translate(x, high + 0.07, z), 1.05);
  };

  // The court: one great stone to a square, light and dark by turns, like the board.
  const SIZE = 1.5;
  s.ground(scans.pebbles, [0.5, 0.5, 0.52], { scale: 0.42, dark: black ? 0.6 : 1 }).position.y = -0.14;
  for (let i = -8; i < 8; i++) for (let j = -2; j < 8; j++) {
    const edge = Math.abs(i + 0.5) > 4 || j > 3;
    s.stone([(i + 0.5) * SIZE, -0.13 + s.between(-0.006, 0.006), (j + 0.5) * SIZE], [SIZE - 0.02, 0.26, SIZE - 0.02], [0, 0, 0], (i + j) % 2 ? s.between(0.92, 1.02) : s.between(0.9, 1) * look.dark, 0.25, edge ? 5 : 8);
  }
  for (const [front, y, half] of [[-2.44, 0.05, 3.3], [-2.72, 0.15, 3.05], [-3.0, 0.25, 2.8]] as const) for (let x = -half; x < half - 0.1; x += half / 2) s.stone([x + half / 4, y - 0.06, front - 0.7], [half / 2 - 0.01, 0.22, 1.4], [0, 0, 0], s.between(0.95, 1.08), 0.3, 8);

  // The front, with the gateway through it.
  const arch = (x: number, y: number, by: number) => {
    const w = Math.abs(x);
    return w < HALF + by && y < SPRING + 0.3 + Math.sqrt(Math.max(0, (HALF + by) ** 2 - w ** 2));
  };
  const [centre, high] = [4.1, 7.1 * tall];
  courses(-centre, centre, high, FRONT - 0.45, 0.9, (x, y, half) => !arch(Math.max(0, Math.abs(x) - half * 0.6), y - 0.35, 0.12));
  // Rings of carved stone round the gateway, one inside the other.
  for (const [i, by] of [0.02, 0.3, 0.58].entries()) {
    const z = FRONT + 0.0 + i * 0.13;
    for (let n = 0; n <= 16; n++) {
      const angle = Math.PI * (n / 16);
      const out = HALF + by + 0.13;
      s.stone([Math.cos(angle) * out, SPRING + 0.3 + Math.sin(angle) * out, z], [0.27, (Math.PI * out) / 16 + 0.02, 0.32], [0, 0, angle], i % 2 ? 0.7 : 1.08, 0.3, 6);
    }
    for (const side of [-1, 1]) {
      s.carved(loft([{ y: 0.3, wide: 0.19, deep: 0.19 }, { y: 0.46, wide: 0.19, deep: 0.19 }, { y: 0.52, wide: 0.12, deep: 0.12 }, { y: SPRING - 0.02, wide: 0.115, deep: 0.115 }, { y: SPRING + 0.1, wide: 0.17, deep: 0.17 }, { y: SPRING + 0.32, wide: 0.2, deep: 0.2 }], { around: 24, up: 40 }).translate(side * (HALF + by + 0.13), 0, z + 0.02), i % 2 ? 0.75 : 1.05);
    }
  }
  // The way in, going back into the dark.
  for (const side of [-1, 1]) for (let z = -4.5; z > -9; z -= 0.92) for (let y = 0.6; y < 4.2; y += 0.6) wall(side * (HALF + 0.42), y, z, [0.6, 0.59, 0.91], [0, 0, 0], s.between(0.5, 0.7), 5);
  wall(0, 4.35, -6.6, [3.8, 0.5, 5], [0, 0, 0], 0.4);
  wall(0, 2.2, -9.2, [3.8, 4.8, 0.6], [0, 0, 0], 0.4);
  for (let z = -4.0; z > -8.9; z -= 0.98) for (const x of [-0.96, 0, 0.96]) s.stone([x, 0.2, z], [0.95, 0.2, 0.96], [0, 0, 0], s.between(0.7, 0.95), 0.4, 6);

  // Above it a round window like a flower, between two tall ones, under a steep gable.
  const rose = 5.55 * (tall > 1 ? 1.13 : 1);
  s.carved(new ExtrudeGeometry(Object.assign(new Shape().absarc(0, 0, 1.12, 0, Math.PI * 2), { holes: [new Path().absarc(0, 0, 0.93, 0, Math.PI * 2)] }), { depth: 0.24, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2, curveSegments: 40 }).translate(0, rose, FRONT), 1.05);
  for (const side of [-1, 1]) {
    window(side * 2.95, 0.95, FRONT, 0.36 * thin, 2.35 * tall);
    window(side * 2.95, 4.2 * (tall > 1 ? 1.12 : 1), FRONT, 0.36 * thin, 1.95 * tall);
  }
  const gable = new Shape();
  gable.moveTo(-centre, 0); gable.lineTo(centre, 0); gable.lineTo(0, 3.4 * tall); gable.lineTo(-centre, 0);
  s.carved(new ExtrudeGeometry(gable, { depth: 0.75, bevelEnabled: false }).translate(0, high, FRONT - 0.82), 0.85);
  for (const side of [-1, 1]) for (let i = 0; i < 9; i++) {
    const along = (i + 0.5) / 9;
    const [x, y] = [side * centre * (1 - along), high + 3.4 * tall * along];
    s.carved(new BoxGeometry(0.62, 0.2, 1).rotateZ(-side * Math.atan2(3.4 * tall, centre)).translate(x, y + 0.08, FRONT - 0.42), 1.05);
    gold.push(new ConeGeometry(0.07, 0.32, 6).translate(x, y + 0.36, FRONT - 0.42));
  }
  for (const [x, y, size] of [[0, 0.55, 1.5], [-1.05, 0.45, 0.95], [1.05, 0.45, 0.95]] as const) window(x, high + y, FRONT - 0.06, 0.22 * size * thin, 0.95 * size * tall);
  s.carved(new BoxGeometry(centre * 2 + 0.3, 0.24, 1.1).translate(0, high, FRONT - 0.36), 1.05);
  s.carved(new BoxGeometry(centre * 2 + 0.2, 0.18, 1.06).translate(0, 4.02 * (tall > 1 ? 1.08 : 1), FRONT - 0.4), 1.02);

  // Two towers beside it, then lower wings with a row of windows, and buttresses between them.
  for (const side of [-1, 1]) {
    tower(side * 4.75, FRONT - 0.35, 0.82, 8.6 * tall, { spire: black ? 6 : 4.4, windows: 3 });
    const wing = 5.5 * tall;
    courses(side > 0 ? 5.4 : -12.6, side > 0 ? 12.6 : -5.4, wing, FRONT - 1.35, 0.8, () => true, [1.3, 0.78]);
    for (let i = 0; i < 4; i++) {
      const x = side * (6.55 + i * 1.75);
      window(x, 1.1, FRONT - 0.95, 0.46 * thin, 3.1 * tall, s.random() < look.lit);
      s.carved(new BoxGeometry(0.34, wing + 0.3, 0.7).translate(x + side * 0.88, (wing + 0.3) / 2, FRONT - 0.85), 0.95);
      roofs.push(new ConeGeometry(0.26, 1.3 * tall, 4).rotateY(Math.PI / 4).translate(x + side * 0.88, wing + 0.3 + 0.65 * tall, FRONT - 0.85));
    }
    s.carved(new BoxGeometry(7.4, 0.2, 1.1).translate(side * 9, wing, FRONT - 1.2), 1.05);
    for (let i = 0; i < 15; i++) s.carved(new BoxGeometry(0.26, 0.4, 0.24).translate(side * (5.6 + i * 0.5), wing + 0.3, FRONT - 0.85), 1);
    // Columns at the sides of the court, clear of everybody.
    for (const z of [3.3, -1.95]) column(side * 6.75, z, 4.7 * tall, 0.27);
  }
  // The rest of it, going up behind.
  for (const [x, z, wide, up, windows] of [[-3.1, -11, 1.35, 13.5, 4], [3.6, -12.5, 1.6, 16.5, 5], [0.2, -17, 2.3, 21, 5], [-8.4, -13, 1.5, 11, 3], [9.2, -14, 1.5, 12.5, 4], [-14, -17, 2, 13.5, 4], [14.8, -19, 2, 15.5, 4], [-6.6, -21, 1.8, 18.5, 4], [7.4, -23, 1.9, 21.5, 4]] as const) {
    tower(x, z, wide * (black ? 0.8 : 1), up * (0.62 + 0.38 * tall), { around: look.sides, spire: black ? 5.4 : 3.7, windows, seen: 0.9 });
  }
  s.carved(new BoxGeometry(26, 8.5 * tall, 3).translate(0, 4.2 * tall, -13), 0.7);
  for (let i = 0; i < 16; i++) if (s.random() < look.lit) glass.push(new ShapeGeometry(lancet(0.24, 1.3), 6).translate(-11.4 + i * 1.5, 6.2 * tall, -11.46));

  const all = s.done();
  const add = (shapes: BufferGeometry[], material: Material, shadows = true) => {
    const mesh = new Mesh(mergeGeometries(shapes.map((shape) => { const one = shape.index ? shape.toNonIndexed() : shape; for (const name of Object.keys(one.attributes)) if (!['position', 'normal', 'uv'].includes(name)) one.deleteAttribute(name); return one; }))!, material);
    mesh.castShadow = mesh.receiveShadow = shadows;
    mesh.renderOrder = 3;
    all.add(mesh);
  };
  add(glass, panes(look.glass), false);
  add([new PlaneGeometry(1.9, 1.9).translate(0, rose, FRONT + 0.05)], flower(look.glass), false);
  add(roofs, slates(look.roof));
  add(gold, black ? clothes.trim : steel({ shine: 1.1, tint: [1, 0.68, 0.3], dents: 0.3 }));

  // Long banners between the windows and on the columns.
  const flag = cloth([...look.flag], { worn: 0.35 });
  const loose = uv().y.oneMinus();
  flag.positionNode = positionLocal.add(vec3(sin(beat.mul(0.9).add(positionLocal.x).add(loose.mul(3))).mul(0.03), 0, sin(beat.mul(1.3).add(positionLocal.x.mul(2)).add(loose.mul(5))).mul(0.045)).mul(loose));
  // A swallow's tail at the bottom, and a border and a crown worked in gold.
  const across = abs(uv().x.sub(0.5));
  flag.maskNode = uv().y.greaterThan(float(0.1).sub(across.mul(0.2)));
  const border = max(step(0.4, across).mul(step(across, 0.45)), step(0.955, uv().y));
  const at = vec2(uv().x.sub(0.5), uv().y.sub(0.66).mul(3.6));
  const crown = step(abs(at.x), 0.25).mul(step(-0.12, at.y)).mul(step(at.y, abs(fract(at.x.mul(4)).sub(0.5)).mul(0.44).add(0.02)));
  flag.colorNode = mix(vec3(...look.flag).mul(mx_noise_float(positionLocal.mul(5)).mul(0.25).add(1)), black ? vec3(0.42, 0.2, 0.09) : vec3(0.62, 0.4, 0.12), max(border, crown).mul(0.85));
  const hang = (x: number, top: number, z: number, wide: number, long: number) => {
    const cloths = new Mesh(new PlaneGeometry(wide, long, 10, 28).translate(x, top - long / 2, z), flag);
    const bar = new Mesh(new CylinderGeometry(0.025, 0.025, wide + 0.2, 8).rotateZ(Math.PI / 2).translate(x, top, z), clothes.trim);
    for (const one of [cloths, bar]) one.castShadow = one.receiveShadow = true;
    all.add(cloths, bar);
  };
  for (const side of [-1, 1]) {
    hang(side * 2.05, 6.75 * tall, FRONT + 0.34, 0.62, 2.35 * tall);
    hang(side * 4.75, 6.1 * tall, FRONT + 0.62, 0.78, 3.5 * tall);
    hang(side * 6.75, 4.25 * tall, 3.3 + 0.36, 0.6, 2.6 * tall);
    hang(side * 6.75, 4.25 * tall, -1.95 + 0.36, 0.6, 2.6 * tall);
  }
  // Fires in iron bowls on either side of the steps.
  for (const x of [-3.75, 3.75]) {
    const z = -2.2;
    const bowl = new Mesh(loft([{ y: 0, wide: 0.3, deep: 0.3 }, { y: 0.08, wide: 0.3, deep: 0.3 }, { y: 0.16, wide: 0.07, deep: 0.07 }, { y: 0.85, wide: 0.06, deep: 0.06 }, { y: 0.95, wide: 0.24, deep: 0.24 }, { y: 1.18, wide: 0.44, deep: 0.44 }, { y: 1.22, wide: 0.46, deep: 0.46 }], { around: 28, up: 50 }).translate(x, 0, z), clothes.dark);
    // The light burns inside it, so it can't cast a shadow of its own.
    bowl.receiveShadow = true;
    all.add(bowl, fire(x, 1.3, z, 0.72));
  }
  all.add(sky(), hills());
  return {
    all: all as Group, mood: look.mood, lantern: [3.75, -2.2], fire: true, back: -1.9, floor: (x, z) => 0.0 + rise(x, z),
    wide: [{ from: [4.5, 1.5, 15.5], at: [0, 4.3, -3], fov: 46 }, { from: [-7, 3.4, 14.5], at: [0.5, 3.9, -4], fov: 46 }],
  };
}

/** Coloured glass in lead, with candles somewhere behind it. */
function panes([bright, deep]: readonly [string, string]): Material {
  const material = new MeshBasicNodeMaterial({ fog: false });
  const at = positionWorld.xy.mul(vec2(5.2, 3.9));
  const lead = max(smoothstep(0.42, 0.47, abs(fract(at.x.add(at.y)).sub(0.5))), smoothstep(0.42, 0.47, abs(fract(at.x.sub(at.y)).sub(0.5))));
  const one = fract(sin(floor(at.x.add(at.y)).mul(12.9).add(floor(at.x.sub(at.y)).mul(78.2))).mul(4375.5));
  const flicker = sin(beat.mul(2.1).add(floor(positionWorld.x))).mul(0.05).add(1);
  // The candles stand low, so the light fades toward the top, and is never quite the same twice.
  const glow = mx_noise_float(positionWorld.mul(vec3(1.3, 0.8, 1.3))).mul(0.5).add(0.62).mul(one.mul(0.5).add(0.65));
  material.colorNode = mix(color(deep).mul(0.45), color(bright), glow.clamp(0, 1)).mul(glow.mul(0.9).add(0.25)).mul(flicker).mul(lead.oneMinus().mul(0.94).add(0.06)) as Node<'vec3'>;
  return inked(material, 0);
}
/** The round window: twelve petals and a heart. */
function flower([bright, deep]: readonly [string, string]): Material {
  const material = new MeshBasicNodeMaterial({ fog: false });
  const p = uv().sub(0.5).mul(2);
  const away = p.length();
  const turn = atan(p.y, p.x);
  const petals = smoothstep(0.05, 0.2, abs(cos(turn.mul(6))));
  const rings = max(smoothstep(0.03, 0.05, abs(away.sub(0.34))).oneMinus(), smoothstep(0.025, 0.045, abs(away.sub(0.72))).oneMinus());
  const small = smoothstep(0.05, 0.2, abs(cos(turn.mul(12))));
  const open = mix(petals, small, step(0.72, away)).mul(rings.oneMinus()).max(step(away, 0.3).mul(petals.mul(0.4).add(0.6)));
  material.colorNode = mix(color(bright), color(deep), smoothstep(0.1, 0.95, away.add(cos(turn.mul(12)).mul(0.08)))).mul(1.35).mul(open.mul(0.95).add(0.05)) as Node<'vec3'>;
  material.maskNode = away.lessThan(0.98);
  return inked(material, 0);
}
/** Overlapping slates, row above row. */
function slates(tint: readonly [number, number, number]): Material {
  const material = new MeshLambertNodeMaterial();
  const row = positionWorld.y.mul(5);
  const along = positionWorld.x.add(positionWorld.z).mul(4).add(floor(row).mul(0.5));
  const own = fract(sin(floor(row).mul(12.9).add(floor(along).mul(78.2))).mul(4375.5));
  const gap = smoothstep(0.0, 0.18, fract(row)).mul(smoothstep(0, 0.1, fract(along)));
  material.colorNode = vec3(...tint).mul(own.mul(0.9).add(0.7)).mul(gap.mul(0.8).add(0.2)) as Node<'vec3'>;
  return inked(material, 1);
}
