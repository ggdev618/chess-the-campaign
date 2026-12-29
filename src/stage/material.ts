// Shared ways of painting surfaces.
import { MeshStandardNodeMaterial, type Node, type NodeMaterial } from 'three/webgpu';
import {
  attribute, cameraPosition, dot, float, floor, fract, max, mix, mrt, mx_fractal_noise_float, mx_noise_vec3, normalView,
  normalWorld, positionLocal, positionWorld, reflect, sin, smoothstep, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { light } from './light.ts';

/** Tells the filter which way this surface faces, so it can darken corners. */
export function inked<M extends NodeMaterial>(material: M, amount: number): M {
  material.mrtNode = mrt({ shape: vec4(normalView.mul(0.5).add(0.5), amount) });
  return material;
}

/** Blotches that stay on a surface as it moves, from about -1 to 1. */
export const blotch = (scale: number, detail = 3) => mx_fractal_noise_float(positionLocal.mul(scale), detail);

/** What a polished surface sees when it looks along `way`: sky, a dark horizon line, then grass. */
export function reflectedLand(way: Node<'vec3'>): Node<'vec3'> {
  const up = way.y;
  const sky = mix(light.skyLow, light.skyHigh, smoothstep(0.1, 0.8, up));
  const cloud = smoothstep(0.02, 0.2, up).mul(smoothstep(0.62, 0.3, up));
  const bright = mix(sky.mul(0.8), light.cloudLit.mul(1.7), cloud);
  // Just under the horizon it is almost black. That line is what makes metal look like metal.
  const ground = mix(light.shadows.mul(0.16), light.grassMiddle.mul(0.55), smoothstep(-0.25, -0.95, up));
  return mix(ground, bright, smoothstep(-0.05, 0.03, up)) as Node<'vec3'>;
}

/** Plate armour, painted the way a painter would: hard-edged patches of sky and ground. */
export function steel({ shine = 1, tint = [0.86, 0.9, 0.97], dents = 1 }: { shine?: number; tint?: [number, number, number]; dents?: number } = {}) {
  const material = new MeshStandardNodeMaterial({ metalness: 0.75, roughness: 0.34 });
  const wobble = mx_noise_vec3(positionLocal.mul(10)).mul(0.2 * dents).add(mx_noise_vec3(positionLocal.mul(30)).mul(0.1 * dents));
  const facing = normalWorld.add(wobble).normalize();
  const eye = positionWorld.sub(cameraPosition).normalize();
  const seen = reflectedLand(reflect(eye, facing) as Node<'vec3'>);
  const dirt = smoothstep(-0.25, 0.4, blotch(9, 4)).mul(0.55).add(0.45);
  const scratch = smoothstep(0.36, 0.44, mx_fractal_noise_float(positionLocal.mul(vec3(60, 9, 60)), 2)).mul(0.35);
  const toLight = smoothstep(-0.35, 0.6, dot(facing, light.sunFrom)).mul(0.86).add(0.14);
  const edge = float(1).sub(max(dot(eye.negate(), facing), 0)).pow(3).mul(0.25);
  material.colorNode = vec3(...tint).mul(0.4).mul(dirt);
  material.emissiveNode = seen.mul(vec3(...tint)).mul(dirt.add(scratch)).mul(toLight).mul(0.85 * shine).add(light.cloudLit.mul(edge).mul(toLight).mul(shine * 0.4));
  return inked(material, 1);
}

/** Cloth in one clean colour, darker the deeper it lies in a fold. */
export function drape(color: [number, number, number]) {
  const material = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.95, side: 2 });
  const depth = attribute<'float'>('depth', 'float');
  const worn = blotch(5, 4).mul(0.22).add(1);
  material.colorNode = vec3(...color).mul(mix(float(0.02), float(1), smoothstep(0.12, 0.85, depth))).mul(worn);
  return inked(material, 1);
}

/** Mail: rows of rings, dark between them. */
export function mail(rings: [around: number, down: number]) {
  const material = new MeshStandardNodeMaterial({ metalness: 0.5, roughness: 0.5 });
  const at = uv().mul(vec2(...rings));
  const shifted = vec2(at.x.add(floor(at.y).mod(2).mul(0.5)), at.y);
  const cell = fract(shifted).sub(0.5);
  const away = cell.length();
  const ring = smoothstep(0.12, 0.3, away).mul(smoothstep(0.56, 0.4, away));
  const lit = smoothstep(-0.5, 0.9, normalWorld.y.add(cell.y.mul(-0.8)));
  material.colorNode = mix(vec3(0.012, 0.014, 0.02), vec3(0.3, 0.33, 0.38), ring);
  material.emissiveNode = light.cloudLit.mul(ring).mul(lit).mul(0.42);
  return inked(material, 0.7);
}

/** Cloth and leather: flat colour with worn patches. */
export function cloth(color: [number, number, number], { worn = 0.35, weave = 0 } = {}) {
  const material = new MeshStandardNodeMaterial({ metalness: 0, roughness: 0.92, side: 2 });
  const patches = blotch(7, 4).mul(worn).add(1);
  const thread = weave ? sin(uv().x.mul(weave)).mul(sin(uv().y.mul(weave * 0.7))).mul(0.08).add(1) : float(1);
  material.colorNode = vec3(...color).mul(patches).mul(thread);
  return inked(material, 1);
}
