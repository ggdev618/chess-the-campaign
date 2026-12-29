// Shared ways of painting surfaces.
import { MeshStandardNodeMaterial, type Node, type NodeMaterial } from 'three/webgpu';
import {
  cameraPosition, dot, float, max, mix, mrt, mx_fractal_noise_float, mx_noise_vec3, normalView,
  normalWorld, positionLocal, positionWorld, reflect, sin, smoothstep, uv, vec3, vec4,
} from 'three/tsl';
import { light } from './light.ts';
import { farColor } from './sky.ts';

/** Tells the filter which way this surface faces, so it can darken corners. */
export function inked<M extends NodeMaterial>(material: M, amount: number): M {
  material.mrtNode = mrt({ shape: vec4(normalView.mul(0.5).add(0.5), amount) });
  return material;
}

/** Blotches that stay on a surface as it moves, from about -1 to 1. */
export const blotch = (scale: number, detail = 3) => mx_fractal_noise_float(positionLocal.mul(scale), detail);

/** What a polished surface sees when it looks along `way`: the real sky and country all round, and dark ground under them. */
export function reflectedLand(way: Node<'vec3'>, blur = 2.5): Node<'vec3'> {
  const up = way.y;
  const country = farColor(vec3(way.x, up.max(-0.1), way.z).normalize() as Node<'vec3'>, blur);
  const below = light.fromGround.mul(smoothstep(-0.05, -0.8, up).mul(0.35).add(0.12));
  const outside = mix(below, country, smoothstep(-0.16, 0.0, up));
  return mix(light.haze.mul(0.4), outside, light.outdoors) as Node<'vec3'>;
}

/** Worked metal: it shows what is around it, blurred by wear, with small dents, scratches and dirt. */
export function steel({ shine = 1, tint = [0.6, 0.6, 0.59], dents = 1, rough = 0.38 }: { shine?: number; tint?: [number, number, number]; dents?: number; rough?: number } = {}) {
  const material = new MeshStandardNodeMaterial({ metalness: 1 });
  const wobble = mx_noise_vec3(positionLocal.mul(10)).mul(0.09 * dents).add(mx_noise_vec3(positionLocal.mul(34)).mul(0.05 * dents));
  const facing = normalWorld.add(wobble).normalize();
  const eye = positionWorld.sub(cameraPosition).normalize();
  const dirt = smoothstep(-0.25, 0.4, blotch(9, 4)).mul(0.4).add(0.6);
  const scratch = smoothstep(0.36, 0.44, mx_fractal_noise_float(positionLocal.mul(vec3(60, 9, 60)), 2)).mul(0.2);
  const rim = float(1).sub(max(dot(eye.negate(), facing), 0)).pow(4).mul(0.35);
  const base = vec3(...tint).mul(dirt.sub(scratch));
  material.colorNode = base;
  material.roughnessNode = dirt.oneMinus().mul(0.5).add(scratch).add(rough);
  material.emissiveNode = reflectedLand(reflect(eye, facing) as Node<'vec3'>, 2 + rough * 6).mul(mix(base, vec3(1), rim)).mul(shine * 0.9);
  return inked(material, 1);
}

/** Cloth and leather: flat colour with worn patches. */
export function cloth(color: [number, number, number], { worn = 0.35, weave = 0 } = {}) {
  const material = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.92, side: 2 });
  const patches = blotch(7, 4).mul(worn).add(1);
  const thread = weave ? sin(uv().x.mul(weave)).mul(sin(uv().y.mul(weave * 0.7))).mul(0.08).add(1) : float(1);
  material.colorNode = vec3(...color).mul(patches).mul(thread);
  return inked(material, 1);
}
