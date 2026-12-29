// Makes the people: real bodies (MakeHuman, CC0) in clothes that a cloth simulation (Blender) has let fall on them.
//   npm run people                 everybody
//   npm run people -- pawn queen   only these
//   npm run people -- pictures     only the pictures of skin, hair, cloth and metal
// Needs a Python with `bpy` (pip install bpy numpy), named by BLENDER_PYTHON. Downloads go to .people-cache. The result is public/people.
import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import sharp, { type Sharp } from 'sharp';

const CACHE = process.env.PEOPLE_CACHE ?? '.people-cache';
const OUT = 'public/people';
const ROLES = ['pawn', 'knight', 'rook', 'bishop', 'queen', 'king', 'horse'];
/** Lyndon Daniels' horse, CC0: https://opengameart.org/content/rigged-horse */
const HORSE = 'https://opengameart.org/sites/default/files/riggedHorse.blend';
const HUMAN = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/';
const PACKS = ['makehuman_system_assets/makehuman_system_assets_cc0', 'skins02/skins02_cc0', 'hair01/hair01_cc0'];
/** From ambientCG and Poly Haven, both CC0. */
const AMBIENT = ['Chainmail004', 'Metal041A', 'Fabric066', 'Fabric030', 'Leather030'];
const HAVEN = ['floral_jacquard', 'velour_velvet', 'curly_teddy_natural'];

async function get(url: string, path: string): Promise<void> {
  if (existsSync(path)) return;
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${answer.status} for ${url}`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, Buffer.from(await answer.arrayBuffer()));
}
/** Each archive in its own folder. */
async function unpack(url: string, folder: string): Promise<void> {
  if (existsSync(folder)) return;
  await get(url, `${folder}.zip`);
  await mkdir(folder, { recursive: true });
  execFileSync('unzip', ['-qo', `${folder}.zip`, '-d', folder]);
}

async function fetchAll(): Promise<void> {
  const core = join(CACHE, 'core');
  const list = join(CACHE, 'tree.json');
  await get('https://api.github.com/repos/makehumancommunity/makehuman/git/trees/master?recursive=1', list);
  const { tree } = JSON.parse(await readFile(list, 'utf8')) as { tree: { path: string; type: string }[] };
  const wanted = tree.filter(({ type }) => type === 'blob').map(({ path }) => path.replace('makehuman/data/', ''))
    .filter((path) => /^(3dobjs\/base\.obj|rigs\/default(\.mhskel|_weights\.mhw)|eyes\/materials\/brown_eye\.png|targets\/(macrodetails|nose|chin|cheek|head|mouth|forehead)\/.*\.target)$/.test(path) && !/\/(african|asian)-/.test(path));
  for (let i = 0; i < wanted.length; i += 16) await Promise.all(wanted.slice(i, i + 16).map((path) => get(HUMAN + path, join(core, path))));
  await Promise.all([
    get(HORSE, join(CACHE, 'horse/riggedHorse.blend')),
    ...PACKS.map((pack) => unpack(`https://files.makehumancommunity.org/asset_packs/${pack}.zip`, join(CACHE, pack.split('/')[1]!))),
    ...AMBIENT.map((name) => unpack(`https://ambientcg.com/get?file=${name}_1K-JPG.zip`, join(CACHE, name))),
    ...HAVEN.map(async (name) => {
      const answer = await fetch(`https://api.polyhaven.com/files/${name}`);
      const files = await answer.json() as Record<string, { '1k': { jpg: { url: string } } }>;
      await Promise.all([['Diffuse', 'color'], ['nor_gl', 'normal']].map(([kind, as]) => get(files[kind!]!['1k'].jpg.url, join(CACHE, name, `${as}.jpg`))));
    }),
  ]);
}

const webp = (picture: Sharp, name: string, quality = 86) => picture.webp({ quality, alphaQuality: 90 }).toFile(join(OUT, `${name}.webp`));

/** Must match SKIN in tools/people/make.py. */
const SKIN = [[0.641, 0.149, 0.994, 0.818, 0, 0, 1.494], [0.361, 0.011, 0.554, 0.198, 0.54, 0, 1.15], [0.57, 0.01, 0.763, 0.197, 0.77, 0, 1.15], [0.009, 0.645, 0.752, 0.975, 0.54, 0.25, 0.6]] as const;
const SKINS: Record<string, string> = {
  young: 'makehuman_system_assets_cc0/skins/young_caucasian_male2', grown: 'makehuman_system_assets_cc0/skins/middleage_caucasian_male', rough: 'skins02_cc0/skins/jartur69_middleage_slavic_male_with_genitals_and_beard',
  freckled: 'skins02_cc0/skins/toigo_light_skin_male_freckles', old: 'makehuman_system_assets_cc0/skins/old_caucasian_male', bearded: 'skins02_cc0/skins/jartur69_old_slavic_male_with_genitals_and_beard',
  lady: 'makehuman_system_assets_cc0/skins/young_caucasian_female2', dame: 'makehuman_system_assets_cc0/skins/middleage_caucasian_female',
};
/** The face, the neck and the hands. Whatever clothes cover is never copied. */
async function skins(): Promise<void> {
  const size = 1024;
  const shown = (await Promise.all((await readdir(CACHE)).filter((name) => /^shown-.*\.json$/.test(name)).map(async (name) => JSON.parse(await readFile(join(CACHE, name), 'utf8')) as number[][]))).flat();
  if (!shown.length) throw new Error('Make the people first: which parts of a skin show is not known yet.');
  const seen = [...new Set(shown.map((t) => t.join(' ')))].map((t) => t.split(' ').map(Number));
  await Promise.all(Object.entries(SKINS).map(async ([name, folder]) => {
    const from = join(CACHE, folder);
    const file = (await readdir(from)).find((one) => /\.(png|jpg)$/i.test(one) && !/spec|norm/i.test(one))!;
    const { width: w, height: h } = await sharp(join(from, file)).metadata();
    const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><path fill="#fff" stroke="#fff" stroke-width="7" stroke-linejoin="round" d="${seen.map((t) => `M${t[0]! * w!} ${(1 - t[1]!) * h!}L${t[2]! * w!} ${(1 - t[3]!) * h!}L${t[4]! * w!} ${(1 - t[5]!) * h!}Z`).join('')}"/></svg>`);
    const only = await sharp(join(from, file)).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
    const pieces = await Promise.all(SKIN.map(async ([x0, y0, x1, y1, left, top, grow]) => ({
      input: await sharp(only).extract({ left: Math.round(x0 * w!), top: Math.round((1 - y1) * h!), width: Math.round((x1 - x0) * w!), height: Math.round((y1 - y0) * h!) })
        .resize(Math.round((x1 - x0) * grow * size), Math.round((y1 - y0) * grow * size), { fit: 'fill' }).png().toBuffer(),
      left: Math.round(left * size), top: Math.round(top * size),
    })));
    const flat = await sharp({ create: { width: size, height: size, channels: 3, background: '#c89a80' } }).composite(pieces).png().toBuffer();
    await webp(sharp(flat), `skin-${name}`, 90);
  }));
}

/** One picture for a cloth: which way the surface leans in red and green, and light and dark in blue. */
async function weave(name: string, color: string, normal: string, size: number, stretch = 1): Promise<void> {
  const read = (path: string) => sharp(path).resize(size, size).removeAlpha();
  const [grey, ways] = await Promise.all([read(color).greyscale().raw().toBuffer({ resolveWithObject: true }), read(normal).raw().toBuffer()]);
  const n = size * size;
  const step = grey.info.channels;
  let [sum, square] = [0, 0];
  for (let i = 0; i < n; i++) { const v = grey.data[i * step]!; sum += v; square += v * v; }
  const mean = sum / n;
  const spread = Math.max(1, Math.sqrt(square / n - mean * mean));
  // Every cloth is as light on the whole as every other, so that its colour can be chosen.
  const gain = Math.min(stretch * 128 / mean, stretch * 42 / spread);
  const out = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    out[i * 3] = ways[i * 3]!;
    out[i * 3 + 1] = ways[i * 3 + 1]!;
    out[i * 3 + 2] = Math.max(0, Math.min(255, 128 + (grey.data[i * step]! - mean) * gain));
  }
  await webp(sharp(out, { raw: { width: size, height: size, channels: 3 } }), name, 90);
}

/** Hair in grey, so that it can have any colour, with where it is in the alpha. */
async function strands(name: string, path: string, size: number): Promise<void> {
  const { data, info } = await sharp(path).resize(size, size, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let [sum, much] = [0, 0];
  const light = (i: number) => 0.3 * data[i]! + 0.59 * data[i + 1]! + 0.11 * data[i + 2]!;
  for (let i = 0; i < data.length; i += 4) { sum += light(i) * data[i + 3]!; much += data[i + 3]!; }
  const gain = 128 / Math.max(1, sum / much);
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = Math.min(255, light(i) * gain);
  await webp(sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }), name);
}
/** Four tufts of a beard side by side, thinning toward the bottom. */
async function tufts(): Promise<void> {
  const [w, h] = [512, 512];
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let lines = '';
  for (let tuft = 0; tuft < 4; tuft++) {
    for (let i = 0; i < 130; i++) {
      const x = tuft * 128 + 14 + random() * 100;
      const end = tuft * 128 + 64 + (x - tuft * 128 - 64) * (0.35 + random() * 0.5);
      const long = h * (0.55 + 0.45 * random());
      const grey = Math.round(70 + random() * 150);
      lines += `<path d="M${x} -4 Q${x + (random() - 0.5) * 26} ${long * 0.55} ${end} ${long}" stroke="rgb(${grey},${grey},${grey})" stroke-width="${1 + random() * 1.5}" fill="none" stroke-linecap="round"/>`;
    }
  }
  await webp(sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${lines}</svg>`)), 'hair-beard');
}

async function pictures(): Promise<void> {
  const system = join(CACHE, 'makehuman_system_assets_cc0');
  const ambient = (name: string) => [join(CACHE, name, `${name}_1K-JPG_Color.jpg`), join(CACHE, name, `${name}_1K-JPG_NormalGL.jpg`)] as const;
  const haven = (name: string) => [join(CACHE, name, 'color.jpg'), join(CACHE, name, 'normal.jpg')] as const;
  const horse = (name: string) => sharp(join(CACHE, 'horse', `${name}.png`)).resize(1024, 1024, { fit: 'inside' });
  await Promise.all([
    webp(horse('coat').removeAlpha(), 'horse-coat', 88), webp(horse('ways').removeAlpha(), 'horse-ways', 90), webp(horse('hair'), 'horse-hair', 88), webp(horse('eye').resize(256, 256), 'horse-eye', 88),
    skins(),
    weave('linen', ...ambient('Fabric066'), 512), weave('wool', ...ambient('Fabric030'), 512), weave('leather', ...ambient('Leather030'), 512), weave('mail', ...ambient('Chainmail004'), 1024, 1.4),
    weave('steel', join(CACHE, 'Metal041A/Metal041A_1K-JPG_Roughness.jpg'), ambient('Metal041A')[1], 1024), weave('brocade', ...haven('floral_jacquard'), 1024, 1.3), weave('velvet', ...haven('velour_velvet'), 512), weave('fur', ...haven('curly_teddy_natural'), 512),
    strands('hair-long', join(system, 'hair/long01/long01_diffuse.png'), 1024), strands('hair-short', join(system, 'hair/short04/short04_diffuse.png'), 512),
    strands('hair-bob', join(CACHE, 'hair01_cc0/hair/toigo_curled_under_bob/GingerHair.png'), 1024),
    ...['eyebrow001', 'eyebrow009'].map((name) => strands(`brow-${name.slice(-1)}`, join(system, `eyebrows/${name}/${name}.png`), 256)),
    strands('lash', join(system, 'eyelashes/eyelashes01/eyelashes01.png'), 256), tufts(),
    sharp(join(CACHE, 'core/eyes/materials/brown_eye.png')).metadata().then(({ width: w }) => webp(sharp(join(CACHE, 'core/eyes/materials/brown_eye.png')).extract({ left: Math.round(w! * 0.4075), top: Math.round(w! * 0.0125), width: Math.round(w! * 0.575), height: Math.round(w! * 0.575) }).resize(256, 256).flatten({ background: '#ccc' }), 'eye', 90)),
  ]);
}

const wanted = process.argv.slice(2);
await mkdir(OUT, { recursive: true });
await fetchAll();
if (!wanted.includes('pictures')) {
  const python = process.env.BLENDER_PYTHON;
  if (!python) throw new Error('Set BLENDER_PYTHON to a Python that has bpy and numpy.');
  await mkdir(join(CACHE, 'attic'), { recursive: true });
  // They don't need each other, so they are made side by side.
  const done = await Promise.all((wanted.length ? wanted : ROLES).map((role) => promisify(execFile)(python, ['-I', 'tools/people/make.py', CACHE, OUT, role], { env: { ...process.env, ATTIC: join(CACHE, 'attic') }, maxBuffer: 1 << 28 })));
  for (const { stdout } of done) console.log(stdout.split('\n').filter((line) => line.includes('triangles')).join('\n'));
}
await pictures();
