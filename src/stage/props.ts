// Things that people carry, plant or leave behind.
import { ConeGeometry, BoxGeometry, CapsuleGeometry, CatmullRomCurve3, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardNodeMaterial, PlaneGeometry, SphereGeometry, TubeGeometry, Vector3 } from 'three/webgpu';
import { positionLocal, sin, uv, vec3 } from 'three/tsl';
import type { Item } from '../story/scene.ts';
import { clothesOf, helmet, weapon } from './gear.ts';
import { beat } from './light.ts';
import { cloth, inked } from './material.ts';

/** People who belong together wear the same colour, here and on the board. */
export const RIBBONS = ['#f0b41e', '#ee3346', '#1fa2ee', '#4fc23a'] as const;
const ribbons = RIBBONS.map((color) => {
  const material = new MeshStandardNodeMaterial({ color, roughness: 0.9, metalness: 0, side: DoubleSide, emissive: color, emissiveIntensity: 0.07 });
  return inked(material, 1);
});
/** Tied round an upper arm that hangs down -y, with two loose ends. */
export function ribbon(kind: number, out: number): Group {
  const material = ribbons[kind % ribbons.length]!;
  const band = new Mesh(new CylinderGeometry(0.076, 0.073, 0.062, 26, 1, true), material);
  band.position.y = -0.17;
  const ends = [0, 1].map((i) => {
    const end = new Mesh(new PlaneGeometry(0.04, 0.27 - i * 0.05).translate(0, -0.135, 0), material);
    end.position.set(out * 0.08, -0.19, 0.012 - i * 0.03);
    end.rotation.set(0.12 - i * 0.3, Math.PI / 2, out * 0.16);
    return end;
  });
  return new Group().add(band, ...ends);
}

const tube = (points: [number, number, number][], thick: number) => new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), 40, thick, 8);
/**
 * A drawn bow. It is built round its arrow, which points up +y: the right hand holds the string at
 * the origin, and the left hand holds the bow at `BOW_REACH`.
 */
export const BOW_REACH = 0.58;
export function bow(black: boolean): Group {
  const w = clothesOf(black);
  const all = new Group();
  const y = BOW_REACH + 0.02;
  const tips = 0.72;
  const back = 0.24;
  const add = (mesh: Mesh) => { all.add(mesh); return mesh; };
  add(new Mesh(tube([[0, y - back, -tips], [0, y - 0.05, -tips * 0.6], [0, y + 0.02, -0.14], [0, y, 0], [0, y + 0.02, 0.14], [0, y - 0.05, tips * 0.6], [0, y - back, tips]], 0.0135), w.wood));
  add(new Mesh(new CylinderGeometry(0.019, 0.019, 0.13, 10).rotateX(Math.PI / 2).translate(0, y, 0), w.leather));
  for (const side of [-1, 1]) add(new Mesh(tube([[0, y - back, side * tips], [0, (y - back) / 2, side * tips * 0.5], [0, 0, 0]], 0.0028), w.wood));
  all.add(arrow(black));
  return all;
}
/** Points up +y, with its tail at the origin. */
export function arrow(black: boolean): Group {
  const w = clothesOf(black);
  const shaft = new Mesh(new CylinderGeometry(0.0055, 0.0055, 0.76, 8).translate(0, 0.38, 0), w.wood);
  const head = new Mesh(new CylinderGeometry(0.0005, 0.013, 0.06, 8).translate(0, 0.79, 0), w.plate);
  const feathers = [0, 1, 2].map((i) => new Mesh(new PlaneGeometry(0.034, 0.1).translate(0.018, 0.07, 0).rotateY((i / 3) * Math.PI * 2), w.cloth));
  return new Group().add(shaft, head, ...feathers);
}

/** Small things, to be held in an open left hand. */
export function keepsake(item: Item): Group {
  const wood = clothesOf(false).wood;
  const all = new Group();
  const add = (mesh: Mesh) => { all.add(mesh); };
  if (item === 'horse') {
    add(new Mesh(new CapsuleGeometry(0.026, 0.085, 6, 14).rotateZ(Math.PI / 2), wood));
    add(new Mesh(new CapsuleGeometry(0.016, 0.05, 6, 12).rotateZ(-0.6).translate(0.066, 0.045, 0), wood));
    add(new Mesh(new CapsuleGeometry(0.014, 0.034, 6, 12).rotateZ(1.25).translate(0.1, 0.066, 0), wood));
    for (const x of [-0.045, 0.045]) for (const z of [-0.014, 0.014]) add(new Mesh(new CylinderGeometry(0.0075, 0.0085, 0.075, 8).translate(x, -0.05, z), wood));
    add(new Mesh(new BoxGeometry(0.15, 0.01, 0.055).translate(0, -0.09, 0), wood));
  } else if (item === 'shoe') {
    const { leather } = clothesOf(false);
    add(new Mesh(new CapsuleGeometry(0.028, 0.075, 8, 16).rotateZ(Math.PI / 2).scale(1, 0.7, 0.9), leather));
    add(new Mesh(new CylinderGeometry(0.027, 0.03, 0.05, 16, 1, true).translate(-0.036, 0.03, 0), leather));
    add(new Mesh(new BoxGeometry(0.14, 0.008, 0.052).translate(0, -0.021, 0), wood));
  } else {
    helmet('pawn', all, clothesOf(false), (to, shape, material, x = 0, y = 0, z = 0) => { const mesh = new Mesh(shape, material); mesh.position.set(x, y, z); to.add(mesh); return mesh; });
  }
  all.scale.setScalar(item === 'helmet' ? 0.95 : 1.35);
  all.traverse((o) => { if (o instanceof Mesh) o.castShadow = o.receiveShadow = true; });
  return all;
}

/** A sword in the ground with a helmet on it, where somebody died. */
export function grave(black: boolean): Group {
  const w = clothesOf(black);
  const all = new Group();
  const sword = new Group();
  weapon('knight', sword, w, (to, shape, material, x = 0, y = 0, z = 0) => { const mesh = new Mesh(shape, material); mesh.position.set(x, y, z); to.add(mesh); return mesh; });
  sword.rotation.x = Math.PI;
  sword.position.y = 0.78;
  const hat = new Group();
  helmet('pawn', hat, w, (to, shape, material, x = 0, y = 0, z = 0) => { const mesh = new Mesh(shape, material); mesh.position.set(x, y, z); to.add(mesh); return mesh; });
  hat.position.y = 0.77;
  hat.rotation.set(0.16, 0.5, 0.12);
  const earth = new Mesh(new SphereGeometry(1, 28, 12).scale(0.42, 0.13, 0.85).translate(0, -0.03, 0.75), w.leather);
  all.add(sword, hat, earth);
  all.traverse((o) => { if (o instanceof Mesh) o.castShadow = o.receiveShadow = true; });
  return all;
}

/** A banner on a pole, moving in the wind. */
export function standard(black: boolean): Group {
  const w = clothesOf(black);
  const flag = cloth(black ? w.color : [0.3, 0.03, 0.26], { worn: 0.3 });
  const share = uv().x;
  flag.positionNode = positionLocal.add(vec3(0, sin(share.mul(5).sub(beat.mul(3))).mul(share).mul(0.05), sin(share.mul(7).sub(beat.mul(4.4))).mul(share).mul(0.12)));
  const all = new Group().add(
    new Mesh(new CylinderGeometry(0.02, 0.026, 3.3, 12).translate(0, 1.6, 0), w.wood),
    new Mesh(new SphereGeometry(0.05, 14, 10).translate(0, 3.28, 0), w.trim),
    new Mesh(new PlaneGeometry(1.25, 0.85, 26, 8).translate(0.63, 2.72, 0), flag),
  );
  all.rotation.z = -0.03;
  all.traverse((o) => { if (o instanceof Mesh) o.castShadow = o.receiveShadow = true; });
  return all;
}

/** The iron grating that closes a gateway. */
export function portcullis(): Group {
  const { dark } = clothesOf(true);
  const all = new Group();
  for (let i = 0; i < 8; i++) {
    const x = -1.33 + i * 0.38;
    all.add(new Mesh(new BoxGeometry(0.07, 3.9, 0.05).translate(x, 2.1, 0), dark), new Mesh(new ConeGeometry(0.055, 0.2, 4).rotateX(Math.PI).translate(x, 0.08, 0), dark));
  }
  for (let i = 0; i < 9; i++) all.add(new Mesh(new BoxGeometry(2.8, 0.065, 0.075).translate(0, 0.42 + i * 0.44, 0), dark));
  all.traverse((o) => { if (o instanceof Mesh) o.castShadow = o.receiveShadow = true; });
  return all;
}
