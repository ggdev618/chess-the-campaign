// Canvas: round pavilions with a pole through the top, and plain tents over a ridge.
import { BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshLambertNodeMaterial, PlaneGeometry, SphereGeometry, type Material, type Node } from 'three/webgpu';
import { attribute, mix, normalWorld, positionWorld, smoothstep, uv, vec3 } from 'three/tsl';
import { light } from './light.ts';
import { inked } from './material.ts';
import { cloudsAt } from './noise.ts';
import { built, type Three } from './pieces.ts';
import type { Scans } from './scans.ts';

/** Rough linen. Every other stripe is dyed. Sunlight comes through it a little. */
function canvas(stripe: Three): MeshLambertNodeMaterial {
  const material = new MeshLambertNodeMaterial({ side: 2 });
  const dyed = attribute<'float'>('dyed', 'float');
  const dirt = cloudsAt(positionWorld as Node<'vec3'>, 0.13).r.mul(0.5).add(0.62).mul(smoothstep(-0.1, 0.7, positionWorld.y).mul(0.35).add(0.65));
  const weave = cloudsAt(positionWorld as Node<'vec3'>, 2.1).b.mul(0.16).add(0.92);
  const linen = mix(vec3(0.6, 0.54, 0.42), vec3(...stripe), smoothstep(0.48, 0.52, dyed)).mul(dirt).mul(weave) as Node<'vec3'>;
  material.colorNode = linen;
  material.emissiveNode = linen.mul(light.sun).mul(light.sunPower).mul(smoothstep(-0.2, 0.6, normalWorld.y).mul(0.035).add(0.02)) as Node<'vec3'>;
  return inked(material, 1);
}

export class Tents {
  readonly group = new Group();
  private readonly cloth: Material;
  private readonly wood: Material;
  private readonly flag: Material;
  constructor(scans: Scans, stripe: Three) {
    this.cloth = canvas(stripe);
    this.wood = built(scans.planks, { scale: 0.8, tint: [0.8, 0.66, 0.5], stain: 0.2, damp: 0 });
    const flag = new MeshLambertNodeMaterial({ side: 2 });
    flag.colorNode = vec3(...stripe).mul(uv().y.mul(0.3).add(0.85));
    this.flag = inked(flag, 0);
  }
  private put(shape: BufferGeometry, material: Material): Mesh {
    if (!shape.getAttribute('tone')) shape.setAttribute('tone', new Float32BufferAttribute(new Float32Array(shape.getAttribute('position').count).fill(1), 1));
    const mesh = new Mesh(shape, material);
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }
  /** A cloth hung round a ring: `rows` are its radius and height from the bottom up, and it sags between its ribs. */
  private hung(rows: [r: number, y: number, sag: number][], ribs: number, x: number, y: number, z: number, door?: number): void {
    const around = ribs * 8;
    const [p, dyed, index]: [number[], number[], number[]] = [[], [], []];
    rows.forEach(([r, h, sag], row) => {
      for (let i = 0; i <= around; i++) {
        const share = (i % 8) / 8;
        const angle = (i / around) * Math.PI * 2 + (door ?? 0);
        const out = r - sag * Math.sin(share * Math.PI);
        p.push(x + Math.sin(angle) * out, y + h - sag * 0.5 * Math.sin(share * Math.PI), z + Math.cos(angle) * out);
        dyed.push(Math.floor(i / 8) % 2);
        // The way in is left open.
        const open = door !== undefined && (i < 4 || i > around - 5);
        if (row && i < around && !open) { const [a, b] = [(row - 1) * (around + 1) + i, row * (around + 1) + i]; index.push(a, a + 1, b, b, a + 1, b + 1); }
      }
    });
    const shape = new BufferGeometry();
    shape.setAttribute('position', new Float32BufferAttribute(p, 3));
    shape.setAttribute('dyed', new Float32BufferAttribute(dyed, 1));
    shape.setIndex(index);
    const flat = shape.toNonIndexed();
    // Each stripe has one colour all the way across.
    const [from, colour] = [shape.getIndex()!, flat.getAttribute('dyed')];
    for (let i = 0; i < colour.count; i += 3) { const least = Math.min(...[0, 1, 2].map((k) => from.getX(i + k) % (around + 1))); for (let k = 0; k < 3; k++) colour.setX(i + k, Math.floor(least / 8) % 2); }
    shape.computeVertexNormals();
    const [smooth, turned] = [shape.getAttribute('normal'), new Float32Array(colour.count * 3)];
    for (let i = 0; i < colour.count; i++) { const v = from.getX(i); turned.set([smooth.getX(v), smooth.getY(v), smooth.getZ(v)], i * 3); }
    flat.setAttribute('normal', new Float32BufferAttribute(turned, 3));
    this.put(flat, this.cloth);
  }
  /** Its door looks along `turn`. */
  pavilion(x: number, y: number, z: number, wide = 1.6, tall = 3.6, turn = 0): void {
    const wall = tall * 0.5;
    this.hung([[wide * 1.04, 0, 0.05], [wide, wall * 0.5, 0.045], [wide * 0.98, wall, 0.03]], 14, x, y, z, turn);
    this.hung([[wide * 1.08, wall - 0.2, 0.05], [wide * 1.06, wall, 0.03], [wide * 0.62, wall + (tall - wall) * 0.34, 0.05], [wide * 0.28, wall + (tall - wall) * 0.68, 0.03], [0.04, tall, 0]], 14, x, y, z, turn);
    this.put(new CylinderGeometry(0.035, 0.035, tall + 0.5, 8).translate(x, y + (tall + 0.5) / 2, z), this.wood);
    this.put(new SphereGeometry(0.075, 12, 10).translate(x, y + tall + 0.06, z), this.wood);
    this.put(new PlaneGeometry(0.62, 0.24, 6, 1).translate(x + 0.32, y + tall + 0.36, z), this.flag);
    for (let i = 0; i < 14; i += 2) {
      const angle = ((i + 0.5) / 14) * Math.PI * 2 + turn;
      const [a, b] = [wide * 1.06, wide * 1.62];
      const rope = new CylinderGeometry(0.009, 0.009, Math.hypot(b - a, wall), 5).rotateX(-Math.atan2(b - a, wall)).translate(0, wall / 2, (a + b) / 2);
      this.put(rope.rotateY(angle).translate(x, y, z), this.wood);
    }
  }
  /** Two slopes over a pole, with its open end toward `turn`. */
  ridge(x: number, y: number, z: number, wide = 1.1, long = 2.6, tall = 1.9, turn = 0): void {
    const [p, index]: [number[], number[]] = [[], []];
    const [n, k] = [16, 10];
    for (const side of [-1, 1]) {
      const from = p.length / 3;
      for (let j = 0; j <= k; j++) for (let i = 0; i <= n; i++) {
        const [u, v] = [i / n, j / k];
        const sag = 0.13 * Math.sin(u * Math.PI) * v + 0.1 * Math.sin(v * Math.PI);
        p.push(side * (wide * (1 - v) - sag * 0.7 * (1 - v)), tall * v - sag * 0.6, (u - 0.5) * long);
        if (i < n && j < k) { const a = from + j * (n + 1) + i; index.push(...(side > 0 ? [a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2] : [a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1])); }
      }
    }
    // Closed at the back. At the front the two halves are tied open.
    const back = p.length / 3;
    p.push(-wide, 0, -long / 2 + 0.02, wide, 0, -long / 2 + 0.02, 0, tall, -long / 2 + 0.02);
    index.push(back, back + 2, back + 1);
    for (const side of [-1, 1]) {
      const flap = p.length / 3;
      p.push(side * wide, 0, long / 2 - 0.02, side * wide * 0.42, 0, long / 2 + 0.12, 0, tall - 0.05, long / 2 - 0.02);
      index.push(flap, side > 0 ? flap + 2 : flap + 1, side > 0 ? flap + 1 : flap + 2);
    }
    const shape = new BufferGeometry();
    shape.setAttribute('position', new Float32BufferAttribute(p, 3));
    shape.setAttribute('dyed', new Float32BufferAttribute(new Float32Array(p.length / 3), 1));
    shape.setIndex(index);
    shape.computeVertexNormals();
    this.put(shape.rotateY(turn).translate(x, y, z), this.cloth);
    for (const end of [-1, 1]) this.put(new CylinderGeometry(0.03, 0.03, tall + 0.18, 7).translate(0, tall / 2, end * long * 0.49).rotateY(turn).translate(x, y, z), this.wood);
  }
}
