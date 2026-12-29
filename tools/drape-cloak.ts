// Drops a cloak over the soldier and lets it settle, then saves where every point came to rest.
//   npm run drape            writes public/shapes/cloak.bin, cape.bin and hood.bin, which the soldier wears
// The cloak covers one arm, and suits somebody standing still. The cape leaves both arms free.
import { mkdir, writeFile } from 'node:fs/promises';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const [piece = 'cloak'] = process.argv.slice(2);
/** Points across and down, length and hem in metres, how much wider the cloth is than the neck it is gathered into, and how far off the body it lies. */
const [ACROSS, DOWN, LONG, HEM, GATHER, OFF] = piece === 'hood' ? [200, 36, 0.46, 1.9, 2.1, 0.014] as const : piece === 'cape' ? [150, 90, 1.56, 3.0, 1.7, 0] as const : [170, 120, 1.6, 3.7, 1.7, 0] as const;
/** How long this part of the hem is: a hood hangs to a soft point behind and is short in front. */
const share = (i: number) => (piece === 'hood' ? 0.34 + 0.66 * Math.exp(-(((i / ACROSS - 0.5) / 0.16) ** 2)) : 1);
const count = (ACROSS + 1) * (DOWN + 1);
const id = (i: number, j: number) => j * (ACROSS + 1) + i;

// The neck of the cloak is an arc round the shoulders, open at the front and over the spear arm.
const [FROM, TO] = piece === 'hood' ? [0.03, 0.97] : piece === 'cape' ? [0.215, 0.785] : [0.1, 0.71];
const at = new Float64Array(count * 3);
const was = new Float64Array(count * 3);
const neck = (turn: number) => new Vector3(0.01 + Math.sin(turn * Math.PI * 2) * (piece === 'hood' ? 0.108 : 0.15), (piece === 'hood' ? 1.53 : 1.462) + 0.012 * Math.cos(turn * Math.PI * 2), 0.005 + Math.cos(turn * Math.PI * 2) * (piece === 'hood' ? 0.112 : 0.135));
for (let j = 0; j <= DOWN; j++) {
  for (let i = 0; i <= ACROSS; i++) {
    const turn = FROM + (TO - FROM) * (i / ACROSS);
    const s = (j / DOWN) * LONG * share(i);
    const p = neck(turn);
    const out = 0.62 * s + 0.07 * Math.sin(i * 0.42 + 2.2 * Math.sin(i * 0.06)) * Math.min(1, (j / DOWN) * 4);
    p.x += Math.sin(turn * Math.PI * 2) * out;
    p.z += Math.cos(turn * Math.PI * 2) * out;
    p.y -= 0.55 * s;
    p.toArray(at, id(i, j) * 3);
  }
}
was.set(at);

// How the flat cloth is cut: a fan, narrow at the neck and wide at the hem.
const topWide = [...Array(ACROSS)].reduce((sum: number, _, i) => sum + neck(FROM + ((TO - FROM) * i) / ACROSS).distanceTo(neck(FROM + ((TO - FROM) * (i + 1)) / ACROSS)), 0);
const fan = (HEM - topWide * GATHER) / LONG;
const inner = (topWide * GATHER) / fan;
const flat = (i: number, j: number) => {
  const angle = (i / ACROSS) * fan;
  const reach = inner + (j / DOWN) * LONG * share(i);
  return [Math.sin(angle) * reach, Math.cos(angle) * reach] as const;
};
const links: number[] = [];
const link = (a: [number, number], b: [number, number], stiff: number) => {
  if (Math.min(a[0], b[0]) < 0 || Math.max(a[0], b[0]) > ACROSS || Math.max(a[1], b[1]) > DOWN) return;
  const [p, q] = [flat(...a), flat(...b)];
  links.push(id(...a), id(...b), Math.hypot(p[0] - q[0], p[1] - q[1]), stiff);
};
for (let j = 0; j <= DOWN; j++) {
  for (let i = 0; i <= ACROSS; i++) {
    link([i, j], [i + 1, j], 1);
    link([i, j], [i, j + 1], 1);
    link([i, j], [i + 1, j + 1], 0.35);
    link([i, j], [i - 1, j + 1], 0.35);
    link([i, j], [i + 3, j], 0.05);
    link([i, j], [i, j + 3], 0.04);
  }
}
const chain = Float64Array.from(links);

// The body: a column of ellipses, and round limbs.
const column: [y: number, wide: number, deep: number][] = [[1.6, 0.1, 0.1], [1.47, 0.125, 0.115], [1.42, 0.2, 0.15], [1.34, 0.21, 0.165], [1.2, 0.205, 0.165], [1.0, 0.225, 0.19], [0.9, 0.25, 0.22], [0.62, 0.285, 0.27], [0.5, 0.25, 0.23], [0.3, 0.19, 0.17], [0, 0.18, 0.18]];
const limbs: [number, number, number, number, number, number, number][] = [
  [0.05, 1.42, 0.0, 0.2, 1.375, 0.0, 0.13], [0.2, 1.375, 0.0, 0.25, 1.27, -0.005, 0.144], [0.25, 1.27, -0.005, 0.315, 1.1, -0.03, 0.122], [0.315, 1.1, -0.03, 0.315, 0.86, 0.075, 0.112], [0.315, 0.86, 0.075, 0.3, 0.7, 0.11, 0.1],
  [-0.05, 1.42, 0.0, -0.19, 1.385, 0.0, 0.122], [-0.19, 1.385, 0.01, -0.22, 1.33, 0.0, 0.128], [-0.2, 1.36, 0.01, -0.376, 1.08, -0.05, 0.08], [-0.376, 1.08, -0.05, -0.285, 1.15, 0.1, 0.08],
];
if (piece === 'cape') {
  // Both arms hang a little forward.
  const left: typeof limbs = [[0.05, 1.42, 0, 0.2, 1.38, 0, 0.125], [0.2, 1.38, 0, 0.25, 1.27, 0, 0.128], [0.25, 1.27, 0, 0.3, 1.1, 0.03, 0.09], [0.3, 1.1, 0.03, 0.29, 0.86, 0.14, 0.08]];
  limbs.splice(0, Infinity, ...left, ...left.map(([a, b, c, d, e, f, r]): (typeof limbs)[number] => [-a, b, c, -d, e, f, r]));
}
function keepOut(k: number): void {
  let [x, y, z] = [at[k]!, at[k + 1]!, at[k + 2]!];
  for (let c = 1; c < column.length; c++) {
    const [high, low] = [column[c - 1]!, column[c]!];
    if (y > high[0] || y < low[0]) continue;
    const t = (high[0] - y) / (high[0] - low[0]);
    const [wide, deep] = [high[1] + (low[1] - high[1]) * t + 0.012 + OFF, high[2] + (low[2] - high[2]) * t + 0.012 + OFF];
    const far = Math.hypot((x - 0.012) / wide, z / deep);
    if (far < 1 && far > 1e-4) [x, z] = [0.012 + (x - 0.012) / far, z / far];
  }
  for (const [ax, ay, az, bx, by, bz, thick] of limbs) {
    const r = thick + OFF;
    const [dx, dy, dz] = [bx - ax, by - ay, bz - az];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz)));
    const [ox, oy, oz] = [x - ax - dx * t, y - ay - dy * t, z - az - dz * t];
    const far = Math.hypot(ox, oy, oz);
    if (far < r && far > 1e-4) [x, y, z] = [x + (ox / far) * (r - far), y + (oy / far) * (r - far), z + (oz / far) * (r - far)];
  }
  if (y < 0.012) {
    y = 0.012;
    // Cloth on stone hardly slides.
    was[k] = x + (was[k]! - x) * 0.35;
    was[k + 2] = z + (was[k + 2]! - z) * 0.35;
  }
  at[k] = x; at[k + 1] = y; at[k + 2] = z;
}

const STEPS = piece === 'hood' ? 500 : 700;
for (let step = 0; step < STEPS; step++) {
  const drag = step < STEPS * 0.6 ? 0.985 : 0.95;
  for (let k = (ACROSS + 1) * 3; k < count * 3; k++) {
    const speed = (at[k]! - was[k]!) * drag;
    was[k] = at[k]!;
    at[k]! += speed + (k % 3 === 1 ? -9.8 * 0.008 ** 2 : 0);
  }
  for (let round = 0; round < 14; round++) {
    for (let c = 0; c < chain.length; c += 4) {
      const [a, b] = [chain[c]! * 3, chain[c + 1]! * 3];
      const [dx, dy, dz] = [at[b]! - at[a]!, at[b + 1]! - at[a + 1]!, at[b + 2]! - at[a + 2]!];
      const far = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      const pinned = a < (ACROSS + 1) * 3;
      const both = pinned && b < (ACROSS + 1) * 3;
      if (both) continue;
      const pull = ((far - chain[c + 2]!) / far) * chain[c + 3]! * (pinned ? 1 : 0.5);
      if (!pinned) { at[a]! += dx * pull; at[a + 1]! += dy * pull; at[a + 2]! += dz * pull; }
      at[b]! -= dx * pull; at[b + 1]! -= dy * pull; at[b + 2]! -= dz * pull;
    }
    if (round % 4 === 1) for (let v = ACROSS + 1; v < count; v++) keepOut(v * 3);
  }
}

/** The average of a point's neighbours, `reach` steps away. */
const around = (from: Float64Array, i: number, j: number, reach: number) => {
  const sum = new Vector3();
  let seen = 0;
  for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
    const [x, y] = [i + a * reach, j + b * reach];
    if (x < 0 || x > ACROSS || y < 0 || y > DOWN) continue;
    sum.add(new Vector3().fromArray(from, id(x, y) * 3));
    seen++;
  }
  return sum.divideScalar(seen);
};
for (let pass = 0; pass < 4; pass++) {
  const before = at.slice();
  for (let j = 1; j <= DOWN; j++) for (let i = 0; i <= ACROSS; i++) new Vector3().fromArray(before, id(i, j) * 3).lerp(around(before, i, j, 1), 0.4).toArray(at, id(i, j) * 3);
}

// The open corner by the spear arm tangles, so it is eased out more.
for (let pass = 0; pass < 60 && piece === 'cloak'; pass++) {
  const before = at.slice();
  for (let j = Math.round(DOWN * 0.7); j <= DOWN; j++) {
    for (let i = ACROSS - 26; i <= ACROSS; i++) {
      const ease = Math.min(1, (i - ACROSS + 26) / 14) * Math.min(1, (j / DOWN - 0.7) / 0.12);
      new Vector3().fromArray(before, id(i, j) * 3).lerp(around(before, i, j, 1), 0.5 * ease).toArray(at, id(i, j) * 3);
    }
  }
}

// Saved as the chest sees it, because that is what the cloak hangs from.
const chest = new Matrix4().compose(new Vector3(0.01, 1.435, 0.012), new Quaternion().setFromEuler(new Euler(0.045, -0.07, 0.05)), new Vector3(1, 1, 1)).invert();
const saved = new Int16Array(2 + count * 4);
saved.set([ACROSS, DOWN]);
const [right, down] = [new Vector3(), new Vector3()];
for (let j = 0; j <= DOWN; j++) {
  for (let i = 0; i <= ACROSS; i++) {
    const p = new Vector3().fromArray(at, id(i, j) * 3);
    right.fromArray(at, id(Math.min(ACROSS, i + 1), j) * 3).sub(new Vector3().fromArray(at, id(Math.max(0, i - 1), j) * 3));
    down.fromArray(at, id(i, Math.min(DOWN, j + 1)) * 3).sub(new Vector3().fromArray(at, id(i, Math.max(0, j - 1)) * 3));
    const out = right.cross(down).normalize();
    if (out.dot(new Vector3(p.x, 0, p.z)) < 0 && j < DOWN * 0.2) out.negate();
    // How deep in a fold it lies: below its neighbours is dark, above them is light.
    const sunk = [3, 6, 10].reduce((sum, reach) => sum + around(at, i, j, reach).sub(p).dot(out) / reach, 0);
    p.applyMatrix4(chest);
    saved.set([p.x * 10_000, p.y * 10_000, p.z * 10_000, Math.min(1, Math.max(0, 0.6 - sunk * 7)) * 10_000].map(Math.round), 2 + id(i, j) * 4);
  }
}
await mkdir('public/shapes', { recursive: true });
await writeFile(`public/shapes/${piece}.bin`, new Uint8Array(saved.buffer));
const low = Math.min(...at.filter((_, k) => k % 3 === 1));
console.log(`${piece}: settled ${count} points. Lowest ${low.toFixed(3)} m, moved ${Math.max(...at.map((x, k) => Math.abs(x - was[k]!))).toFixed(4)} m in the last step`);
