// Puts the pictures of scanned trees (Poly Haven, CC0) side by side in public/scans/trees.webp and trees-ways.webp.
//   node tools/pack-trees.ts folder      where folder holds NAME-color.png and NAME-normal.png from tools/bake-trees.py
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';

const [folder] = process.argv.slice(2);
if (!folder) throw new Error('Which folder?');
/** From left to right in the picture it is cut from, in shares of its width, and how tall the tree should stand in metres. */
const TREES: [name: string, left: number, right: number, metres: number][] = [
  ['fir_tree_01', 0, 0.355, 15], ['fir_tree_01', 0.36, 0.64, 10.5], ['fir_tree_01', 0.655, 1, 11], ['island_tree_01', 0, 1, 7], ['island_tree_02', 0, 1, 5.5], ['tree_small_02', 0, 1, 6], ['jacaranda_tree', 0.1, 1, 12],
];
const HIGH = 1024;
const GAP = 12;
const colors: OverlayOptions[] = [];
const ways: OverlayOptions[] = [];
const cards: object[] = [];
let x = GAP;
for (const [name, left, right, metres] of TREES) {
  const cut = async (kind: string) => {
    const from = sharp(join(folder, `${name}-${kind}.png`));
    const { width = 0, height = 0 } = await from.metadata();
    return from.extract({ left: Math.round(left * width), top: 0, width: Math.floor((right - left) * width), height }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  };
  const [color, way] = [await cut('color'), await cut('normal')];
  const { width, height } = color.info;
  let [l, r, t, b] = [width, 0, height, 0];
  const mean = [0, 0, 0, 0];
  for (let i = 0; i < width * height; i++) {
    const a = color.data[i * 4 + 3]!;
    if (a < 90) continue;
    const [px, py] = [i % width, Math.floor(i / width)];
    [l, r, t, b] = [Math.min(l, px), Math.max(r, px), Math.min(t, py), Math.max(b, py)];
    for (let k = 0; k < 3; k++) mean[k]! += color.data[i * 4 + k]!;
    mean[3]!++;
  }
  // Nothing dark may bleed in round the edges of the leaves.
  for (let i = 0; i < width * height; i++) if (color.data[i * 4 + 3]! < 60) for (let k = 0; k < 3; k++) { color.data[i * 4 + k] = mean[k]! / mean[3]!; way.data[i * 4 + k] = [128, 60, 160][k]!; }
  const box = { left: l, top: t, width: r - l + 1, height: b - t + 1 };
  const wide = Math.min(760, Math.round((box.width / box.height) * (HIGH - 8)));
  const high = Math.round((box.height / box.width) * wide);
  const fitted = (raw: typeof color, seen: boolean) => {
    const one = sharp(raw.data, { raw: { width, height, channels: 4 } }).extract(box);
    return (seen ? one : one.removeAlpha()).png().toBuffer().then((png) => sharp(png).resize(wide, high).png().toBuffer());
  };
  colors.push({ input: await fitted(color, true), left: x, top: HIGH - high });
  ways.push({ input: await fitted(way, false), left: x, top: HIGH - high });
  cards.push({ left: x, wide, high, metres });
  x += wide + GAP;
}
const sheet = (channels: 3 | 4) => ({ create: { width: x, height: HIGH, channels, background: channels === 4 ? { r: 60, g: 65, b: 45, alpha: 0 } : { r: 128, g: 60, b: 160 } } });
await sharp(sheet(4)).composite(colors).webp({ quality: 84, alphaQuality: 90, exact: true }).toFile('public/scans/trees.webp');
await sharp(await sharp(sheet(3)).composite(ways).png().toBuffer()).resize(Math.round(x / 2), HIGH / 2).webp({ quality: 80 }).toFile('public/scans/trees-ways.webp');
await writeFile('src/stage/trees.json', `${JSON.stringify({ width: x, height: HIGH, cards })}\n`);
console.log(x, cards);
