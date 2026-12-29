// Open country: ground, grass and wheat.
import {
  BufferGeometry, DoubleSide, Float32BufferAttribute,
  IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshLambertNodeMaterial, PlaneGeometry, type Node,
} from 'three/webgpu';
import {
  attribute, cameraPosition, cos, float, mix, mx_fractal_noise_float, mx_noise_float, output,
  positionLocal, positionWorld, sin, smoothstep, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seeded } from '../random.ts';
import { beat, light } from './light.ts';
import { inked } from './material.ts';
import { beyond, melting } from './sky.ts';

/** Gentle ground near the board, rolling hills farther out. */
export function groundHeight(x: number, z: number): number {
  const away = Math.hypot(x, z);
  const small = 0.05 * Math.sin(x * 0.55 + 1) * Math.cos(z * 0.47) + 0.03 * Math.sin(x * 1.7 + z * 1.1);
  const far = Math.min(1, Math.max(0, (away - 14) / 60));
  const hills = 2.6 * Math.sin(x * 0.028 + 0.6) * Math.cos(z * 0.034 - 0.4) + 1.3 * Math.sin(x * 0.061 - z * 0.05);
  return small + hills * far * far * (3 - 2 * far);
}

/** Broad patches of riper and greener grass, shared by the ground and everything growing on it. */
const ripeness = (at: Node<'vec2'>) => mx_fractal_noise_float(at.mul(0.16), 3).mul(0.5).add(0.5).clamp(0, 1);
export function ground(): Mesh {
  const geometry = new PlaneGeometry(1, 1, 220, 220).rotateX(-Math.PI / 2);
  const at = geometry.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    // Fine squares near the middle, coarse ones far away.
    const stretch = (n: number) => Math.sign(n) * (Math.abs(n * 2) ** 2.4) * 420;
    const [x, z] = [stretch(at.getX(i)), stretch(at.getZ(i))];
    at.setXYZ(i, x, groundHeight(x, z), z);
  }
  geometry.computeVertexNormals();
  const material = new MeshLambertNodeMaterial();
  const place = positionWorld.xz;
  const ripe = ripeness(place as Node<'vec2'>);
  const fields = mx_fractal_noise_float(place.mul(vec2(0.012, 0.03)), 3).mul(0.5).add(0.5);
  const fine = mx_fractal_noise_float(place.mul(vec2(1.4, 0.5)), 3).mul(0.35).add(0.8);
  const away = positionWorld.sub(cameraPosition).length();
  const nearColor = mix(light.grassRoot, light.grassMiddle, 0.42);
  const farColor = mix(light.grassMiddle, light.grassTip, smoothstep(0.3, 0.75, mix(ripe, fields, 0.6)).mul(0.7)).mul(fine).mul(0.85);
  material.colorNode = mix(nearColor, farColor, smoothstep(16, 60, away));
  material.outputNode = vec4(mix(output.rgb, beyond(), melting(30, 85)), 1);
  const mesh = new Mesh(geometry, inked(material, 0));
  mesh.receiveShadow = true;
  return mesh;
}

interface Field { count: number; reach: number; crowd: number; seed: number }
/** Scatters things on the ground, thickest in the middle. */
function scatter({ count, reach, crowd, seed }: Field, wanted?: (x: number, z: number, chance: number) => boolean) {
  const random = seeded(seed);
  const place = new Float32Array(count * 4);
  const own = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    let x = 0;
    let z = 0;
    for (let tries = 0; tries < 12; tries++) {
      const away = reach * random() ** crowd;
      const angle = random() * Math.PI * 2;
      [x, z] = [Math.sin(angle) * away, Math.cos(angle) * away];
      if (!wanted || wanted(x, z, random())) break;
    }
    place.set([x, groundHeight(x, z), z, random() * Math.PI * 2], i * 4);
    own.set([random(), random(), random(), random()], i * 4);
  }
  return { place, own };
}
function many(shape: BufferGeometry, field: ReturnType<typeof scatter>): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(shape.getIndex());
  for (const name of Object.keys(shape.attributes)) geometry.setAttribute(name, shape.getAttribute(name));
  geometry.setAttribute('place', new InstancedBufferAttribute(field.place, 4));
  geometry.setAttribute('own', new InstancedBufferAttribute(field.own, 4));
  geometry.instanceCount = field.place.length / 4;
  return geometry;
}

/** Wind crossing the field in long gusts, from the left. */
const windAt = (at: Node<'vec2'>) =>
  mx_noise_float(at.mul(0.22).sub(vec2(beat.mul(0.55), beat.mul(0.16)))).mul(0.8).add(0.35)
    .add(sin(at.x.mul(2.3).add(at.y.mul(1.7)).add(beat.mul(3.1))).mul(0.1)) as Node<'float'>;

/** A blade that narrows to a point: x is across, y is how far up. */
function bladeShape(steps: number): BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < steps; i++) positions.push(-0.5, i / steps, 0, 0.5, i / steps, 0);
  positions.push(0, 1, 0);
  for (let i = 0; i < steps - 1; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  index.push(steps * 2 - 2, steps * 2 - 1, steps * 2);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setIndex(index);
  return geometry;
}

const place = attribute<'vec4'>('place', 'vec4');
const own = attribute<'vec4'>('own', 'vec4');

/** Where a point part-way up a bending stem is, relative to its root. */
function bent(share: Node<'float'>, tall: Node<'float'>, lean: Node<'float'>): Node<'vec3'> {
  const curve = share.mul(share);
  const own2 = vec2(sin(place.w), cos(place.w)).mul(lean);
  const push = vec2(1, 0.3).mul(windAt(place.xz as Node<'vec2'>)).mul(0.34);
  const over = own2.add(push).mul(curve).mul(tall);
  return vec3(over.x, share.mul(tall).mul(float(1).sub(curve.mul(over.length().mul(0.35)))), over.y) as Node<'vec3'>;
}

/** Level, and at right angles to the line from the camera to the root. */
const acrossView = () => {
  const eye = cameraPosition.sub(place.xyz);
  return vec3(eye.z, 0, eye.x.negate()).normalize();
};

type Allowed = (x: number, z: number, chance: number) => boolean;
export function grass({ count = 110_000, reach = 46, size = 1, where = undefined as Allowed | undefined } = {}): Mesh {
  const field = scatter({ count, reach, crowd: 1.25, seed: 11 }, where);
  const material = new MeshLambertNodeMaterial({ side: DoubleSide });
  const share = positionLocal.y;
  const ripe = ripeness(place.xz as Node<'vec2'>);
  const away = place.xyz.sub(cameraPosition).length();
  const trodden = smoothstep(0.12, 0.62, place.xz.length()).mul(0.62).add(0.38);
  const tall = own.x.mul(0.3).add(0.2).add(ripe.mul(0.16)).mul(where ? size : trodden) as Node<'float'>;
  const lean = own.y.mul(0.75).add(0.1) as Node<'float'>;
  const across = own.z.mul(0.006).add(0.006).mul(away.mul(0.13).add(0.85));
  // Turn each blade partly toward the camera, so none of them vanish edge-on.
  const side = acrossView();
  const turned = mix(vec3(cos(place.w), 0, sin(place.w)), side, 0.55);
  const at = place.xyz.add(bent(share as Node<'float'>, tall, lean)).add(turned.mul(positionLocal.x).mul(across));
  material.positionNode = at;
  const gust = varying(windAt(place.xz as Node<'vec2'>));
  const tint = varying(own.w);
  const patch = varying(ripe);
  const up = varying(share);
  const tip = mix(light.grassMiddle, light.grassTip, smoothstep(0.25, 0.8, patch.add(tint.sub(0.5).mul(0.6))));
  const painted = mix(light.grassRoot, light.grassMiddle, smoothstep(-0.18, 0.38, up));
  const blade = mix(painted, tip, smoothstep(0.35, 1, up)).mul(tint.mul(0.5).add(0.72));
  material.colorNode = blade.mul(up.mul(0.95).add(0.3)).mul(1.15);
  // Light coming through the blades, strongest at the tips and where the wind lays them over.
  material.emissiveNode = blade.mul(light.sun).mul(up.pow(2)).mul(light.sunPower).mul(gust.clamp(0, 1).mul(0.16).add(0.05));
  const mesh = new Mesh(many(bladeShape(3), field), inked(material, 0));
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

/** Tall wheat with heavy heads, standing above the grass. */
export function wheat({ count = 2400, reach = 26, where = undefined as Allowed | undefined } = {}): Mesh {
  const stem = bladeShape(4);
  const shapes = [tagged(stem, 0)];
  // The ear: two rows of grains and a few long hairs.
  for (let i = 0; i < 9; i++) {
    const side = i % 2 ? 1 : -1;
    const grain = new IcosahedronGeometry(1, 0).scale(0.95, 0.026, 0.95).translate(side * 0.6, 0.83 + i * 0.017, 0);
    shapes.push(tagged(grain, 1));
  }
  const geometry = mergeGeometries(shapes)!;
  const field = scatter({ count, reach, crowd: 0.8, seed: 23 }, where ?? ((x, z, chance) =>
    Math.hypot(x, z) > 0.9 && !(z > 0.6 && Math.hypot(x, z) < 3 && chance > 0.25) && chance < 0.12 + 0.88 * Math.max(0, Math.sin(x * 0.5 + 2) * Math.cos(z * 0.42 + 1))));
  const material = new MeshLambertNodeMaterial({ side: DoubleSide });
  const share = positionLocal.y;
  const ear = attribute<'float'>('ear', 'float');
  const away = place.xyz.sub(cameraPosition).length();
  const tall = own.x.mul(0.28).add(0.52) as Node<'float'>;
  const wide = mix(float(0.0034), float(0.0046), ear).mul(away.mul(0.07).add(0.9));
  const side = acrossView();
  const at = place.xyz.add(bent(share as Node<'float'>, tall, own.y.mul(0.5).add(0.15) as Node<'float'>))
    .add(side.mul(positionLocal.x).mul(wide)).add(vec3(0, 0, positionLocal.z).mul(wide));
  material.positionNode = at;
  const isEar = varying(ear);
  const up = varying(share);
  const straw = mix(light.grassMiddle, mix(light.grassTip, vec3(1), 0.15), up).mul(mix(float(0.7), float(0.95), isEar)).mul(varying(own.w).mul(0.4).add(0.8));
  material.colorNode = straw;
  material.emissiveNode = straw.mul(light.sun).mul(light.sunPower).mul(0.05);
  const mesh = new Mesh(many(geometry, field), inked(material, 0));
  mesh.frustumCulled = false;
  return mesh;
}
function tagged(shape: BufferGeometry, ear: number): BufferGeometry {
  const plain = shape.index ? shape.toNonIndexed() : shape;
  plain.deleteAttribute('uv');
  plain.setAttribute('ear', new Float32BufferAttribute(new Float32Array(plain.getAttribute('position').count).fill(ear), 1));
  return plain;
}
