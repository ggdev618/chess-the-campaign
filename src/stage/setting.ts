// A toolbox for putting a place together: rocks, cut stones, trees, plants and the ground under them.
import {
  BufferGeometry, Euler, Group, InstancedMesh, Matrix4, Mesh, MeshLambertNodeMaterial, Object3D, PlaneGeometry, Quaternion, Vector3,
  type Material, type Node, type Texture,
} from 'three/webgpu';
import { attribute, float, mix, normalMap, normalWorld, output, positionLocal, positionWorld, sin, smoothstep, texture, transformNormalToView, uv, vec3, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seeded } from '../random.ts';
import { beat, light } from './light.ts';
import { inked } from './material.ts';
import { cut, dressed, ivyLeaf, leafy, mossy, scanned, toned, type Three } from './pieces.ts';
import type { Scan, Scans, Surface } from './scans.ts';
import { cloudsAt } from './noise.ts';
import { loft } from './shape.ts';
import { beyond, melting } from './sky.ts';
import sheet from './trees.json' with { type: 'json' };

export type Height = (x: number, z: number) => number;
export interface Spot { at: Vector3; size: number }

export class Setting {
  readonly group = new Group();
  readonly random: () => number;
  private readonly scans: Scans;
  private readonly height: Height;
  private readonly piles = new Map<Texture, { scan: Scan; shapes: BufferGeometry[] }>();
  private readonly stones: BufferGeometry[] = [];
  private readonly wood: BufferGeometry[] = [];

  /** Moss and colour of the cut stone. */
  private readonly look: { moss: number; tint: Three };

  constructor(scans: Scans, seed: number, height: Height, look: { moss: number; tint: Three } = { moss: 0.6, tint: [1, 1, 1] }) {
    this.look = look;
    this.scans = scans;
    this.height = height;
    this.random = seeded(seed);
  }

  between(low: number, high: number): number { return low + (high - low) * this.random(); }

  add(shape: BufferGeometry, material: Material, order = 3, shadows = true): Mesh {
    const mesh = new Mesh(shape, material);
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.renderOrder = order;
    this.group.add(mesh);
    return mesh;
  }

  /** `y` is measured from the ground. */
  rock(scan: Scan, [x, y, z]: Three, size: number | Three, turn: Three = [0, this.random() * 6, 0], tone = this.between(0.85, 1.1)): void {
    const scale = typeof size === 'number' ? new Vector3(size, size, size) : new Vector3(...size);
    const shape = toned(scan.shape.clone(), tone).applyMatrix4(new Matrix4().compose(new Vector3(x, this.height(x, z) + y, z), new Quaternion().setFromEuler(new Euler(...turn)), scale));
    const pile = this.piles.get(scan.color) ?? { scan, shapes: [] };
    pile.shapes.push(shape);
    this.piles.set(scan.color, pile);
  }
  stone([x, y, z]: Three, size: Three, turn: Three = [0, 0, 0], tone = this.between(0.75, 1.05), worn = 1.2, fine = 18): void {
    this.stones.push(cut(this.random, [x, this.height(x, z) + y, z], size, turn, tone, worn, fine));
  }
  /** Any shape at all, made of the same stone. Measured from zero, not from the ground. */
  carved(shape: BufferGeometry, tone = 0.9): void {
    for (const name of Object.keys(shape.attributes)) if (name !== 'position' && name !== 'normal') shape.deleteAttribute(name);
    if (!shape.index) shape.setIndex([...Array(shape.getAttribute('position').count).keys()]);
    this.stones.push(toned(shape, tone));
  }

  /** A tree trunk that spreads into roots at the foot. It goes up out of the picture. */
  trunk(x: number, z: number, thick: number, tall = 9, lean: [number, number] = [this.between(-0.05, 0.05), this.between(-0.04, 0.04)]): void {
    const shift = this.random() * 9;
    const ground = this.height(x, z);
    const roots = 5 + Math.floor(this.random() * 3);
    const near = thick > 0.2 && Math.hypot(x, z) < 9;
    const shape = loft([
      { y: -0.3, wide: thick * 1.5, deep: thick * 1.5 }, { y: 0.1, wide: thick * 1.25, deep: thick * 1.25 }, { y: 0.55, wide: thick, deep: thick }, { y: 1.6, wide: thick * 0.88, deep: thick * 0.88 },
      { y: tall * 0.6, wide: thick * 0.7, deep: thick * 0.7 }, { y: tall, wide: thick * 0.45, deep: thick * 0.45 },
    ], {
      around: near ? 72 : 24, up: near ? 70 : 24,
      push: (turn, along) => {
        const a = turn * Math.PI * 2;
        const foot = Math.max(0, 1 - along * tall / 1.1);
        return thick * (0.75 * foot * foot * Math.max(0, Math.cos(a * roots + shift)) ** 2 + 0.07 * Math.sin(a * 3 + shift + along * 5) + 0.035 * Math.sin(a * 11 + along * 23 + shift));
      },
      move: (p) => { p.x += lean[0] * p.y + 0.06 * Math.sin(p.y * 0.9 + shift); p.z += lean[1] * p.y; },
    });
    const at = shape.getAttribute('uv');
    for (let i = 0; i < at.count; i++) at.setXY(i, at.getX(i) * Math.max(1, Math.round(thick * 7)), at.getY(i) * tall * 0.55);
    this.wood.push(toned(shape.translate(x, ground, z), this.between(0.75, 1.05)));
  }
  /** A bare limb from one point to another, sagging or rising in the middle. */
  limb(from: Three, to: Three, thick: number, rise = 0.3, crooked = 1): void {
    const [a, b] = [new Vector3(...from), new Vector3(...to)];
    const way = b.clone().sub(a);
    const long = way.length();
    const shift = this.random() * 9;
    const shape = loft([{ y: 0, wide: thick, deep: thick }, { y: long * 0.5, wide: thick * 0.6, deep: thick * 0.6 }, { y: long, wide: thick * 0.15, deep: thick * 0.15 }],
      { around: 14, up: 26, move: (p, _, along) => { p.x += Math.sin(along * 7 + shift) * long * 0.03 * crooked; p.z += Math.sin(along * 5 + shift * 2) * long * 0.04 * crooked; } });
    const turned = shape.applyMatrix4(new Matrix4().compose(a, new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.normalize()), new Vector3(1, 1, 1)));
    const at = turned.getAttribute('position');
    const uvs = turned.getAttribute('uv');
    for (let i = 0; i < at.count; i++) {
      const along = uvs.getY(i);
      at.setY(i, at.getY(i) + Math.sin(along * Math.PI) * rise);
      uvs.setY(i, along * long * 0.6);
    }
    turned.computeVertexNormals();
    this.wood.push(toned(turned, 0.8));
  }

  floor(x: number, z: number): Vector3 { return new Vector3(x, this.height(x, z) - 0.02, z); }
  /** Scattered over an area. `where` can refuse a place. */
  scatter(count: number, [left, right, back, front]: [number, number, number, number], size: [number, number], where: (x: number, z: number) => boolean = () => true): Spot[] {
    const found: Spot[] = [];
    for (let i = 0; i < count; i++) {
      const [x, z] = [this.between(left, right), this.between(back, front)];
      if (where(x, z)) found.push({ at: this.floor(x, z), size: this.between(...size) });
    }
    return found;
  }
  private many(shape: BufferGeometry, material: Material, places: Matrix4[], shadows: boolean): void {
    if (!places.length) return;
    const mesh = new InstancedMesh(shape, material, places.length);
    places.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.group.add(mesh);
  }
  plants(kinds: Scan[], tint: Three, bend: number, spots: Spot[], shadows = false): void {
    const material = leafy(kinds[0]!.color, kinds[0]!.bumps, tint, bend);
    const share = kinds.map(() => [] as Matrix4[]);
    const stand = new Object3D();
    for (const { at, size } of spots) {
      stand.position.copy(at);
      stand.rotation.set(this.between(-0.2, 0.2), this.random() * 6.28, this.between(-0.2, 0.2));
      stand.scale.setScalar(size);
      stand.updateMatrix();
      share[Math.floor(this.random() * kinds.length)]!.push(stand.matrix.clone());
    }
    kinds.forEach((scan, i) => this.many(scan.shape, material, share[i]!, shadows));
  }
  /** Loose clumps of leaves round each point. */
  leaves(clumps: { at: Three; wide: number; flat?: 'x' | 'z' }[], each: number, color: Three, size = 0.11): void {
    const material = new MeshLambertNodeMaterial({ side: 2 });
    material.colorNode = vec3(...color).mul(cloudsAt(positionWorld as Node<'vec3'>, 0.6).b.mul(1.2).add(0.4));
    const stand = new Object3D();
    const places: Matrix4[] = [];
    for (const { at, wide, flat } of clumps) {
      for (let i = 0; i < each; i++) {
        const way = new Vector3(this.between(-1, 1), this.between(-0.6, 0.6), this.between(-1, 1));
        // What climbs a wall lies flat against it.
        if (flat) way[flat] *= 0.13 / wide;
        stand.position.set(...at).addScaledVector(way, wide * this.random() ** 0.4);
        stand.rotation.set(this.between(-1, 1), flat ? (flat === 'x' ? Math.PI / 2 : 0) + this.between(-0.9, 0.9) : this.random() * 6.28, this.between(2, 4));
        stand.scale.setScalar(size * this.between(0.6, 1.4));
        stand.updateMatrix();
        places.push(stand.matrix.clone());
      }
    }
    this.many(ivyLeaf(), inked(material, 0.5), places, true);
  }

  /** The ground itself, near and far, made of one scanned surface. */
  ground({ color, bumps }: Surface, tint: Three, { scale = 0.4, moss = 0, dark = 1, reach = 90, own = false, melt = [28, 80] as [number, number] } = {}): Mesh {
    const shape = new PlaneGeometry(1, 1, 200, 200).rotateX(-Math.PI / 2);
    const at = shape.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      const stretch = (n: number) => Math.sign(n) * Math.abs(n * 2) ** 2.2 * reach;
      const [x, z] = [stretch(at.getX(i)), stretch(at.getZ(i))];
      at.setXYZ(i, x, this.height(x, z), z);
    }
    shape.computeVertexNormals();
    const material = new MeshLambertNodeMaterial();
    const place = positionWorld.xz;
    // Two sizes laid over each other, so that the repeats don't show.
    const near = texture(color, place.mul(scale)).rgb;
    const wide = texture(color, place.yx.mul(scale * 0.31)).rgb;
    const share = smoothstep(0.42, 0.58, cloudsAt(positionWorld as Node<'vec3'>, 0.05).g);
    const seen = (own ? mix(near, wide, share) : near.mul(wide.mul(1.1).add(0.35))) as Node<'vec3'>;
    const patches = cloudsAt(positionWorld as Node<'vec3'>, 0.09).r.mul(1.1).add(0.45);
    const earth = (own ? seen.mul(vec3(...tint)).mul(patches.mul(0.5).add(0.5)) : seen.pow(1.4).mul(vec3(...tint)).mul(patches)).mul(dark) as Node<'vec3'>;
    material.colorNode = moss ? mossy(earth, seen.g.oneMinus() as Node<'float'>, moss, 0.4) : earth;
    const lean = texture(bumps, place.mul(scale)).xy.mul(2).sub(1);
    material.normalNode = transformNormalToView(normalWorld.add(vec3(lean.x, 0, lean.y.negate()).mul(0.9)).normalize());
    material.outputNode = vec4(mix(output.rgb, beyond(), melting(...melt).mul(light.outdoors)), 1);
    return this.add(shape, inked(material, 1), 6, false);
  }

  private readonly cards: BufferGeometry[] = [];
  /** A whole tree, photographed from the side. For the distance. Kinds 0 to 2 are firs, and the others have leaves. `y` is the ground, if it isn't the usual. */
  tree(kind: number, x: number, z: number, size = 1, y = this.height(x, z)): void {
    const { left, wide, high, metres } = sheet.cards[kind]!;
    const [h, w] = [metres * size, (metres * size * wide) / high];
    const card = new PlaneGeometry(w, h).translate(0, h / 2, 0);
    const uvs = card.getAttribute('uv');
    const flip = this.random() < 0.5;
    for (let i = 0; i < 4; i++) uvs.setXY(i, (left + (flip ? 1 - uvs.getX(i) : uvs.getX(i)) * wide) / sheet.width, uvs.getY(i) * (high / sheet.height) * 0.995 + 0.003);
    // It faces the cameras, turned a little, and remembers whether it was flipped.
    toned(card, [0.6, 0.62, 0.7, 0.62, 0.62, 1.05, 0.62][kind]! * this.between(0.85, 1.15) * (flip ? -1 : 1));
    this.cards.push(card.rotateY(this.between(-0.3, 0.3)).translate(x, y - 0.08 * size, z));
  }

  /** Puts everything together. Nearest first, so that whatever is hidden behind costs nothing. */
  done(): Group {
    for (const { scan, shapes } of this.piles.values()) this.add(mergeGeometries(shapes)!, scanned(scan.color, scan.bumps, scan.own), /cliff|face/.test(scan.name) ? 5 : 3);
    if (this.stones.length) this.add(mergeGeometries(this.stones)!, dressed(this.scans.stone, this.look.moss, this.look.tint), 2);
    if (this.wood.length) this.add(mergeGeometries(this.wood)!, bark(this.scans.bark), 2);
    if (this.cards.length) this.add(mergeGeometries(this.cards)!, treetops(this.scans.trees), 6);
    return this.group;
  }
}

function bark({ color, bumps }: Surface): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial();
  const seen = texture(color).rgb as Node<'vec3'>;
  const damp = smoothstep(1.6, 0.0, positionWorld.y);
  material.colorNode = mix(mossy(seen.pow(1.7).mul(vec3(0.9, 0.78, 0.7)) as Node<'vec3'>, seen.g.oneMinus() as Node<'float'>, 0.8, 0.5), vec3(0.05, 0.09, 0.02).mul(seen.g.add(0.3)), damp.mul(0.45));
  const bump = normalMap(texture(bumps), float(1.4) as never);
  material.normalNode = bump;
  return inked(material, 1);
}

function treetops({ color, bumps }: Surface): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial({ side: 2 });
  // A little sharper than usual, or the leaves run together.
  const seen = (texture(color) as unknown as { bias(n: number): { rgb: Node<'vec3'>; a: Node<'float'> } }).bias(-1.2);
  const tone = attribute<'float'>('tone', 'float');
  material.colorNode = seen.rgb.mul(tone.abs()).mul(vec3(2.0, 1.95, 1.65));
  material.maskNode = seen.a.greaterThan(0.45);
  // Which way each leaf faced, softened: light comes through leaves from every side.
  const way = texture(bumps).rgb.mul(2).sub(1);
  const facing = vec3(way.x.mul(tone.sign()), way.z, way.y.negate());
  material.normalNode = transformNormalToView(mix(facing, vec3(0, 0.75, 0.65), 0.45).normalize());
  material.positionNode = positionLocal.add(vec3(sin(beat.mul(0.8).add(positionLocal.x)).mul(uv().y.pow(2)).mul(0.05), 0, 0));
  return inked(material, 0);
}
