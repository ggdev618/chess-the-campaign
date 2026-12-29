// The people themselves: bodies and clothes from public/people (made by tools/make-people.ts), hung on the joints that soldier.ts moves.
import {
  BufferAttribute, BufferGeometry, Matrix4, Mesh, MeshStandardNodeMaterial, RepeatWrapping, Skeleton, SkinnedMesh, SRGBColorSpace, TextureLoader,
  Quaternion, Vector3, type Bone, type Group, type Node, type Object3D, type Texture,
} from 'three/webgpu';
import {
  attribute, cameraPosition, dot, float, frontFacing, max, mix, mx_fractal_noise_float, normalLocal, normalMap, normalWorld, positionLocal, positionWorld, reflect, select, sin, smoothstep, texture,
  uniform, uv, vec2, vec3,
} from 'three/tsl';
import type { Role } from 'chessops/types';
import { beat, light } from './light.ts';
import { inked, reflectedLand } from './material.ts';

type Three = [number, number, number];
type Scalar = Node<'float'>;
type Vector = Node<'vec3'>;

// What was saved.
const ROLES = ['pawn', 'knight', 'rook', 'bishop', 'queen', 'king'] as const satisfies readonly Role[];
const PICTURES = ['linen', 'wool', 'leather', 'mail', 'steel', 'brocade', 'velvet', 'fur', 'hair-long', 'hair-short', 'hair-bob', 'hair-beard', 'brow-1', 'brow-9', 'lash', 'eye',
  'horse-coat', 'horse-ways', 'horse-hair', 'horse-eye', 'skin-young', 'skin-grown', 'skin-rough', 'skin-freckled', 'skin-old', 'skin-bearded', 'skin-lady', 'skin-dame'] as const;
type Picture = (typeof PICTURES)[number];
interface Saved {
  parts: { name: string; points: number; corners: number; wide: number; long: boolean; position: number; normal: number; uv: number; bones: number; weights: number; extra: number; index: number }[];
  bones: string[];
  binds: number[][];
  /** Only a horse has these: where its joints are, and the two rings of its bit. */
  joints?: Record<string, Three>;
  bit?: Three[];
}
interface Outfit { shapes: Map<string, BufferGeometry>; bones: string[]; binds: Matrix4[] }
export interface People { outfits: Record<Role, Outfit>; horse: Outfit & { joints: Record<string, Three>; bit: Three[] }; pictures: Record<Picture, Texture> }

const at = (name: string) => `${import.meta.env.BASE_URL}people/${name}`;
/** Positions are saved as whole numbers, where the largest is this many metres. */
const REACH = 2.4;

async function outfit(role: Role | 'horse'): Promise<Outfit & Pick<Saved, 'joints' | 'bit'>> {
  const data = await (await fetch(at(`${role}.bin`))).arrayBuffer();
  const long = new DataView(data).getUint32(0, true);
  const { parts, bones, binds, joints, bit } = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, long))) as Saved;
  const start = 4 + long;
  const shapes = new Map(parts.map((part) => {
    const shape = new BufferGeometry();
    const n = part.points;
    const [from, flat] = [new Int16Array(data, start + part.position, n * 4), new Int16Array(data, start + part.uv, n * 2)];
    const place = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) place[i * 3 + k] = (from[i * 4 + k]! / 32767) * REACH;
    shape.setAttribute('position', new BufferAttribute(place, 3));
    const ways = new Int8Array(data, start + part.normal, n * 4);
    shape.setAttribute('normal', new BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => ways[Math.floor(i / 3) * 4 + (i % 3)]! / 127), 3));
    shape.setAttribute('uv', new BufferAttribute(Float32Array.from(flat, (x) => (x / 32767) * part.wide), 2));
    shape.setAttribute('skinIndex', new BufferAttribute(Uint16Array.from(new Uint8Array(data, start + part.bones, n * 4)), 4));
    shape.setAttribute('skinWeight', new BufferAttribute(new Uint8Array(data, start + part.weights, n * 4), 4, true));
    shape.setAttribute('extra', new BufferAttribute(new Uint8Array(data, start + part.extra, n * 4), 4, true));
    shape.setIndex(new BufferAttribute(part.long ? new Uint32Array(data, start + part.index, part.corners) : new Uint16Array(data, start + part.index, part.corners), 1));
    return [part.name, shape] as const;
  }));
  return { shapes, bones, binds: binds.map((numbers) => new Matrix4().fromArray(numbers)), ...(joints && { joints }), ...(bit && { bit }) };
}
async function picture(name: Picture): Promise<Texture> {
  const found = await new TextureLoader().loadAsync(at(`${name}.webp`));
  found.wrapS = found.wrapT = RepeatWrapping;
  found.anisotropy = 8;
  if (/^(skin|eye|horse-(coat|hair|eye))/.test(name)) found.colorSpace = SRGBColorSpace;
  return found;
}
export async function loadPeople(): Promise<People> {
  const [outfits, pictures, horse] = await Promise.all([Promise.all(ROLES.map(outfit)), Promise.all(PICTURES.map(picture)), outfit('horse')]);
  return {
    outfits: Object.fromEntries(ROLES.map((role, i) => [role, outfits[i]!])) as People['outfits'],
    horse: horse as People['horse'],
    pictures: Object.fromEntries(PICTURES.map((name, i) => [name, pictures[i]!])) as People['pictures'],
  };
}

// How their clothes move. Each person has their own numbers, and shares the material with everybody dressed the same.
export interface Air { /** Running fills cloth with air. */ flow: number; /** Turning swings it round. */ aside: number; /** A leg stretched out behind carries it along. */ pushed: number; /** 1 for somebody on their feet, and 0 for somebody lying down. */ up: number; /** The joints of every leg, from the top down: two legs, or four. */ legs: Vector3[] }
const airOf = (key: Exclude<keyof Air, 'legs'>) => uniform(0).onObjectUpdate(({ object }: { object: Object3D | null }) => (object?.userData.air as Air | undefined)?.[key] ?? 0) as unknown as Scalar;
const air = { flow: airOf('flow'), aside: airOf('aside'), pushed: airOf('pushed'), up: airOf('up') };

const ZERO = new Vector3();
const legs = Array.from({ length: 12 }, (_, i) => i).map((i) => uniform(new Vector3()).onObjectUpdate(({ object }: { object: Object3D | null }) => (object?.userData.air as Air | undefined)?.legs[i] ?? ZERO) as unknown as Vector);

const bound = attribute<'vec3'>('position', 'vec3');
const extra = attribute<'vec4'>('extra', 'vec4');
/** Metres to the nearest hem, up to 0.4. */
const edge = extra.x.mul(0.4);
const kind = extra.y.mul(4);
/** How much of the sky reaches this place: little in a fold. */
const open = extra.z;

/** Cloth that hangs from the shoulders, or from the waist. */
function hanging(from: number, much: number, of: 'person' | 'horse' = 'person'): Vector {
  const p = positionLocal;
  const down = max(float(from).sub(bound.y), 0);
  const across = bound.x.mul(4);
  const stir = smoothstep(0, 0.6, down);
  const roll = sin(down.mul(6.2).sub(beat.mul(8.6)).add(across));
  const flap = sin(down.mul(9.5).sub(beat.mul(12.7)).sub(across.mul(2.2)));
  const full = air.flow.mul(down).mul(down).mul(much);
  const moved = p.add(vec3(
    sin(beat.mul(1.3).add(across)).mul(0.009).mul(stir).mul(much).add(air.aside.mul(down).mul(down).mul(0.35 * much)).add(flap.mul(full).mul(0.045)),
    full.mul(0.2).add(roll.mul(full).mul(0.075)),
    sin(beat.mul(1.1).add(across.mul(1.6))).mul(0.01).mul(stir).mul(much).sub(full.mul(0.3)).add(roll.mul(full).mul(0.05)).add(flap.mul(full).mul(0.03)),
  ).mul(air.up)).sub(vec3(0, 0, air.pushed.mul(smoothstep(0.25, 1.25, down)).mul(much === 1 ? 1 : 0)));
  // Legs push it aside.
  let out = moved as unknown as Vector;
  const [thigh, knee, ankle] = of === 'horse' ? [0.115, 0.085, 0.07] : [0.104, 0.078, 0.066];
  for (const k of of === 'horse' ? [0, 3, 6, 9] : [0, 3]) {
    out = pushedBy(out, legs[k]!, legs[k + 1]!, thigh!, knee!);
    out = pushedBy(out, legs[k + 1]!, legs[k + 2]!, knee!, ankle!);
  }
  // It lies on the ground, and never goes through it.
  const free = smoothstep(0, 0.12, down);
  return mix(p, vec3(out.x, max(out.y, float(0.012)), out.z), free) as unknown as Vector;
}
/** Keeps a point of cloth out of a limb between two places, which is this thick at either end. */
function pushedBy(point: Vector, from: Vector, to: Vector, thick: number, thin: number): Vector {
  const line = to.sub(from);
  const share = dot(point.sub(from), line).div(max(dot(line, line), 1e-4)).clamp(0, 1);
  const away = point.sub(from.add(line.mul(share)));
  const far = max(away.length(), 1e-4);
  // Outward is where the cloth already is, and where it faces.
  const way = away.add(normalLocal.mul(0.05)).normalize();
  return point.add(way.mul(max(mix(float(thick), float(thin), share).sub(far), 0))) as unknown as Vector;
}

// Surfaces.
interface Weave { picture: Texture; /** How many metres one picture covers. */ wide: number; bumps?: number }
const bumps = (value: Node<'vec4'>, much: number) => {
  const lean = value.xy.mul(2).sub(1);
  return normalMap(vec3(value.xy, max(float(1).sub(dot(lean, lean)), 0).sqrt().mul(0.5).add(0.5)) as unknown as Vector, vec2(much, much) as never);
};
const grime = mx_fractal_noise_float(bound.mul(7), 4);
const tint = (color: Three) => vec3(...color) as unknown as Vector;

function woven(weave: Weave, color: (light: Scalar) => Vector, { rough = 0.92, worn = 0.16, hang, shine }: { rough?: number; worn?: number; hang?: Vector; shine?: Scalar } = {}): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ metalness: 0, side: 2 });
  const thread = texture(weave.picture, uv().div(weave.wide)) as unknown as Node<'vec4'>;
  material.colorNode = color(thread.z as unknown as Scalar).mul(thread.z.mul(0.7).add(0.65)).mul(grime.mul(worn).add(1)).mul(mix(0.42, 1, open));
  material.normalNode = bumps(thread, weave.bumps ?? 0.8);
  material.aoNode = open;
  material.roughnessNode = shine ? mix(rough, 0.38, shine) : float(rough);
  if (shine) material.metalnessNode = shine.mul(0.75);
  if (hang) material.positionNode = hang;
  return inked(material, 1);
}

/** Metal shows what is around it, more or less blurred. */
function metal(people: People, color: Three, { rough = 0.4, dark = 0.5, bright = 1, wide = 0.4, dents = 0.55 }: { rough?: number; dark?: number; bright?: number; wide?: number; dents?: number } = {}): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ metalness: 1, side: 2 });
  const worn = texture(people.pictures.steel, uv().div(wide)) as unknown as Node<'vec4'>;
  const dirt = smoothstep(-0.2, 0.55, mx_fractal_noise_float(bound.mul(11), 4)).mul(dark).oneMinus();
  const clean = dirt.mul(mix(0.25, 1, smoothstep(0.15, 0.85, open)));
  const base = tint(color).mul(clean);
  material.colorNode = base;
  material.normalNode = bumps(worn, dents);
  material.roughnessNode = worn.z.sub(0.5).mul(0.55).add(rough).add(clean.oneMinus().mul(0.3)).clamp(0.16, 0.95);
  const eye = positionWorld.sub(cameraPosition).normalize();
  const seen = reflectedLand(reflect(eye, normalWorld) as unknown as Vector, 2 + rough * 6);
  const rim = float(1).sub(max(dot(eye.negate(), normalWorld), 0)).pow(4).mul(0.4);
  material.emissiveNode = seen.mul(mix(base, vec3(1), rim)).mul(open).mul(bright);
  material.aoNode = open;
  return inked(material, 1);
}

function mailed(people: People, color: Three): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ metalness: 0.9, side: 2 });
  const rings = texture(people.pictures.mail, uv().div(0.14)) as unknown as Node<'vec4'>;
  const ring = smoothstep(0.25, 0.75, rings.z);
  const base = tint(color).mul(mix(0.06, 1, ring)).mul(grime.mul(0.3).add(0.95)).mul(mix(0.3, 1, open));
  material.colorNode = base;
  material.normalNode = bumps(rings, 1.1);
  material.roughnessNode = float(0.42);
  const eye = positionWorld.sub(cameraPosition).normalize();
  material.emissiveNode = reflectedLand(reflect(eye, normalWorld) as unknown as Vector, 5).mul(base).mul(ring).mul(open).mul(0.8);
  material.aoNode = open;
  return inked(material, 0.7);
}

function skinned(map: Texture, much: Three = [1, 1, 1]): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.52 });
  const color = texture(map).rgb.mul(vec3(...much)).mul(mix(vec3(0.55, 0.4, 0.36), vec3(1), open));
  material.colorNode = color;
  // Light goes a little way into skin, and comes out red.
  const lit = dot(normalWorld, light.sunFrom).mul(0.5).add(0.5);
  material.emissiveNode = color.mul(vec3(1, 0.32, 0.2)).mul(lit.mul(lit.oneMinus()).mul(open)).mul(light.outdoors).mul(0.28);
  material.aoNode = open;
  return inked(material, 1);
}
function hairy(map: Texture, color: Three, cut = 0.42): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.5, side: 2 });
  const strand = texture(map);
  material.colorNode = tint(color).mul(strand.r.mul(2)).mul(mix(0.45, 1, open));
  material.opacityNode = strand.a;
  material.alphaTest = cut;
  return inked(material, 0.6);
}

// Who wears what.
interface Look { main: Three; second: Three; gown: Three; under: Three; mantle: Three; gold: Three; steel: Three; dark: Three; linen: Three; leather: Three; hose: Three; quilt: Three }
/** Arden wears mulberry and cream, and Carrow charcoal and rust. */
const ARMIES: Record<'arden' | 'carrow', Look> = {
  arden: {
    main: [0.088, 0.012, 0.034], second: [0.62, 0.53, 0.37], gown: [0.1, 0.012, 0.038], under: [0.6, 0.5, 0.33], mantle: [0.075, 0.009, 0.029], gold: [0.94, 0.62, 0.24],
    steel: [0.53, 0.525, 0.51], dark: [0.4, 0.4, 0.4], linen: [0.72, 0.68, 0.59], leather: [0.085, 0.043, 0.021], hose: [0.09, 0.075, 0.07], quilt: [0.42, 0.33, 0.21],
  },
  carrow: {
    main: [0.036, 0.035, 0.037], second: [0.3, 0.042, 0.016], gown: [0.26, 0.03, 0.013], under: [0.05, 0.047, 0.047], mantle: [0.022, 0.021, 0.024], gold: [0.8, 0.5, 0.2],
    steel: [0.34, 0.33, 0.33], dark: [0.2, 0.19, 0.19], linen: [0.5, 0.46, 0.4], leather: [0.05, 0.032, 0.022], hose: [0.035, 0.032, 0.032], quilt: [0.2, 0.155, 0.11],
  },
};
type Hair = Three;
const BROWN: Hair = [0.1, 0.045, 0.018], DARK: Hair = [0.026, 0.016, 0.011], FAIR: Hair = [0.36, 0.21, 0.085], RED: Hair = [0.26, 0.075, 0.02], GREY: Hair = [0.33, 0.285, 0.235], WHITE: Hair = [0.56, 0.51, 0.44];
interface Face { skin: Picture; hair: Hair }
const FACES: Record<Role, { arden: Face[]; carrow: Face[] }> = {
  pawn: {
    arden: [{ skin: 'skin-young', hair: BROWN }, { skin: 'skin-freckled', hair: RED }, { skin: 'skin-grown', hair: DARK }, { skin: 'skin-rough', hair: BROWN }],
    carrow: [{ skin: 'skin-rough', hair: DARK }, { skin: 'skin-grown', hair: BROWN }, { skin: 'skin-young', hair: FAIR }, { skin: 'skin-freckled', hair: RED }],
  },
  knight: { arden: [{ skin: 'skin-grown', hair: BROWN }, { skin: 'skin-freckled', hair: RED }], carrow: [{ skin: 'skin-rough', hair: DARK }, { skin: 'skin-young', hair: DARK }] },
  rook: { arden: [{ skin: 'skin-grown', hair: BROWN }], carrow: [{ skin: 'skin-rough', hair: DARK }] },
  bishop: { arden: [{ skin: 'skin-old', hair: WHITE }, { skin: 'skin-grown', hair: BROWN }], carrow: [{ skin: 'skin-bearded', hair: DARK }, { skin: 'skin-old', hair: GREY }] },
  queen: { arden: [{ skin: 'skin-lady', hair: FAIR }, { skin: 'skin-dame', hair: BROWN }], carrow: [{ skin: 'skin-lady', hair: DARK }, { skin: 'skin-dame', hair: RED }] },
  king: { arden: [{ skin: 'skin-old', hair: GREY }], carrow: [{ skin: 'skin-bearded', hair: DARK }] },
};
const HAIR = { pawn: 'hair-short', knight: 'hair-short', rook: 'hair-short', bishop: 'hair-short', queen: 'hair-long', king: 'hair-bob' } as const satisfies Record<Role, Picture>;
const BROWS = { pawn: 'brow-1', knight: 'brow-1', rook: 'brow-1', bishop: 'brow-9', queen: 'brow-1', king: 'brow-9' } as const satisfies Record<Role, Picture>;

/** 1 between two places and 0 outside them, with soft ends. */
const band = (x: Scalar, from: number, to: number, soft = 0.0012) => smoothstep(from - soft, from + soft, x).mul(smoothstep(to + soft, to - soft, x)) as unknown as Scalar;
const inside = (x: Scalar, half: number, soft = 0.0016) => smoothstep(half + soft, half - soft, x.abs()) as unknown as Scalar;
/** The badge on a chest: a chevron for Arden, and a cross from corner to corner for Carrow. */
export function badge(black: boolean, x: Scalar, y: Scalar, size = 1): Scalar {
  const [a, b] = [x.div(size), y.div(size)];
  if (!black) return inside(b.add(a.abs().mul(0.82)).sub(0.045) as unknown as Scalar, 0.03);
  return max(inside(a.sub(b.mul(0.86)) as unknown as Scalar, 0.028), inside(a.add(b.mul(0.86)) as unknown as Scalar, 0.028)).mul(inside(b as unknown as Scalar, 0.15)) as unknown as Scalar;
}
/** Mud that has splashed up from the ground. */
const muddy = (color: Vector, high: number) => mix(color, vec3(0.09, 0.062, 0.038), smoothstep(high, high * 0.25, bound.y.add(mx_fractal_noise_float(bound.mul(13), 3).mul(high * 0.5))).mul(0.75)) as unknown as Vector;

function materialOf(people: People, name: string, role: Role, black: boolean, face: Face): MeshStandardNodeMaterial {
  const { pictures: p } = people;
  const w = ARMIES[black ? 'carrow' : 'arden'];
  const linen: Weave = { picture: p.linen, wide: 0.24 }, wool: Weave = { picture: p.wool, wide: 0.2 }, brocade: Weave = { picture: p.brocade, wide: 0.42, bumps: 0.7 }, velvet: Weave = { picture: p.velvet, wide: 0.3, bumps: 0.5 };
  const [main, second, gold] = [tint(w.main), tint(w.second), tint(w.gold)];
  const plain = (color: Three) => () => tint(color);
  const fur = () => texture(p.fur, uv().div(0.13)).z as unknown as Scalar;
  const [skirt, cape] = [hanging(0.98, 0.45), hanging(1.38, 1)];
  switch (name) {
    case 'skin': return skinned(p[face.skin]);
    case 'eye': {
      const material = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.08 });
      material.colorNode = texture(p.eye).rgb.mul(open.mul(0.75).add(0.12));
      return inked(material, 1);
    }
    case 'brow': return hairy(p[BROWS[role]], face.hair.map((n) => n * (role === 'queen' ? 0.95 : 0.62)) as Three, 0.34);
    case 'lash': return hairy(p.lash, [0.012, 0.008, 0.006], 0.4);
    case 'hair': { const hair = hairy(p[HAIR[role]], face.hair); if (role === 'queen') hair.positionNode = hanging(1.5, 0.5); return hair; }
    case 'beard': return hairy(p['hair-beard'], face.hair.map((n) => n * 1.25) as Three, 0.36);
    case 'hose': return woven(wool, () => muddy(tint(w.hose), 0.22));
    case 'boot': {
      // A turned shoe: dark leather, a sole, and a rim round the ankle.
      const sole = smoothstep(0.017, 0.012, bound.y);
      const rim = band(edge as unknown as Scalar, 0.007, 0.0095);
      return woven({ picture: p.leather, wide: 0.17, bumps: 1.4 }, () => muddy(tint(w.leather).mul(0.62).mul(rim.mul(0.6).oneMinus()).mul(sole.mul(0.65).oneMinus()) as unknown as Vector, 0.07), { rough: 0.55, worn: 0.5 });
    }
    case 'leather': return woven({ picture: p.leather, wide: 0.2, bumps: 1 }, plain(w.leather), { rough: 0.55, worn: 0.4 });
    case 'glove': return woven({ picture: p.leather, wide: 0.16, bumps: 1 }, plain(w.leather.map((n) => n * 1.35) as Three), { rough: 0.62, worn: 0.35 });
    case 'quilt': return woven(linen, () => muddy(tint(w.quilt).mul(smoothstep(0.0, 0.006, edge).mul(0.4).add(0.6)) as unknown as Vector, 0.6), { worn: 0.3, hang: skirt });
    // Half and half, as soldiers of one lord were dressed.
    case 'livery': if (role !== 'pawn') return materialOf(people, 'coat', role, black, face); return woven(wool, () => muddy(mix(second, main, smoothstep(-0.0015, 0.0015, bound.x)).mul(smoothstep(0.002, 0.004, edge.sub(0.012).abs()).mul(0.45).add(0.55)) as unknown as Vector, 0.72), { worn: 0.28, hang: skirt });
    case 'coat': {
      const mark = badge(black, bound.x as unknown as Scalar, bound.y.sub(1.2) as unknown as Scalar);
      const hem = band(edge as unknown as Scalar, 0.016, 0.034).mul(smoothstep(1.5, 1.4, kind));
      return woven(wool, () => muddy(mix(main, second, max(mark, hem)) as unknown as Vector, 0.55), { worn: 0.24, hang: skirt });
    }
    case 'mail': return mailed(people, black ? [0.2, 0.195, 0.19] : [0.42, 0.42, 0.41]);
    case 'plate': return metal(people, w.steel, { rough: black ? 0.46 : 0.38, bright: 0.72 });
    case 'iron': return metal(people, w.dark, { rough: 0.5, dark: 0.65 });
    case 'gold': return metal(people, w.gold, { rough: 0.3, dark: 0.25, bright: 1.15, dents: 0.3 });
    case 'gem': {
      const material = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.08 });
      material.colorNode = mix(vec3(0.42, 0.006, 0.014), vec3(0.01, 0.05, 0.3), smoothstep(0.4, 0.6, kind));
      material.emissiveNode = material.colorNode.mul(0.25) as never;
      return inked(material, 1);
    }
    case 'pearl': { const material = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.18 }); material.colorNode = vec3(0.82, 0.77, 0.69); return inked(material, 1); }
    case 'dark': { const material = new MeshStandardNodeMaterial({ metalness: 0, roughness: 1, side: 2 }); material.colorNode = vec3(0.004); return inked(material, 1); }
    case 'linen': return woven(linen, () => tint(w.linen), { worn: 0.08, hang: role === 'bishop' ? skirt : undefined });
    case 'rope': return woven({ picture: p.wool, wide: 0.05, bumps: 1.4 }, plain([0.5, 0.41, 0.26]));
    case 'stole': {
      const [x, y] = [uv().x, uv().y];
      const low = y.sub(0.5);
      const cross = max(inside(x as unknown as Scalar, 0.006).mul(inside(low as unknown as Scalar, 0.036)), inside(low.sub(0.008) as unknown as Scalar, 0.006).mul(inside(x as unknown as Scalar, 0.022)));
      const trim = max(max(cross, band(x.abs() as unknown as Scalar, 0.026, 0.031)), band(edge as unknown as Scalar, 0.0, 0.022));
      return woven(brocade, (thread) => mix(mix(second, main, black ? 0 : 1), gold, max(trim, smoothstep(0.55, 0.75, thread).mul(0.25))) as unknown as Vector, { rough: 0.7, hang: skirt, shine: trim });
    }
    case 'cope': {
      // Broad gold bands down both edges, and a pattern in gold thread.
      const border = max(band(edge as unknown as Scalar, 0.004, 0.066).mul(smoothstep(0.4, 0.6, kind)), band(edge as unknown as Scalar, 0.006, 0.022));
      const lines = band(edge as unknown as Scalar, 0.012, 0.058).oneMinus().mul(0.55).add(0.45);
      return woven(brocade, (thread) => {
        const flowers = smoothstep(0.5, 0.62, thread);
        const cloth = mix(black ? second.mul(0.55) : main, black ? second : main.mul(1.7), flowers);
        const face = mix(mix(cloth, gold.mul(0.7), flowers.mul(0.35)), gold.mul(flowers.mul(0.45).add(0.5)).mul(lines), border);
        return select(frontFacing, face, black ? tint([0.05, 0.045, 0.045]) : tint([0.42, 0.33, 0.16])) as unknown as Vector;
      }, { rough: 0.72, hang: cape, shine: border.mul(0.7) as unknown as Scalar });
    }
    case 'mitre': {
      const trim = max(band(edge as unknown as Scalar, 0.0, 0.012), max(band(uv().y as unknown as Scalar, 0.012, 0.03), inside(sin(uv().x.div(0.11)) as unknown as Scalar, 0.09).mul(smoothstep(0.02, 0.03, uv().y))));
      return woven(brocade, (thread) => mix(tint(black ? [0.36, 0.05, 0.022] : [0.74, 0.69, 0.58]), gold, max(trim, smoothstep(0.55, 0.75, thread).mul(0.16))) as unknown as Vector, { rough: 0.66, worn: 0.06, shine: trim as unknown as Scalar });
    }
    case 'gown': {
      const trim = band(edge as unknown as Scalar, 0.003, role === 'queen' ? 0.03 : 0.045);
      return woven(brocade, (thread) => {
        const flowers = smoothstep(0.5, 0.64, thread);
        const ground = role === 'queen' && !black ? tint([0.56, 0.38, 0.17]) : tint(w.gown);
        const raised = role === 'queen' && !black ? tint([0.78, 0.6, 0.34]) : mix(tint(w.gown).mul(1.4), gold, 0.32);
        return mix(mix(ground, raised, flowers), gold.mul(flowers.mul(0.4).add(0.6)), trim) as unknown as Vector;
      }, { rough: 0.66, worn: 0.06, hang: skirt, shine: trim.mul(0.8) as unknown as Scalar });
    }
    case 'kirtle': return woven(linen, plain(role === 'queen' && !black ? w.gown : w.under), { rough: 0.7, worn: 0.06 });
    case 'mantle': {
      // Velvet, lined and edged with ermine.
      const white = max(smoothstep(0.052, 0.046, edge), select(frontFacing, float(0), float(1)));
      const tails = ermineTails(uv().mul(1) as unknown as Node<'vec2'>);
      const line = band(edge as unknown as Scalar, 0.054, 0.066);
      const hair = fur();
      return woven(velvet, () => mix(mix(tint(w.mantle), gold, line), mix(vec3(0.84, 0.8, 0.72).mul(hair.mul(0.5).add(0.75)), vec3(0.012), tails), white) as unknown as Vector,
        { rough: 0.86, worn: 0.08, hang: cape, shine: line.mul(0.8) as unknown as Scalar });
    }
    case 'ermine': {
      const white: Weave = { picture: p.fur, wide: 0.13, bumps: 1.2 };
      return woven(white, () => mix(vec3(0.86, 0.82, 0.74), vec3(0.012), ermineTails(uv().mul(1) as unknown as Node<'vec2'>)) as unknown as Vector, { rough: 1, worn: 0.05 });
    }
    default: throw new Error(`Nobody knows what ${name} is made of.`);
  }
}
/** The black tips of the tails, in rows. */
function ermineTails(place: Node<'vec2'>): Scalar {
  const cell = place.div(vec2(0.062, 0.075));
  const row = cell.y.floor();
  const x = cell.x.add(row.mod(2).mul(0.5)).fract().sub(0.5).mul(0.062);
  const y = cell.y.fract().sub(0.5).mul(0.075);
  // Thin at the top, and wider where it ends.
  const half = smoothstep(0.02, -0.014, y).mul(0.0052).add(0.0014);
  return smoothstep(half.add(0.0014), half.sub(0.0008), x.abs()).mul(band(y as unknown as Scalar, -0.018, 0.02, 0.002)) as unknown as Scalar;
}

/** How the parts of somebody lay when they were made. */
export function restOf(people: People, role: Role): Record<string, Quaternion> {
  const { bones, binds } = people.outfits[role];
  return Object.fromEntries(bones.map((name, i) => {
    const turn = new Quaternion();
    binds[i]!.clone().invert().decompose(new Vector3(), turn, new Vector3());
    return [name, turn];
  }));
}

const wardrobe = new Map<string, MeshStandardNodeMaterial>();
/** Dresses the joints of one person. `parts` are the joints by name; `air` is what moves their clothes. */
export function dressed(people: People, role: Role, black: boolean, nth: number, parts: Record<string, Group>, moves: Air): Mesh[] {
  const { shapes, bones, binds } = people.outfits[role];
  const faces = FACES[role][black ? 'carrow' : 'arden'];
  const face = faces[nth % faces.length]!;
  const skeleton = new Skeleton(bones.map((name) => parts[name]! as unknown as Bone), binds);
  return [...shapes].map(([name, shape]) => {
    const own = ['skin', 'hair', 'brow', 'beard'].includes(name) ? `${face.skin} ${face.hair[0]}` : '';
    const key = `${role} ${black} ${name} ${own}`;
    let material = wardrobe.get(key);
    if (!material) wardrobe.set(key, material = materialOf(people, name, role, black, face));
    const mesh = new SkinnedMesh(shape, material);
    mesh.bind(skeleton, IDENTITY);
    mesh.frustumCulled = false;
    mesh.castShadow = !['lash', 'brow', 'eye', 'gem', 'pearl'].includes(name);
    mesh.receiveShadow = true;
    mesh.userData.air = moves;
    return mesh;
  });
}
const IDENTITY = new Matrix4();

/** The horse of a knight: a bay for Arden and a black one for Carrow, both under cloth in their lord's colours. */
export function harnessed(people: People, black: boolean, parts: Record<string, Group>, moves: Air): Mesh[] {
  const { shapes, bones, binds } = people.horse;
  const skeleton = new Skeleton(bones.map((name) => parts[name]! as unknown as Bone), binds);
  return [...shapes].map(([name, shape]) => {
    const key = `horse ${black} ${name}`;
    let material = wardrobe.get(key);
    if (!material) wardrobe.set(key, material = harnessOf(people, name, black));
    const mesh = new SkinnedMesh(shape, material);
    mesh.bind(skeleton, IDENTITY);
    mesh.frustumCulled = false;
    mesh.castShadow = name !== 'horseeye';
    mesh.receiveShadow = true;
    mesh.userData.air = moves;
    return mesh;
  });
}
function harnessOf(people: People, name: string, black: boolean): MeshStandardNodeMaterial {
  const { pictures: p } = people;
  const w = ARMIES[black ? 'carrow' : 'arden'];
  switch (name) {
    case 'horse': {
      const material = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.6 });
      const coat = texture(p['horse-coat']).rgb;
      material.colorNode = coat.mul(black ? vec3(0.16, 0.13, 0.12) : vec3(0.62, 0.52, 0.46)).mul(mix(0.4, 1, open));
      material.normalNode = bumps(texture(p['horse-ways']) as unknown as Node<'vec4'>, 0.9);
      material.aoNode = open;
      return inked(material, 1);
    }
    case 'horseeye': { const material = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.06 }); material.colorNode = texture(p['horse-eye']).rgb.mul(0.35); return inked(material, 1); }
    case 'mane': case 'tail': {
      const material = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.55, side: 2 });
      const strand = texture(p['horse-hair']);
      material.colorNode = strand.rgb.mul(black ? vec3(0.09, 0.08, 0.08) : vec3(0.16, 0.11, 0.08)).mul(mix(0.5, 1, open));
      material.opacityNode = strand.a;
      material.alphaTest = 0.4;
      return inked(material, 0.6);
    }
    case 'trapper': {
      const [main, second, gold] = [tint(w.main), tint(w.second), tint(w.gold)];
      // The badge of the army on both flanks and both shoulders, and a border along the hem.
      const [x, y] = [bound.z as unknown as Scalar, bound.y as unknown as Scalar];
      const marks = max(badge(black, x.add(0.62) as unknown as Scalar, y.sub(0.9) as unknown as Scalar, 1.25), badge(black, x.sub(0.5) as unknown as Scalar, y.sub(0.86) as unknown as Scalar, 1.05));
      const side = smoothstep(0.12, 0.18, bound.x.abs());
      const hem = band(edge as unknown as Scalar, 0.022, 0.055).mul(smoothstep(0.6, 0.4, kind));
      const line = max(band(edge as unknown as Scalar, 0.0, 0.007), band(edge as unknown as Scalar, 0.062, 0.067).mul(smoothstep(0.6, 0.4, kind)));
      return woven({ picture: p.wool, wide: 0.26 }, () => muddy(mix(mix(main, second, max(marks.mul(side), hem)), gold.mul(0.6), line) as unknown as Vector, 0.62), { worn: 0.2, hang: hanging(1.08, 0.5, 'horse') });
    }
    case 'saddle': return woven({ picture: p.leather, wide: 0.22, bumps: 1.2 }, () => tint(w.leather), { rough: 0.5, worn: 0.45 });
    case 'iron': return metal(people, w.dark, { rough: 0.45 });
    default: throw new Error(`A horse has no ${name}.`);
  }
}
