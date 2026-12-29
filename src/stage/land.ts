// One patch of the battlefield: sky, ground, grass, flowers, the woods and the far castle.
import {
  BackSide, BufferGeometry, Color, ConeGeometry, CylinderGeometry, BoxGeometry, DoubleSide, Float32BufferAttribute, Group,
  IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, MeshBasicNodeMaterial,
  MeshLambertNodeMaterial, PlaneGeometry, SphereGeometry, Vector3, type Node,
} from 'three/webgpu';
import {
  abs, attribute, cameraPosition, color, cos, dot, float, fog, fract, mix, mx_fractal_noise_float, mx_noise_float,
  normalWorld, positionLocal, positionWorld, sin, smoothstep, varying, vec2, vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seeded } from '../random.ts';
import { beat, light } from './light.ts';
import { inked } from './material.ts';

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
/** Far things take on the colour of the air. */
export const haze = () => {
  const away = positionWorld.sub(cameraPosition).length();
  return fog(light.haze, float(1).sub(away.div(light.hazeDepth).negate().exp()).clamp(0, 0.94));
};

export function sky(): Mesh {
  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  const way = positionLocal.normalize();
  const up = way.y.max(0);
  // Clouds lie on a flat sheet overhead, so they crowd together toward the horizon.
  const sheet = way.xz.div(up.add(0.3)).mul(vec2(1.5, 1.9)).add(vec2(beat.mul(0.006), 3.7));
  const cloudAt = (at: Node<'vec2'>) => {
    const heaps = float(0.3).sub(abs(mx_noise_float(at.mul(4.3)))).add(float(0.3).sub(abs(mx_noise_float(at.mul(9.1).add(5)))).mul(0.55));
    return mx_fractal_noise_float(at.mul(0.8), 6, 2.2, 0.54).add(heaps.mul(0.12)) as Node<'float'>;
  };
  const thick = cloudAt(sheet as Node<'vec2'>);
  const towardSun = cloudAt(sheet.add(light.sunFrom.xz.mul(0.16)) as Node<'vec2'>);
  const edge = float(0.34).sub(light.clouds.mul(0.6));
  const cover = smoothstep(edge, edge.add(0.26), thick);
  const lit = smoothstep(-0.12, 0.34, thick.sub(towardSun)).mul(0.95).add(smoothstep(0.35, 0.05, thick.sub(edge)).mul(0.2));
  const base = mix(light.skyLow, light.skyHigh, smoothstep(0.02, 0.5, up));
  const low = mix(base, light.glow, up.mul(-9).exp().mul(0.85));
  const cloud = mix(light.cloudDark, light.cloudLit, lit.clamp(0, 1));
  const nearSun = dot(way, light.sunFrom).max(0).pow(18).mul(0.5);
  material.colorNode = mix(low, cloud, cover.mul(smoothstep(0, 0.1, up)).mul(0.92)).add(light.sun.mul(nearSun).mul(0.6));
  const mesh = new Mesh(new SphereGeometry(900, 48, 32), inked(material, 0));
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  return mesh;
}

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
  const straw = mix(light.grassMiddle, mix(light.grassTip, light.highlights, 0.22), up).mul(mix(float(0.7), float(0.95), isEar)).mul(varying(own.w).mul(0.4).add(0.8));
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

/** White flowers in loose drifts: small flat heads made of a few daubs each. */
export function flowers({ count = 15000, reach = 30 } = {}): Mesh {
  const random = seeded(5);
  const shapes: BufferGeometry[] = [];
  for (let i = 0; i < 11; i++) {
    const angle = i * 2.4;
    const out = i ? 0.35 + 1.05 * Math.sqrt(i / 11) : 0;
    const daub = new IcosahedronGeometry(1, 0).scale(0.34 + random() * 0.2, 0.26 + random() * 0.1, 0.34 + random() * 0.2)
      .translate(Math.cos(angle) * out, random() * 1.1 - out * 0.45, Math.sin(angle) * out);
    daub.deleteAttribute('uv');
    shapes.push(daub);
  }
  const field = scatter({ count, reach, crowd: 0.72, seed: 37 }, (x, z, chance) => {
    const drift = Math.sin(x * 1.15 + Math.sin(z * 0.8) * 1.6) * Math.cos(z * 0.95 + Math.sin(x * 0.6));
    return Math.hypot(x, z) > 0.42 && chance < Math.max(0.025, drift * 1.5 - 0.3);
  });
  const material = new MeshLambertNodeMaterial();
  const away = place.xyz.sub(cameraPosition).length();
  const tall = own.x.mul(0.3).add(0.24) as Node<'float'>;
  const size = own.y.mul(0.009).add(0.011).mul(away.mul(0.045).add(0.85));
  const spun = vec3(
    positionLocal.x.mul(cos(place.w)).sub(positionLocal.z.mul(sin(place.w))), positionLocal.y,
    positionLocal.x.mul(sin(place.w)).add(positionLocal.z.mul(cos(place.w))),
  );
  material.positionNode = place.xyz.add(bent(float(1) as Node<'float'>, tall, own.z.mul(0.3) as Node<'float'>)).add(spun.mul(size));
  const petal = mix(color('#b9c4cf'), color('#ffffff'), smoothstep(-0.4, 0.4, normalWorld.y)).mul(varying(own.w).mul(0.3).add(0.75));
  material.colorNode = petal;
  material.emissiveNode = petal.mul(light.cloudLit).mul(0.22);
  const mesh = new Mesh(many(mergeGeometries(shapes)!, field), inked(material, 0));
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

/** Ridge after ridge of far hills, each paler than the last. */
export function hills(): Group {
  const group = new Group();
  const ridge = (x: number, seed: number) => {
    let y = 0;
    for (let k = 1, size = 1; k < 9; k++, size *= 0.52) y += (1 - Math.abs(Math.sin(x * 0.9 * 1.9 ** k + seed * k * 1.7))) * size;
    return y;
  };
  const layers = [
    { away: 230, tall: 13, sharp: 0.3, seed: 3, pale: 0.62, bare: 0.12 },
    { away: 340, tall: 42, sharp: 0.7, seed: 8, pale: 0.76, bare: 0.7 },
    { away: 520, tall: 105, sharp: 1, seed: 1.3, pale: 0.86, bare: 1 },
  ];
  for (const { away, tall, sharp, seed, pale, bare } of layers) {
    const positions: number[] = [];
    const index: number[] = [];
    const steps = 900;
    for (let i = 0; i <= steps; i++) {
      const turn = i / steps;
      const angle = turn * Math.PI * 2;
      const [x, z] = [Math.sin(angle) * away, Math.cos(angle) * away];
      const range = 0.55 + 0.45 * Math.sin(turn * 19 + seed) * Math.sin(turn * 12.6 + seed * 2);
      const peak = tall * (0.16 + range * (sharp * 0.62 * Math.max(0, ridge(turn * 15, seed) - 0.55) ** 1.35 + (1 - sharp) * 0.5));
      positions.push(x, -14, z, x, Math.max(1, peak), z);
      if (i < steps) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const material = new MeshBasicNodeMaterial({ side: DoubleSide, fog: false });
    // Slopes face the light or face away from it, so work out which from a made-up height.
    const at = vec2(positionWorld.x.sub(positionWorld.z.mul(0.35)), positionWorld.y).mul(2.6 / tall);
    const crag = (p: Node<'vec2'>) => mx_fractal_noise_float(vec2(p.x.add(p.y.mul(0.6)), p.y.mul(0.75)).add(seed), 5, 2.1, 0.58);
    const lit = smoothstep(-0.1, 0.16, crag(at as Node<'vec2'>).sub(crag(at.add(vec2(-0.1, 0.07)) as Node<'vec2'>))).mul(0.8);
    const rock = mix(mix(light.grassMiddle.mul(0.5), light.cloudDark, bare), light.cloudLit, lit.mul(bare));
    const mist = smoothstep(tall * 0.75, 0, positionWorld.y).mul(0.25 + 0.5 * bare);
    material.colorNode = mix(mix(rock, light.haze, pale), mix(light.haze, light.glow, 0.45), mist);
    group.add(new Mesh(geometry, inked(material, 0)));
  }
  return group;
}

/** A castle in ruins on its hill. Towers and walls only, because it is always seen from far away. */
export function castle(): Group {
  const parts: BufferGeometry[] = [];
  const random = seeded(77);
  const add = (shape: BufferGeometry, x: number, y: number, z: number) => {
    const plain = shape.index ? shape.toNonIndexed() : shape;
    parts.push(plain.applyMatrix4(new Matrix4().makeTranslation(x, y, z)));
  };
  const tower = (x: number, z: number, wide: number, tall: number, top: 'spire' | 'teeth' | 'broken') => {
    add(new CylinderGeometry(wide * 0.93, wide * 1.08, tall, 14), x, tall / 2, z);
    if (top === 'broken') {
      for (let i = 0; i < 7; i++) {
        const angle = (i / 7) * Math.PI * 2;
        const height = random() * wide * 2.4;
        add(new BoxGeometry(wide * 0.6, height, wide * 0.4).rotateY(angle), x + Math.sin(angle) * wide * 0.7, tall + height / 2, z + Math.cos(angle) * wide * 0.7);
      }
      return;
    }
    add(new CylinderGeometry(wide * 1.22, wide * 1.0, wide * 0.7, 14), x, tall + wide * 0.35, z);
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2;
      add(new BoxGeometry(wide * 0.38, wide * 0.5, wide * 0.24).rotateY(angle), x + Math.sin(angle) * wide * 1.08, tall + wide * 0.9, z + Math.cos(angle) * wide * 1.08);
    }
    if (top === 'spire') {
      const height = wide * (3.4 + random() * 1.6);
      add(new ConeGeometry(wide * 0.98, height, 14), x, tall + wide * 0.7 + height / 2, z);
      add(new CylinderGeometry(0.06, 0.06, wide * 1.4, 4), x, tall + wide * 1.2 + height, z);
    }
  };
  const wall = (ax: number, az: number, bx: number, bz: number, tall: number) => {
    const long = Math.hypot(bx - ax, bz - az);
    const turn = Math.atan2(bx - ax, bz - az);
    add(new BoxGeometry(1.6, tall, long).rotateY(turn), (ax + bx) / 2, tall / 2, (az + bz) / 2);
    for (let d = 1; d < long; d += 2.4) {
      if (random() < 0.2) continue;
      add(new BoxGeometry(1.7, 1.2, 1.3).rotateY(turn), ax + (bx - ax) * (d / long), tall + 0.6, az + (bz - az) * (d / long));
    }
  };
  tower(0, 0, 4.6, 34, 'spire');
  tower(-7, -4, 2.6, 27, 'spire');
  tower(8, 3, 3.1, 24, 'teeth');
  tower(-15, 5, 3.4, 17, 'teeth');
  tower(17, -2, 2.6, 21, 'spire');
  tower(27, 6, 3.6, 13, 'broken');
  tower(-27, 2, 3.0, 11, 'broken');
  tower(3, 8, 2.1, 19, 'spire');
  add(new BoxGeometry(17, 15, 11), 3, 7.5, 1);
  add(new ConeGeometry(9.6, 7, 4).rotateY(Math.PI / 4).scale(1.05, 1, 0.7), 3, 18.5, 1);
  wall(-27, 2, -15, 5, 8);
  wall(-15, 5, 8, 10, 9);
  wall(8, 10, 27, 6, 8);
  wall(27, 6, 38, -2, 5);
  const rock = new ConeGeometry(52, 26, 48, 8, true).toNonIndexed();
  const at = rock.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const rough = 1 + 0.12 * Math.sin(x * 0.4 + z * 0.3) + 0.07 * Math.sin(x * 1.1 - z * 0.9 + y);
    at.setXYZ(i, x * rough, Math.min(0.4, y - 13 + 12), z * rough);
  }
  for (const part of parts) part.deleteAttribute('uv');
  rock.deleteAttribute('uv');
  const geometry = mergeGeometries([...parts, rock])!;
  geometry.computeVertexNormals();
  const material = new MeshLambertNodeMaterial();
  const courses = smoothstep(0.86, 0.95, fract(positionLocal.y.mul(1.1))).mul(0.25);
  const stain = mx_fractal_noise_float(positionLocal.mul(vec3(0.5, 0.14, 0.5)), 4).mul(0.35).add(0.85);
  const stone = mix(light.cloudLit, color('#9a8f7f'), 0.55).mul(0.6).mul(stain).mul(float(1).sub(courses));
  const hill = light.grassMiddle.mul(mx_fractal_noise_float(positionLocal.mul(0.3), 3).mul(0.4).add(0.65));
  material.colorNode = mix(hill, stone, smoothstep(-0.6, 0.5, positionLocal.y));
  const group = new Group();
  group.add(new Mesh(geometry, inked(material, 0.6)));
  return group;
}

/** The edge of the woods, on the right, some of it already turning. */
export function woods(): Mesh {
  const random = seeded(301);
  const shapes: BufferGeometry[] = [];
  const at = new Vector3();
  const shade = new Color();
  for (let i = 0; i < 46; i++) {
    const deep = random();
    const z = 34 - i * 3.6 + random() * 3;
    const x = 44 + deep * 34 + Math.sin(i * 0.5) * 6;
    const size = 3.2 + random() * 3.4;
    const base = groundHeight(x, z);
    shade.set(random() < 0.3 ? '#a5531c' : random() < 0.4 ? '#7a6a1f' : '#2c3f22').multiplyScalar(0.7 + random() * 0.5);
    for (let k = 0; k < 6; k++) {
      const clump = new IcosahedronGeometry(size * (0.42 + random() * 0.3), 3);
      const p = clump.getAttribute('position');
      const shift = random() * 9;
      for (let v = 0; v < p.count; v++) {
        at.fromBufferAttribute(p, v);
        const n = 1 + 0.16 * Math.sin(at.x * 2.7 + shift) * Math.sin(at.y * 3.1) + 0.12 * Math.sin(at.z * 5.3 + at.x * 4.1 + shift);
        p.setXYZ(v, at.x * n, at.y * n * 0.86, at.z * n);
      }
      clump.translate(x + (random() - 0.5) * size, base + size * (0.45 + random() * 1.15), z + (random() - 0.5) * size);
      clump.deleteAttribute('uv');
      clump.setAttribute('color', new Float32BufferAttribute(Array.from({ length: p.count }, () => [shade.r, shade.g, shade.b]).flat(), 3));
      shapes.push(clump);
    }
  }
  const geometry = mergeGeometries(shapes)!;
  geometry.computeVertexNormals();
  const material = new MeshLambertNodeMaterial();
  const leaves = mx_fractal_noise_float(positionWorld.mul(1.5), 4);
  const own2 = attribute<'vec3'>('color', 'vec3');
  material.colorNode = own2.mul(mix(float(0.25), float(1.7), smoothstep(-0.25, 0.4, leaves)));
  return new Mesh(geometry, inked(material, 0));
}

/** The river, on the left: a strip of sky lying in the grass. */
export function river(): Mesh {
  const positions: number[] = [];
  const index: number[] = [];
  const steps = 80;
  for (let i = 0; i <= steps; i++) {
    const z = 60 - i * 5;
    const x = -38 - 10 * Math.sin(i * 0.17) + Math.sin(i * 0.5) * 2 - i * 0.55;
    const wide = 5 + Math.sin(i * 0.3) * 1.6;
    const y = Math.max(groundHeight(x - wide, z), groundHeight(x + wide, z), groundHeight(x, z)) + 0.06;
    positions.push(x - wide, y, z, x + wide, y, z);
    if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const material = new MeshBasicNodeMaterial({ side: DoubleSide });
  const ripple = mx_fractal_noise_float(vec3(positionWorld.x.mul(0.5), positionWorld.z.mul(0.14), beat.mul(0.25)), 3);
  material.colorNode = mix(light.skyLow, light.glow, smoothstep(-0.2, 0.35, ripple));
  return new Mesh(geometry, inked(material, 0));
}
