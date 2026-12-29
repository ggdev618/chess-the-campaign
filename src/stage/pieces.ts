// The stone, rock and leaf that every place is built from.
import {
  BufferGeometry, DoubleSide, Euler, Float32BufferAttribute, IcosahedronGeometry, Matrix4, MeshLambertNodeMaterial, Quaternion, Vector3,
  type BufferAttribute, type Node, type Texture,
} from 'three/webgpu';
import { abs, attribute, dot, float, instanceIndex, mix, normalMap, normalWorld, positionLocal, positionWorld, sin, smoothstep, texture, transformNormalToView, uv, vec3 } from 'three/tsl';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { beat } from './light.ts';
import { inked } from './material.ts';
import { cloudsAt } from './noise.ts';
import type { Scans } from './scans.ts';

export type Three = [number, number, number];

/** Smooth repeatable bumps, from about -1 to 1. */
const bumps = (x: number, y: number, z: number) =>
  (Math.sin(x * 1.9 + Math.sin(y * 1.3 + z)) + Math.sin(y * 2.3 + Math.sin(z * 1.7 + x)) + Math.sin(z * 2.1 + Math.sin(x * 1.1 + y))) / 3;

export function toned(shape: BufferGeometry, tone: number): BufferGeometry {
  return shape.setAttribute('tone', new Float32BufferAttribute(new Float32Array(shape.getAttribute('position').count).fill(tone), 1));
}

const round = new Map<number, BufferGeometry>();
/** The ball that every block is cut from. Joining its corners is slow, so it is made only once for each fineness. */
function ball(fine: number): BufferGeometry {
  let found = round.get(fine);
  if (!found) {
    const loose = new IcosahedronGeometry(1, fine);
    loose.deleteAttribute('uv');
    loose.deleteAttribute('normal');
    round.set(fine, found = mergeVertices(loose, 1e-4));
  }
  return found;
}

/** A squared block with worn corners and bites out of its edges. */
export function cut(random: () => number, at: Three, size: Three, turn: Three, tone: number, worn = 1, fine = 18): BufferGeometry {
  const between = (low: number, high: number) => low + (high - low) * random();
  const shape = ball(fine).clone();
  const points = shape.getAttribute('position') as BufferAttribute;
  const half = new Vector3(...size).multiplyScalar(0.5);
  const p = new Vector3();
  const shift = random() * 90;
  const planes = Array.from({ length: 5 }, () => ({ way: new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(), far: between(1.36, 1.6) }));
  for (let i = 0; i < points.count; i++) {
    p.fromBufferAttribute(points, i).normalize();
    // Out to a box with tight corners, some of them knocked off.
    let sum = Math.abs(p.x) ** 44 + Math.abs(p.y) ** 44 + Math.abs(p.z) ** 44;
    for (const { way, far } of planes) sum += Math.max(0, p.dot(way) / far) ** 44;
    p.multiplyScalar(sum ** (-1 / 44));
    const nearEdge = [Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)].sort((a, b) => b - a)[1]! ** 7;
    p.multiply(half);
    const bite = Math.max(0, bumps(p.x * 5 + shift, p.y * 5, p.z * 5 + shift) + 0.3 * bumps(p.x * 14, p.y * 14 + shift, p.z * 14) - 0.05);
    const wave = 0.014 * bumps(p.x * 2.2 + shift, p.y * 2.4, p.z * 2) + 0.006 * bumps(p.x * 9, p.y * 9 + shift, p.z * 9);
    p.multiplyScalar(1 + (wave - 0.075 * worn * nearEdge * bite) / p.length());
    points.setXYZ(i, p.x, p.y, p.z);
  }
  shape.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(1, 1, 1)));
  shape.computeVertexNormals();
  return toned(shape, tone);
}

/** Green where water would sit: on top of things, in patches. */
export function mossy(stone: Node<'vec3'>, dark: Node<'float'>, amount: number, level = 0.55): Node<'vec3'> {
  // It starts in the hollows, which are the darker parts of the stone.
  const cloud = cloudsAt(positionWorld as Node<'vec3'>, 0.17);
  const patches = cloud.r.sub(0.5).mul(2.4).add(normalWorld.y.mul(level)).add(dark.mul(0.9)).sub(0.86);
  const moss = smoothstep(0.0, 0.34, patches).mul(amount).mul(0.85);
  const fine = dark.oneMinus().mul(1.5).add(0.05);
  return mix(stone, vec3(0.1, 0.13, 0.035).mul(fine), moss) as Node<'vec3'>;
}
/** Stone pictures come out pale and even. This gives them back their darks. */
const deepen = (color: Node<'vec3'>, tone: Node<'float'>) => color.pow(1.45).mul(1.15).mul(tone) as Node<'vec3'>;

export function scanned(color: Texture, bump: Texture, own = false): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial();
  const seen = texture(color).rgb as Node<'vec3'>;
  material.colorNode = own ? seen.mul(attribute<'float'>('tone', 'float')) as Node<'vec3'> : mossy(deepen(seen, attribute<'float'>('tone', 'float')), seen.g.oneMinus() as Node<'float'>, 0.85);
  material.normalNode = normalMap(texture(bump));
  return inked(material, 1);
}

/** The scanned stone surface laid on from three sides, so blocks need no fitted picture of their own. */
export function dressed({ color, bumps: bump }: Scans['stone'], moss = 0.6, tint: Three = [1, 1, 1]): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial();
  const tone = attribute<'float'>('tone', 'float');
  const p = positionWorld.add(vec3(371.3, 237.7, 513.1).mul(tone)).mul(0.42);
  const faces = abs(normalWorld).pow(6);
  const share = faces.div(faces.x.add(faces.y).add(faces.z));
  const blend = (picture: Texture) => [texture(picture, p.zy), texture(picture, p.xz), texture(picture, p.xy)] as const;
  const [cx, cy, cz] = blend(color);
  const [nx, ny, nz] = blend(bump);
  const [a, b, c] = [nx, ny, nz].map((n) => n.xy.mul(2).sub(1)) as [Node<'vec2'>, Node<'vec2'>, Node<'vec2'>];
  const lean = vec3(0, a.y, a.x).mul(share.x).add(vec3(b.x, 0, b.y).mul(share.y)).add(vec3(c.x, c.y, 0).mul(share.z));
  const flat = lean.sub(normalWorld.mul(dot(lean, normalWorld)));
  // The floor is worn smoother than the walls, so that whoever stands on it is easy to see.
  const trodden = smoothstep(0.2, 0.08, positionWorld.y).mul(smoothstep(0.5, 0.9, normalWorld.y));
  material.normalNode = transformNormalToView(normalWorld.add(flat.mul(mix(float(0.85), float(0.5), trodden))).normalize());
  const full = cx.rgb.mul(share.x).add(cy.rgb.mul(share.y)).add(cz.rgb.mul(share.z));
  const seen = mix(full, vec3(0.31), trodden.mul(0.5)) as Node<'vec3'>;
  const stone = deepen(seen, tone);
  material.colorNode = moss ? mossy(stone, full.g.oneMinus() as Node<'float'>, moss, 0.06) : stone.mul(vec3(...tint)) as Node<'vec3'>;
  return inked(material, 1);
}

interface Laid { scale?: number; tint?: Three; stain?: number; damp?: number; bump?: number }
/** Weather on a wall: streaks where rain runs down, and damp where it stands on the ground. */
function weathered(color: Node<'vec3'>, stain: number, damp: number): Node<'vec3'> {
  const streaks = cloudsAt(positionWorld.mul(vec3(1.7, 0.11, 1.7)) as Node<'vec3'>, 0.21).r.sub(0.5).mul(2 * stain);
  const patches = cloudsAt(positionWorld as Node<'vec3'>, 0.045).g.sub(0.5).mul(1.5 * stain);
  const upright = float(1).sub(normalWorld.y.abs());
  const wet = smoothstep(1.3, 0, positionWorld.y.add(cloudsAt(positionWorld as Node<'vec3'>, 0.12).b.mul(1.1)).sub(0.45)).mul(upright).mul(damp);
  const green = smoothstep(0.54, 0.72, cloudsAt(positionWorld as Node<'vec3'>, 0.09).r.add(normalWorld.y.mul(0.05))).mul(damp).mul(0.5);
  const aged = color.mul(float(1).add(streaks.mul(upright)).add(patches).clamp(0.45, 1.35));
  return mix(mix(aged, color.mul(vec3(0.5, 0.52, 0.42)), wet.mul(0.8)), color.mul(vec3(0.62, 0.74, 0.4)), green) as Node<'vec3'>;
}
/** Photographed masonry in its own colours, laid on from three sides. `scale` is how much of it there is to a metre. */
export function built({ color, bumps: bump }: Scans['stone'], { scale = 0.33, tint = [1, 1, 1], stain = 0.45, damp = 1, bump: rough = 1 }: Laid = {}): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial();
  const p = positionWorld.mul(scale);
  const faces = abs(normalWorld).pow(8);
  const share = faces.div(faces.x.add(faces.y).add(faces.z));
  const from = (picture: Texture) => [texture(picture, p.zy), texture(picture, p.xz), texture(picture, p.xy)] as const;
  const [cx, cy, cz] = from(color);
  const [a, b, c] = from(bump).map((n) => n.xy.mul(2).sub(1)) as [Node<'vec2'>, Node<'vec2'>, Node<'vec2'>];
  const lean = vec3(0, a.y, a.x).mul(share.x).add(vec3(b.x, 0, b.y.negate()).mul(share.y)).add(vec3(c.x, c.y, 0).mul(share.z));
  material.normalNode = transformNormalToView(normalWorld.add(lean.sub(normalWorld.mul(dot(lean, normalWorld))).mul(rough)).normalize());
  const seen = cx.rgb.mul(share.x).add(cy.rgb.mul(share.y)).add(cz.rgb.mul(share.z)).mul(attribute<'float'>('tone', 'float')).mul(vec3(...tint)) as Node<'vec3'>;
  material.colorNode = weathered(seen, stain, damp);
  return inked(material, 1);
}
/** The same for a slope, which carries its own measures in metres. */
export function covered({ color, bumps: bump }: Scans['stone'], { scale = 0.33, tint = [1, 1, 1], stain = 0.5 }: Laid = {}): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial({ side: DoubleSide });
  const at = uv().mul(scale);
  material.normalNode = normalMap(texture(bump, at));
  const moss = smoothstep(0.55, 0.7, cloudsAt(positionWorld as Node<'vec3'>, 0.07).g).mul(0.45);
  const seen = texture(color, at).rgb.mul(vec3(...tint)).mul(attribute<'float'>('tone', 'float')) as Node<'vec3'>;
  const aged = seen.mul(cloudsAt(positionWorld as Node<'vec3'>, 0.06).r.sub(0.5).mul(2 * stain).add(1)) as Node<'vec3'>;
  material.colorNode = mix(aged, seen.mul(vec3(0.75, 0.9, 0.45)), moss) as Node<'vec3'>;
  return inked(material, 1);
}

export function leafy(color: Texture, bump: Texture | undefined, tint: Three, bend: number): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial({ side: DoubleSide });
  const picture = texture(color);
  material.colorNode = picture.rgb.mul(vec3(...tint));
  material.maskNode = picture.a.greaterThan(0.42);
  if (bump) material.normalNode = normalMap(texture(bump));
  const own = float(instanceIndex).mul(1.7);
  material.positionNode = positionLocal.add(vec3(sin(beat.mul(1.6).add(own)), 0, sin(beat.mul(1.2).add(own.mul(1.3)))).mul(uv().y.mul(0).add(positionLocal.y.max(0))).mul(bend));
  return inked(material, 0.5);
}

/** One ivy leaf: five points, slightly folded along the middle. */
export function ivyLeaf(): BufferGeometry {
  const edge: [number, number][] = [[0, 0], [0.34, -0.12], [0.5, 0.16], [0.33, 0.36], [0.4, 0.62], [0.16, 0.62], [0, 1]];
  const points: number[] = [];
  const add = (x: number, y: number) => points.push(x, y, 0.22 * Math.abs(x) - 0.12 * y * y);
  for (const side of [1, -1]) {
    for (let i = 0; i < edge.length - 1; i++) {
      const pair = [edge[i]!, edge[i + 1]!];
      if (side < 0) pair.reverse();
      add(0, 0.35);
      for (const [x, y] of pair) add(x * side, y);
    }
  }
  const leaf = new BufferGeometry();
  leaf.setAttribute('position', new Float32BufferAttribute(points, 3));
  leaf.computeVertexNormals();
  return leaf;
}

