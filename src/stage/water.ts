// Moving water: it shows the sky and the far bank, and lets you see down into it where you look straight at it.
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import { cameraPosition, dot, float, mix, mx_noise_float, positionWorld, reflect, smoothstep, vec2, vec3 } from 'three/tsl';
import { beat, light } from './light.ts';
import { inked } from './material.ts';
import { farColor } from './sky.ts';

/** `size` is how long the ripples are, in metres. */
export function water(size = 1, deep: [number, number, number] = [0.018, 0.035, 0.03]): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial();
  const at = positionWorld.xz.div(size) as Node<'vec2'>;
  const wave = (stretch: Node<'vec2'>, speed: number, from: number) => mx_noise_float(vec3(at.mul(stretch).add(vec2(beat.mul(speed), from)), beat.mul(0.35))) as Node<'float'>;
  const slope = vec2(
    wave(vec2(0.7, 2.1), 0.4, 0).add(wave(vec2(2.3, 5.9), 0.7, 4).mul(0.6)),
    wave(vec2(0.6, 2.4), 0.35, 9).add(wave(vec2(2.1, 6.7), 0.6, 13).mul(0.6)),
  );
  const eye = positionWorld.sub(cameraPosition);
  const away = eye.length();
  const calm = smoothstep(60, 3, away).mul(0.85).add(0.15);
  const facing = vec3(slope.x.mul(0.075).mul(calm), 1, slope.y.mul(0.11).mul(calm)).normalize();
  const way = eye.normalize();
  const back = reflect(way, facing) as Node<'vec3'>;
  const seen = farColor(vec3(back.x, back.y.max(0.01), back.z).normalize() as Node<'vec3'>, 0.8);
  // Looking along water you see what is reflected in it. Looking down you see into it.
  const share = float(1).sub(dot(way.negate(), facing).clamp(0, 1)).pow(4).mul(0.94).add(0.05);
  const glint = dot(back, light.sunFrom).max(0).pow(380).mul(9);
  material.colorNode = mix(vec3(...deep).mul(light.skyPower.add(0.6)), seen, share).add(light.sun.mul(glint)) as Node<'vec3'>;
  return inked(material, 0);
}
