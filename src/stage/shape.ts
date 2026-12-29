// Building rounded solids out of rings, like a stack of hoops with a skin over them.
import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Vector3 } from 'three/webgpu';

export interface Ring {
  y: number;
  /** Half the width, and half the depth. */
  wide: number;
  deep: number;
  x?: number;
  z?: number;
}
export interface LoftOptions {
  around?: number;
  up?: number;
  /** Part of the circle to cover, in turns. 0 is the front (+z), 0.25 is +x. */
  from?: number;
  to?: number;
  /** 2 is an ellipse. Higher is boxier. */
  square?: number;
  /** Pushes the surface out, in metres. `turn` and `along` both run from 0 to 1. */
  push?: (turn: number, along: number) => number;
  /** Moves a finished point. */
  move?: (point: Vector3, turn: number, along: number) => void;
  capped?: boolean;
}

export function loft(rings: Ring[], options: LoftOptions = {}): BufferGeometry {
  const { around = 40, up = Math.max(8, rings.length * 5), from = 0, to = 1, square = 2, push, move, capped = false } = options;
  const size = new CatmullRomCurve3(rings.map((r) => new Vector3(r.wide, r.y, r.deep)), false, 'centripetal');
  const centre = new CatmullRomCurve3(rings.map((r) => new Vector3(r.x ?? 0, r.y, r.z ?? 0)), false, 'centripetal');
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const point = new Vector3();
  for (let j = 0; j <= up; j++) {
    const along = j / up;
    const s = size.getPoint(along);
    const c = centre.getPoint(along);
    for (let i = 0; i <= around; i++) {
      const turn = from + (to - from) * (i / around);
      const angle = turn * Math.PI * 2;
      const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
      const reach = (Math.abs(sin) ** square + Math.abs(cos) ** square) ** (-1 / square);
      const out = push?.(turn, along) ?? 0;
      point.set(c.x + sin * (Math.max(0, s.x) * reach + out), s.y, c.z + cos * (Math.max(0, s.z) * reach + out));
      move?.(point, turn, along);
      positions.push(point.x, point.y, point.z);
      uvs.push(turn, along);
      if (j < up && i < around) {
        const a = j * (around + 1) + i;
        const b = a + around + 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  if (capped) {
    for (const j of [0, up]) {
      const row = j * (around + 1);
      const c = centre.getPoint(j / up);
      const middle = positions.length / 3;
      positions.push(c.x, c.y, c.z);
      uvs.push(0.5, j / up);
      for (let i = 0; i < around; i++) {
        if (j) index.push(row + i, row + i + 1, middle);
        else index.push(row + i + 1, row + i, middle);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  // Rings that go downward would come out inside-out.
  if (rings[0]!.y > rings[rings.length - 1]!.y) index.reverse();
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  if (from === 0 && to === 1) joinSeam(geometry, around, up);
  return geometry;
}

/** The first and last column are the same place, so they must share a normal. */
function joinSeam(geometry: BufferGeometry, around: number, up: number): void {
  const normals = geometry.getAttribute('normal');
  const [a, b] = [new Vector3(), new Vector3()];
  for (let j = 0; j <= up; j++) {
    const first = j * (around + 1);
    const last = first + around;
    a.fromBufferAttribute(normals, first).add(b.fromBufferAttribute(normals, last)).normalize();
    normals.setXYZ(first, a.x, a.y, a.z);
    normals.setXYZ(last, a.x, a.y, a.z);
  }
}

/** How near `turn` is to `centre`, from 1 at the centre to 0 at `width` turns away. */
export function near(turn: number, centre: number, width: number): number {
  const away = Math.abs(((turn - centre + 1.5) % 1) - 0.5);
  const x = Math.max(0, 1 - away / width);
  return x * x * (3 - 2 * x);
}
