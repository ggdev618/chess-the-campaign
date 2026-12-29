// Flames, coals and smoke, as they look by day.
import { AdditiveBlending, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, PlaneGeometry, SphereGeometry, type Node } from 'three/webgpu';
import { abs, cameraPosition, color, cos, float, fract, instanceIndex, mix, modelWorldMatrix, mx_fractal_noise_float, mx_noise_float, positionLocal, positionWorld, sin, smoothstep, uv, varying, vec3, vec4 } from 'three/tsl';
import { beat, light } from './light.ts';
import { inked } from './material.ts';

/** Glowing coals that breathe. */
export function coals(): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ fog: false });
  material.colorNode = mix(color('#ff5a10').mul(2.2), color('#1a0c08'), smoothstep(-0.25, 0.12, mx_noise_float(positionWorld.mul(9).add(vec3(0, beat.mul(0.2), 0)))));
  return inked(material, 0);
}

/** Flames, and sparks going up from them. */
export function fire(x: number, y: number, z: number, size = 1): Group {
  const flame = new MeshBasicNodeMaterial({ fog: false, side: DoubleSide, transparent: true, depthWrite: false, blending: AdditiveBlending });
  const up = uv().y;
  const own = float(instanceIndex).mul(3.7);
  const across = uv().x.sub(0.5);
  const lick = mx_fractal_noise_float(vec3(across.mul(5).add(own), up.mul(2.6).sub(beat.mul(1.9)), beat.mul(0.5).add(own)), 3) as Node<'float'>;
  // Wide and solid at the foot, torn into tongues further up.
  const body = float(0.5).sub(abs(across.add(lick.mul(0.24).mul(up)))).mul(2).sub(up.mul(0.95)).add(lick.mul(0.75).mul(up.add(0.25)));
  const heat = smoothstep(0.02, 0.62, body).mul(smoothstep(0, 0.08, up));
  flame.colorNode = mix(color('#ff3c06').mul(1.3), color('#ffc86a').mul(3.4), heat.pow(1.5));
  flame.opacityNode = smoothstep(0.0, 0.3, heat).mul(0.85);
  const flames = new InstancedMesh(new PlaneGeometry(1.0, 1.35).translate(0, 0.42, 0), inked(flame, 0), 3);
  for (let i = 0; i < 3; i++) flames.setMatrixAt(i, new Matrix4().makeRotationY((i / 3) * Math.PI));
  const spark = new MeshBasicNodeMaterial({ fog: false });
  const each = float(instanceIndex).mul(2.399);
  const life = fract(beat.mul(sin(each).mul(0.07).add(0.2)).add(each));
  spark.positionNode = positionLocal.mul(life.oneMinus()).add(vec3(sin(each.mul(7)).mul(0.25).add(sin(beat.mul(1.3).add(each)).mul(0.3).mul(life)), life.mul(3), sin(each.mul(11)).mul(0.25)));
  spark.colorNode = mix(color('#ffb050').mul(4), color('#ff3a08').mul(1.5), life);
  const sparks = new InstancedMesh(new IcosahedronGeometry(0.008, 0), inked(spark, 0), 26);
  for (let i = 0; i < 26; i++) sparks.setMatrixAt(i, new Matrix4());
  const heap = new Mesh(new SphereGeometry(1, 24, 14).scale(0.46, 0.2, 0.46).translate(0, -0.2, 0), coals());
  for (const one of [flames, sparks]) { one.frustumCulled = false; one.renderOrder = 12; }
  // Everything moves by how high it is above the coals, so it is made around them, and then put in its place.
  const all = new Group().add(flames, sparks, heap, smoke(0, 0.7, 0, 5, 0.34));
  all.position.set(x, y, z);
  all.scale.setScalar(size);
  return all;
}

/** Smoke that goes up and leans with the wind. It turns toward the camera. */
export function smoke(x: number, y: number, z: number, tall = 9, thick = 0.5): Mesh {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
  const up = positionLocal.y.div(tall).clamp(0, 1);
  // It stands upright, at right angles to the line of sight.
  const root = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz;
  const eye = cameraPosition.sub(root);
  const side = vec3(eye.z, 0, eye.x.negate()).normalize();
  const wide = up.pow(0.8).mul(tall * 0.42).add(tall * 0.05);
  material.positionNode = side.mul(positionLocal.x.mul(wide)).add(vec3(up.pow(1.6).mul(tall * 0.3).add(sin(up.mul(5).sub(beat.mul(0.5))).mul(up).mul(tall * 0.03)), positionLocal.y, 0));
  const height = varying(up);
  const across = uv().x.sub(0.5);
  const puffs = mx_fractal_noise_float(vec3(across.mul(3.2).mul(height.add(0.4)), height.mul(4.6).sub(beat.mul(0.32)), beat.mul(0.07).add(x)), 4).mul(0.9).add(0.55) as Node<'float'>;
  const round = cos(across.mul(Math.PI)).max(0);
  material.opacityNode = smoothstep(0.18, 0.95, puffs.mul(round).mul(1.25)).mul(smoothstep(0, 0.1, height)).mul(smoothstep(1, 0.45, height)).mul(thick);
  material.colorNode = mix(vec3(0.05, 0.05, 0.055), light.fromSky.mul(0.62), puffs.mul(0.55).add(height.mul(0.4)).clamp(0, 1)) as Node<'vec3'>;
  const mesh = new Mesh(new PlaneGeometry(1, tall, 1, 16).translate(0, tall / 2, 0), inked(material, 0));
  mesh.position.set(x, y, z);
  mesh.frustumCulled = false;
  mesh.renderOrder = 13;
  return mesh;
}
