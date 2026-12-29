// A builder's yard: walls with openings, windows, towers, battlements, roofs and timber, all measured in metres.
// Everything of one material is put together into one piece at the end.
import {
  BoxGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Matrix4, Mesh, MeshLambertNodeMaterial, Path, Quaternion, Shape, ShapeGeometry, TorusGeometry, Vector3,
  type Group, type Material, type Node,
} from 'three/webgpu';
import { abs, cameraPosition, dot, float, floor, fract, max, mix, mx_noise_float, normalWorld, positionWorld, reflect, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { inked, reflectedLand } from './material.ts';
import { toned, type Three } from './pieces.ts';

export type Kind = 'wall' | 'trim' | 'roof' | 'tiles' | 'wood' | 'plaster' | 'glass' | 'iron' | 'gold';
type Box = [x: number, y: number, z: number, wide: number, high: number, deep: number];

/** An opening with a pointed top, standing on (0, 0). */
export function lancet(half: number, tall: number, grow = 0): Shape {
  const w = half + grow;
  const top = tall + grow * 1.4;
  const spring = tall - half * 1.75;
  const shape = new Shape();
  shape.moveTo(-w, -grow);
  shape.lineTo(w, -grow);
  shape.lineTo(w, spring);
  shape.quadraticCurveTo(w, spring + (top - spring) * 0.62, 0, top);
  shape.quadraticCurveTo(-w, spring + (top - spring) * 0.62, -w, spring);
  shape.lineTo(-w, -grow);
  return shape;
}
/** One with a round top. */
export function round(half: number, spring: number, grow = 0): Shape {
  const w = half + grow;
  const shape = new Shape();
  shape.moveTo(-w, -grow);
  shape.lineTo(w, -grow);
  shape.lineTo(w, spring);
  shape.absarc(0, spring, w, 0, Math.PI, false);
  shape.lineTo(-w, -grow);
  return shape;
}
const moved = (shape: Shape, x: number, y: number): Path => new Path(shape.getPoints(12).map((p) => p.clone().set(p.x + x, p.y + y)));

export class Masonry {
  readonly random: () => number;
  private readonly piles = new Map<Kind, BufferGeometry[]>();
  constructor(random: () => number) { this.random = random; }

  between(low: number, high: number): number { return low + (high - low) * this.random(); }
  put(kind: Kind, shape: BufferGeometry, tone = this.between(0.92, 1.06)): void {
    const plain = shape.index ? shape.toNonIndexed() : shape;
    for (const name of Object.keys(plain.attributes)) if (!['position', 'normal', 'uv'].includes(name)) plain.deleteAttribute(name);
    const pile = this.piles.get(kind) ?? [];
    this.piles.set(kind, pile);
    pile.push(toned(plain, tone));
  }
  /** Whatever was put down last, to turn it and move it into place. */
  last(kind: Kind): BufferGeometry { return this.piles.get(kind)!.at(-1)!; }
  /** A block with worn edges. */
  block(kind: Kind, [x, y, z, wide, high, deep]: Box, turn: Three = [0, 0, 0], tone?: number, edge = 0.018): void {
    const shape = edge ? new RoundedBoxGeometry(wide, high, deep, 1, Math.min(edge, wide / 3, high / 3, deep / 3)) : new BoxGeometry(wide, high, deep);
    this.put(kind, shape.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]).translate(x, y, z), tone);
  }
  /** From one point to another. */
  beam(kind: Kind, from: Three, to: Three, wide: number, deep = wide, tone?: number): void {
    const [a, b] = [new Vector3(...from), new Vector3(...to)];
    const way = b.clone().sub(a);
    const shape = new RoundedBoxGeometry(wide, way.length(), deep, 1, 0.012);
    this.put(kind, shape.applyMatrix4(new Matrix4().compose(a.add(b).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.normalize()), new Vector3(1, 1, 1))), tone);
  }
  /**
   * A flat wall with openings through it. It is drawn looking along -z with its left foot at the origin, `deep` thick behind its face,
   * and then turned by `turn` and put in its place.
   */
  wall(kind: Kind, wide: number, high: number, deep: number, holes: [shape: Shape, x: number, y: number][], at: Three, turn = 0, tone = 1): void {
    const face = new Shape();
    face.moveTo(0, 0); face.lineTo(wide, 0); face.lineTo(wide, high); face.lineTo(0, high); face.lineTo(0, 0);
    face.holes.push(...holes.map(([shape, x, y]) => moved(shape, x, y)));
    this.put(kind, new ExtrudeGeometry(face, { depth: deep, bevelEnabled: false, curveSegments: 12 }).translate(0, 0, -deep).rotateY(turn).translate(...at), tone);
  }
  /** What is left of a wall: the top goes up and down through these heights, evenly spaced. */
  ruined(kind: Kind, wide: number, tops: number[], deep: number, holes: [shape: Shape, x: number, y: number][], at: Three, turn = 0, tone = 1): void {
    const face = new Shape();
    face.moveTo(0, 0); face.lineTo(wide, 0);
    const steps = Math.max(8, Math.round(wide / 0.32));
    let level = tops.at(-1)!;
    for (let i = steps; i >= 0; i--) {
      const share = (i / steps) * (tops.length - 1);
      const [a, b] = [tops[Math.floor(share)]!, tops[Math.min(tops.length - 1, Math.floor(share) + 1)]!];
      // Broken along its courses: level for a stone or two, and then a step.
      const next = Math.max(0.15, Math.round(((a + (b - a) * (share % 1)) + this.between(-0.16, 0.16)) / 0.21) * 0.21);
      face.lineTo((i / steps) * wide + (i < steps ? this.between(0.02, 0.07) : 0), level);
      face.lineTo((i / steps) * wide, next);
      level = next;
    }
    face.lineTo(0, 0);
    face.holes.push(...holes.map(([shape, x, y]) => moved(shape, x, y)));
    this.put(kind, new ExtrudeGeometry(face, { depth: deep, bevelEnabled: false, curveSegments: 12 }).translate(0, 0, -deep).rotateY(turn).translate(...at), tone);
  }
  /** A glazed window in a moulded frame, set into the face of a wall. `turn` is the way it looks. */
  window(x: number, y: number, z: number, half: number, high: number, turn = 0, { posts = half > 0.3 ? 1 : 0, sill = true } = {}): void {
    const set = (kind: Kind, shape: BufferGeometry, tone?: number) => this.put(kind, shape.rotateY(turn).translate(x, y, z), tone);
    const ring = (inner: number, outer: number, from: number, deep: number, tone: number) => {
      const frame = lancet(half, high, outer);
      frame.holes.push(new Path(lancet(half, high, inner).getPoints(12)));
      set('trim', new ExtrudeGeometry(frame, { depth: deep, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1, curveSegments: 12 }).translate(0, 0, from), tone);
    };
    ring(0.03, 0.15, -0.1, 0.16, 1.04);
    ring(-0.035, 0.045, -0.2, 0.17, 0.92);
    set('glass', new ShapeGeometry(lancet(half, high), 12).translate(0, 0, -0.17), 1);
    if (sill) set('trim', new RoundedBoxGeometry(half * 2 + 0.44, 0.11, 0.3, 1, 0.02).translate(0, -0.2, 0.04), 1.08);
    const spring = high - half * 1.75;
    for (let i = 0; i < posts; i++) {
      const at = ((i + 1) / (posts + 1)) * half * 2 - half;
      set('trim', new BoxGeometry(0.065, spring + 0.1, 0.09).translate(at, spring / 2, -0.13), 1);
    }
    if (posts) {
      set('trim', new BoxGeometry(half * 2, 0.06, 0.08).translate(0, spring * 0.52, -0.13), 1);
      // Tracery: a small arch over each light, and a ring above them.
      const lights = posts + 1;
      for (let i = 0; i < lights; i++) {
        const w = half / lights;
        set('trim', new TorusGeometry(w * 0.96, 0.032, 5, 12, Math.PI).translate(-half + w * (2 * i + 1), spring, -0.13), 1);
      }
      set('trim', new TorusGeometry(half * 0.3, 0.03, 5, 18).translate(0, spring + half * 0.9, -0.13), 1);
    }
  }
  /** A slit for archers. */
  slit(x: number, y: number, z: number, turn = 0): void {
    const set = (kind: Kind, shape: BufferGeometry, tone?: number) => this.put(kind, shape.rotateY(turn).translate(x, y, z), tone);
    set('glass', new BoxGeometry(0.09, 0.95, 0.02).translate(0, 0, 0.012), 0);
    set('glass', new BoxGeometry(0.34, 0.09, 0.02).translate(0, 0.1, 0.012), 0);
    for (const side of [-1, 1]) for (const up of [-1, 1]) set('trim', new RoundedBoxGeometry(0.22, 0.4, 0.07, 1, 0.015).translate(side * 0.18, up * 0.28 + 0.1, 0), 0.98);
  }
  /** Teeth along the top of a wall, from one point to another, on a ledge that is carried by small stone brackets. */
  battlements([ax, az]: [number, number], [bx, bz]: [number, number], y: number, { deep = 0.42, out = 0.2, brackets = true, tooth = 0.72, gap = 0.5 } = {}): void {
    const long = Math.hypot(bx - ax, bz - az);
    const turn = Math.atan2(-(bz - az), bx - ax);
    const set = (kind: Kind, shape: BufferGeometry, tone?: number) => this.put(kind, shape.rotateY(turn).translate(ax, y, az), tone);
    set('trim', new RoundedBoxGeometry(long, 0.16, deep + out, 1, 0.02).translate(long / 2, 0.08, out - (deep + out) / 2), 1.05);
    set('wall', new BoxGeometry(long, 0.55, deep).translate(long / 2, 0.42, out - deep / 2), 1);
    if (brackets) for (let x = 0.22; x < long; x += 0.46) {
      set('trim', new RoundedBoxGeometry(0.17, 0.17, out + 0.1, 1, 0.02).translate(x, -0.085, out / 2 - 0.05), 1);
      set('trim', new RoundedBoxGeometry(0.17, 0.17, out * 0.55 + 0.1, 1, 0.02).translate(x, -0.25, out * 0.27 - 0.05), 0.94);
    }
    const many = Math.max(1, Math.round((long + gap) / (tooth + gap)));
    const step = (long + gap) / many;
    for (let i = 0; i < many; i++) {
      const x = i * step + (step - gap) / 2;
      set('wall', new BoxGeometry(step - gap, 0.72, deep).translate(x, 1.05, out - deep / 2), this.between(0.95, 1.05));
      set('trim', new RoundedBoxGeometry(step - gap + 0.08, 0.1, deep + 0.09, 1, 0.025).translate(x, 1.45, out - deep / 2), 1.06);
      if (i < many - 1) set('trim', new RoundedBoxGeometry(gap, 0.07, deep + 0.06, 1, 0.02).translate(x + step / 2, 0.72, out - deep / 2), 1.02);
    }
  }
  /** Round, or with `sides` corners. Wider at the foot, with bands, slits and a top like a crown, and a roof if it has one. */
  tower(x: number, z: number, wide: number, high: number, { sides = 0, roof = 0, slits = [] as number[], lights = [] as number[], foot = true, bands = [0.45], flag = false } = {}): void {
    const around = sides || 40;
    const turned = (shape: BufferGeometry) => { const flat = sides ? shape.toNonIndexed() : shape; if (sides) flat.computeVertexNormals(); return flat.translate(x, 0, z); };
    const drum = (top: number, bottom: number, tall: number, y: number) => turned(new CylinderGeometry(top, bottom, tall, around, 1, true).rotateY(Math.PI / around).translate(0, y + tall / 2, 0));
    const cap = (r: number, y: number) => turned(new CylinderGeometry(r, r, 0.02, around).rotateY(Math.PI / around).translate(0, y, 0));
    this.put('wall', drum(wide, wide, high, 0), 1);
    if (foot) { this.put('wall', drum(wide * 1.02, wide * 1.22, 1.5, 0), 0.94); this.put('trim', drum(wide * 1.05, wide * 1.09, 0.13, 1.5), 1.05); }
    for (const at of bands) this.put('trim', drum(wide * 1.055, wide * 1.055, 0.15, high * at), 1.04);
    const face = sides ? Math.cos(Math.PI / sides) : 1;
    for (const [i, share] of slits.entries()) this.slit(x + (sides ? 0 : [0, 0.3, -0.35][i % 3]!) * wide, high * share, z + wide * face * (sides ? 1 : [1, 0.955, 0.94][i % 3]!), sides ? 0 : [0, 0.3, -0.35][i % 3]!);
    for (const share of lights) this.window(x, high * share, z + wide * face, Math.min(0.32, wide * 0.24), Math.min(1.7, wide * 1.3), 0, { posts: 0 });
    // The crown: brackets, a ledge, a wall and its teeth.
    const out = wide * 1.2;
    const many = Math.max(8, Math.round(wide * 13));
    for (let i = 0; i < many; i++) {
      const angle = (i / many) * Math.PI * 2;
      const r = sides ? wide * face / Math.cos(((angle + Math.PI / sides) % ((Math.PI * 2) / sides)) - Math.PI / sides) : wide;
      this.put('trim', new RoundedBoxGeometry(0.15, 0.34, (out - wide) * 1.5, 1, 0.02).rotateY(angle).translate(x + Math.sin(angle) * (r + (out - wide) * 0.3), high - 0.18, z + Math.cos(angle) * (r + (out - wide) * 0.3)), 0.98);
    }
    this.put('trim', drum(out * 1.03, out * 1.03, 0.14, high), 1.05);
    this.put('wall', drum(out, out, 0.62, high + 0.14), 1);
    this.put('trim', cap(out * 1.02, high), 0.9);
    this.put('trim', cap(out * 0.99, high + 0.7), 0.7);
    const teeth = sides ? sides * 3 : Math.max(8, Math.round(wide * 6.5));
    for (let i = 0; i < teeth; i++) {
      const angle = ((i + 0.5) / teeth) * Math.PI * 2;
      const r = sides ? out * face / Math.cos(((angle + Math.PI / sides) % ((Math.PI * 2) / sides)) - Math.PI / sides) - 0.14 : out - 0.14;
      const facing = sides ? Math.round(angle / ((Math.PI * 2) / sides) - 0.0001) * ((Math.PI * 2) / sides) : angle;
      const across = (Math.PI * 2 * out) / teeth * 0.56;
      this.put('wall', new BoxGeometry(across, 0.62, 0.28).rotateY(facing).translate(x + Math.sin(angle) * r, high + 1.05, z + Math.cos(angle) * r), this.between(0.95, 1.05));
      this.put('trim', new RoundedBoxGeometry(across + 0.07, 0.09, 0.36, 1, 0.025).rotateY(facing).translate(x + Math.sin(angle) * r, high + 1.4, z + Math.cos(angle) * r), 1.05);
    }
    if (roof) {
      const r = wide * 0.98;
      const tall = wide * roof;
      this.put('wall', drum(r, r, 0.9, high + 0.6), 0.96);
      const cone = new ConeGeometry(r * 1.2, tall, around, 5, true).rotateY(Math.PI / around);
      // Flared a little at the foot, and measured in metres for its slates.
      const [at, uvs] = [cone.getAttribute('position'), cone.getAttribute('uv')];
      for (let i = 0; i < at.count; i++) {
        const up = uvs.getY(i);
        const flare = 1 + 0.16 * Math.max(0, 1 - up * 4);
        at.setXYZ(i, at.getX(i) * flare, at.getY(i), at.getZ(i) * flare);
        uvs.setXY(i, uvs.getX(i) * Math.PI * 2 * r * 0.75, up * Math.hypot(tall, r));
      }
      cone.computeVertexNormals();
      this.put('roof', turned(cone.translate(0, high + 1.45 + tall / 2, 0)), 1);
      this.put('gold', new CylinderGeometry(0.02, 0.045, 0.9, 8).translate(x, high + 1.45 + tall + 0.35, z), 1);
      this.put('gold', new CylinderGeometry(0.09, 0.09, 0.09, 10).translate(x, high + 1.45 + tall + 0.12, z), 1);
      if (flag) this.put('gold', new BoxGeometry(0.5, 0.26, 0.012).translate(x + 0.26, high + 1.45 + tall + 0.68, z), 1);
    }
  }
  /** Two slopes meeting in a ridge that runs along x, or along z. `eaves` is how far they hang over. */
  gable(kind: 'roof' | 'tiles', [x0, x1]: [number, number], [z0, z1]: [number, number], y: number, high: number, along: 'x' | 'z' = 'x', ends: Kind | undefined = 'wall', eaves = 0.35): void {
    const [length, width] = along === 'x' ? [x1 - x0, z1 - z0] : [z1 - z0, x1 - x0];
    const [half, reach] = [width / 2, length / 2 + 0.12];
    const place = (shape: BufferGeometry) => (along === 'x' ? shape : shape.rotateY(Math.PI / 2)).translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    const slope = Math.hypot(half, high);
    const [down, away] = [(eaves * high) / slope, (eaves * half) / slope];
    for (const side of [-1, 1]) {
      const [thick, foot] = [0.09, half + away];
      for (const [lift, tone] of [[thick, 1], [0, 0.55]] as const) {
        const shape = new BufferGeometry();
        const p = [-reach, -down + lift, side * foot, reach, -down + lift, side * foot, reach, high + lift, 0, -reach, high + lift, 0];
        shape.setAttribute('position', new Float32BufferAttribute(p, 3));
        shape.setAttribute('uv', new Float32BufferAttribute([0, 0, reach * 2, 0, reach * 2, slope + eaves, 0, slope + eaves], 2));
        shape.setIndex((side > 0) === (lift > 0) ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
        shape.computeVertexNormals();
        this.put(kind, place(shape), tone);
      }
      this.put('wood', place(new BoxGeometry(reach * 2, 0.16, 0.06).translate(0, -down + 0.02, side * foot)), 0.7);
    }
    this.put('trim', place(new CylinderGeometry(0.1, 0.1, reach * 2, 8, 1).rotateZ(Math.PI / 2).translate(0, high + 0.1, 0)), 0.72);
    if (ends) {
      const end = new Shape();
      end.moveTo(-half, 0); end.lineTo(half, 0); end.lineTo(0, high); end.lineTo(-half, 0);
      for (const side of [-1, 1]) this.put(ends, place(new ExtrudeGeometry(end, { depth: 0.3, bevelEnabled: false }).rotateY(Math.PI / 2).translate(side * (length / 2) - (side > 0 ? 0.3 : 0), 0, 0)), 0.98);
    }
  }
  /** One slope that leans on a wall behind it. The high side is at z0. */
  lean(kind: 'roof' | 'tiles', [x0, x1]: [number, number], [z0, z1]: [number, number], top: number, foot: number, turn?: { at: Three; by: number }): void {
    const slope = Math.hypot(z1 - z0, top - foot);
    for (const [lift, tone] of [[0.08, 1], [0, 0.5]] as const) {
      const shape = new BufferGeometry();
      shape.setAttribute('position', new Float32BufferAttribute([x0, foot + lift, z1, x1, foot + lift, z1, x1, top + lift, z0, x0, top + lift, z0], 3));
      shape.setAttribute('uv', new Float32BufferAttribute([0, 0, x1 - x0, 0, x1 - x0, slope, 0, slope], 2));
      shape.setIndex(lift ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
      shape.computeVertexNormals();
      if (turn) shape.rotateY(turn.by).translate(...turn.at);
      this.put(kind, shape, tone);
    }
  }
  chimney(x: number, z: number, foot: number, top: number): void {
    this.block('wall', [x, (foot + top) / 2, z, 0.8, top - foot, 0.62]);
    this.block('trim', [x, top + 0.07, z, 1.0, 0.15, 0.82]);
    this.block('trim', [x, top - 0.55, z, 0.92, 0.09, 0.74]);
    for (const side of [-0.2, 0.2]) this.put('tiles', new CylinderGeometry(0.12, 0.15, 0.5, 12).translate(x + side, top + 0.36, z), 0.8);
  }

  /** Puts everything together, each kind in its own material. */
  done(group: Group, materials: Record<Kind, Material>): void {
    for (const [kind, shapes] of this.piles) {
      const mesh = new Mesh(mergeGeometries(shapes)!, materials[kind]);
      mesh.castShadow = kind !== 'glass';
      mesh.receiveShadow = true;
      mesh.renderOrder = 3;
      group.add(mesh);
    }
  }
}

/** Old glass in lead, by day: dark, with the sky in it, and no two panes quite level. */
export function panes(tint: Three = [0.05, 0.06, 0.06]): Material {
  const material = new MeshLambertNodeMaterial();
  const along = mix(positionWorld.x, positionWorld.z, smoothstep(0.5, 0.6, abs(normalWorld.x)));
  const at = vec2(along, positionWorld.y).mul(vec2(5.2, 3.9));
  const [a, b] = [at.x.add(at.y), at.x.sub(at.y)];
  const lead = max(smoothstep(0.42, 0.47, abs(fract(a).sub(0.5))), smoothstep(0.42, 0.47, abs(fract(b).sub(0.5))));
  const own = fract(sin(floor(a).mul(12.9).add(floor(b).mul(78.2))).mul(4375.5));
  const other = fract(own.mul(17.3));
  const facing = normalWorld.add(vec3(own.sub(0.5), other.sub(0.5), other.sub(own)).mul(0.13)).normalize();
  const eye = positionWorld.sub(cameraPosition).normalize();
  const share = float(1).sub(dot(eye.negate(), facing).clamp(0, 1)).pow(3).mul(0.75).add(0.16);
  const dirt = mx_noise_float(positionWorld.mul(2.3)).mul(0.3).add(0.75);
  material.colorNode = vec3(...tint).mul(own.mul(0.7).add(0.6)).mul(lead.oneMinus().mul(0.8).add(0.2)) as Node<'vec3'>;
  material.emissiveNode = reflectedLand(reflect(eye, facing) as Node<'vec3'>, 3).mul(share).mul(dirt).mul(lead.oneMinus()) as Node<'vec3'>;
  return inked(material, 0);
}
