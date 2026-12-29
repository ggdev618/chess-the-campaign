// Flames, sparks and coals.
import { ConeGeometry, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicNodeMaterial, Object3D, SphereGeometry } from 'three/webgpu';
import { color, float, fract, instanceIndex, mix, mx_noise_float, positionLocal, positionWorld, sin, smoothstep, vec3 } from 'three/tsl';
import { beat } from './light.ts';
import { inked } from './material.ts';

/** Flames, and sparks going up from them. */
export function fire(x: number, y: number, z: number, size = 1): Group {
  const flame = new MeshBasicNodeMaterial({ fog: false, side: DoubleSide });
  const own = float(instanceIndex).mul(2.399);
  const up = positionLocal.y;
  const lick = sin(beat.mul(9).add(own.mul(3)).add(up.mul(5))).mul(up).mul(0.13);
  flame.positionNode = positionLocal.add(vec3(lick, sin(beat.mul(7).add(own.mul(5))).mul(up).mul(0.22), lick.mul(0.6)));
  flame.colorNode = mix(color('#ffc060').mul(2.6), color('#ff4a0c').mul(1.5), smoothstep(-0.05, 0.6, up));
  const flames = new InstancedMesh(new ConeGeometry(0.13, 0.9, 9, 7).translate(0, 0.4, 0), inked(flame, 0), 16);
  const stand = new Object3D();
  for (let i = 0; i < 16; i++) {
    const angle = i * 2.4;
    const out = 0.09 * Math.sqrt(i) * 1.15;
    stand.position.set(Math.cos(angle) * out, -0.15, Math.sin(angle) * out);
    stand.scale.set(1.15 - out, (1.35 - out * 2) * (0.8 + 0.4 * ((i * 7) % 5) / 5), 1.15 - out);
    stand.updateMatrix();
    flames.setMatrixAt(i, stand.matrix);
  }
  const spark = new MeshBasicNodeMaterial({ fog: false });
  const life = fract(beat.mul(sin(own).mul(0.07).add(0.2)).add(own));
  spark.positionNode = positionLocal.mul(life.oneMinus()).add(vec3(sin(own.mul(7)).mul(0.25).add(sin(beat.mul(1.3).add(own)).mul(0.3).mul(life)), life.mul(3.4), sin(own.mul(11)).mul(0.25)));
  spark.colorNode = mix(color('#ffb050').mul(5), color('#ff3a08').mul(2), life);
  const sparks = new InstancedMesh(new IcosahedronGeometry(0.009, 0), inked(spark, 0), 46);
  for (let i = 0; i < 46; i++) sparks.setMatrixAt(i, stand.matrix.identity());
  const coals = new MeshBasicNodeMaterial({ fog: false });
  coals.colorNode = mix(color('#ff5a10').mul(2.2), color('#140402'), smoothstep(-0.2, 0.25, mx_noise_float(positionWorld.mul(9).add(vec3(0, beat.mul(0.2), 0)))));
  const heap = new Mesh(new SphereGeometry(1, 24, 14).scale(0.46, 0.2, 0.46).translate(0, -0.2, 0), inked(coals, 0));
  for (const one of [flames, sparks]) one.frustumCulled = false;
  // Everything moves by how high it is above the coals, so it is made around them, and then put in its place.
  const all = new Group().add(flames, sparks, heap);
  all.position.set(x, y, z);
  all.scale.setScalar(size);
  return all;
}
