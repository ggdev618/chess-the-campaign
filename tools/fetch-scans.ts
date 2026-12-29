// Downloads the scanned rocks and plants (Poly Haven, CC0) and slims them down into public/scans.
//   npm run scans            uses .scans-cache for anything already downloaded
//   npm run scans -- fern_02 only that one
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, prune, simplifyPrimitive, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const CACHE = '.scans-cache';
const OUT = 'public/scans';

/** Name, then about how many triangles to keep in each mesh, then the size of its pictures. */
const ROCKS: Record<string, [triangles: number, pixels: number]> = {
  namaqualand_boulder_03: [16_000, 2048], namaqualand_boulder_04: [16_000, 2048], namaqualand_boulder_05: [12_000, 1024], namaqualand_boulder_06: [12_000, 1024],
  namaqualand_cliff_01: [40_000, 2048], rock_face_01: [20_000, 2048], rock_face_02: [20_000, 2048], rock_moss_set_01: [8_000, 2048], rock_moss_set_02: [6_000, 2048],
  dead_tree_trunk_02: [12_000, 1024], tree_stump_01: [12_000, 1024], root_cluster_01: [14_000, 1024],
};
const PLANTS: Record<string, number> = { fern_02: 2_400, shrub_04: 14_000, nettle_plant: 1_800, weed_plant_02: 1_200, grass_medium_01: 500 };
const SURFACES: Record<string, number> = { rock_face_03: 2048, bark_brown_02: 1024, brown_mud_leaves_01: 1024, ganges_river_pebbles: 1024, burned_ground_01: 1024 };

interface Remote { url: string; size: number; include?: Record<string, Remote> }
type Files = Record<string, Record<string, Record<string, Remote>>>;

async function get(url: string, path: string): Promise<Buffer> {
  const full = resolve(path);
  if (!full.startsWith(resolve(CACHE) + sep)) throw new Error(`Refusing to write outside the cache: ${path}`);
  if (!existsSync(full)) {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`${answer.status} for ${url}`);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, Buffer.from(await answer.arrayBuffer()));
  }
  return readFile(full);
}
const files = async (name: string) => JSON.parse((await get(`https://api.polyhaven.com/files/${name}`, join(CACHE, name, 'files.json'))).toString()) as Files;

async function model(name: string, size: '1k' | '2k') {
  const all = await files(name);
  const { url, include = {} } = all.gltf![size]!.gltf!;
  const path = join(CACHE, name, `${name}.gltf`);
  await get(url, path);
  await Promise.all(Object.entries(include).map(([to, { url }]) => get(url, join(CACHE, name, to))));
  const cut = all.Alpha?.['1k']?.jpg;
  return { document: await new NodeIO().read(path), cut: cut && await get(cut.url, join(CACHE, name, 'Alpha.jpg')) };
}

/** Every rock ends up the same pale grey, with only a trace of its own colour, so the light decides the colour. */
async function pale(picture: Uint8Array, pixels: number, contrast = 34): Promise<Buffer> {
  const small = await sharp(picture).resize(pixels, pixels).removeAlpha().modulate({ saturation: 0.22 }).toBuffer();
  const { channels } = await sharp(small).stats();
  const mean = channels.reduce((sum, c) => sum + c.mean, 0) / 3;
  const spread = channels.reduce((sum, c) => sum + c.stdev, 0) / 3;
  const gain = Math.min(1.7, contrast / spread);
  return sharp(small).linear(gain, 150 - mean * gain).webp({ quality: 82 }).toBuffer();
}

async function slim(name: string, triangles: number, pixels: number, plant: boolean): Promise<void> {
  const { document, cut } = await model(name, plant ? '1k' : '2k');
  await MeshoptSimplifier.ready;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const shape of mesh.listPrimitives()) {
      for (const semantic of shape.listSemantics()) if (!['POSITION', 'NORMAL', 'TEXCOORD_0'].includes(semantic)) shape.setAttribute(semantic, null);
    }
  }
  await document.transform(weld());
  for (const mesh of document.getRoot().listMeshes()) {
    const count = mesh.listPrimitives().reduce((sum, s) => sum + s.getIndices()!.getCount() / 3, 0);
    mesh.setExtras({ ratio: Math.min(1, triangles / count) });
  }
  // One pass for each mesh, because each has its own share to keep.
  for (const mesh of document.getRoot().listMeshes()) {
    const { ratio } = mesh.getExtras() as { ratio: number };
    if (ratio < 1) for (const shape of mesh.listPrimitives()) simplifyPrimitive(shape, { simplifier: MeshoptSimplifier, ratio, error: plant ? 0.05 : 0.01 });
    mesh.setExtras({});
  }
  for (const material of document.getRoot().listMaterials()) {
    material.setMetallicRoughnessTexture(null).setOcclusionTexture(null);
    const color = material.getBaseColorTexture()!;
    const bumps = material.getNormalTexture()!;
    if (plant) {
      const mask = cut && await sharp(cut).resize(pixels, pixels).greyscale().toColourspace('b-w').raw().toBuffer();
      let picture = sharp(color.getImage()!).resize(pixels, pixels);
      if (mask) picture = picture.joinChannel(mask, { raw: { width: pixels, height: pixels, channels: 1 } });
      color.setImage(await picture.webp({ quality: 82, alphaQuality: 90 }).toBuffer());
    } else color.setImage(await pale(color.getImage()!, pixels));
    color.setMimeType('image/webp').setURI('');
    bumps.setImage(await sharp(bumps.getImage()!).resize(pixels, pixels).webp({ quality: 86 }).toBuffer()).setMimeType('image/webp').setURI('');
  }
  await document.transform(dedup(), prune());
  // One buffer, so that it can be a single file.
  const [first, ...others] = document.getRoot().listBuffers();
  for (const a of document.getRoot().listAccessors()) a.setBuffer(first!);
  for (const other of others) other.dispose();
  document.createExtension(EXTTextureWebP).setRequired(true);
  await writeFile(join(OUT, `${name}.glb`), await new NodeIO().registerExtensions([EXTTextureWebP]).writeBinary(document));
}

async function surface(name: string, pixels: number): Promise<void> {
  const all = await files(name);
  const picture = (map: string) => get(all[map]!['2k']!.jpg!.url, join(CACHE, name, `${map}.jpg`));
  const [color, bumps] = await Promise.all([picture('Diffuse'), picture('nor_gl')]);
  await writeFile(join(OUT, `${name}.webp`), await pale(color, pixels, 26));
  await writeFile(join(OUT, `${name}-bumps.webp`), await sharp(bumps).resize(pixels, pixels).webp({ quality: 86 }).toBuffer());
}

await mkdir(OUT, { recursive: true });
const only = process.argv.slice(2);
const wanted = (name: string) => !only.length || only.includes(name);
for (const [name, [triangles, pixels]] of Object.entries(ROCKS)) if (wanted(name)) await slim(name, triangles, pixels, false);
for (const [name, triangles] of Object.entries(PLANTS)) if (wanted(name)) await slim(name, triangles, 1024, true);
for (const [name, pixels] of Object.entries(SURFACES)) if (wanted(name)) await surface(name, pixels);
console.log(`Done: ${Object.keys(ROCKS).length} rocks, ${Object.keys(PLANTS).length} plants, ${Object.keys(SURFACES).length} surfaces`);
