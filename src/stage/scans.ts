// Scanned rocks, plants and stone surfaces, loaded from public/scans. See tools/fetch-scans.ts.
import { BufferGeometry, Mesh, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, TextureLoader, Texture } from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** One scanned thing: its shape, standing on the ground at the middle, and its pictures. */
export interface Scan { name: string; shape: BufferGeometry; color: Texture; bumps: Texture; /** Something made by hand, in its own colours. */ own?: true }

const FILES = [
  'namaqualand_boulder_03', 'namaqualand_boulder_04', 'namaqualand_boulder_05', 'namaqualand_boulder_06', 'namaqualand_cliff_01',
  'dead_tree_trunk_02', 'tree_stump_01', 'root_cluster_01', 'rock_face_01', 'rock_face_02', 'rock_moss_set_01', 'rock_moss_set_02', 'fern_02', 'shrub_04', 'nettle_plant', 'weed_plant_02', 'grass_medium_01',
  'wine_barrel_01', 'wooden_crate_01', 'wooden_bucket_01', 'wicker_basket_01', 'wooden_ladder', 'large_castle_door',
] as const;
const MADE = /^(wine|wooden|wicker|large)/;
type FileName = (typeof FILES)[number];
export interface Surface { color: Texture; bumps: Texture }
const SURFACES = { stone: 'rock_face_03', bark: 'bark_brown_02', leaves: 'brown_mud_leaves_01', pebbles: 'ganges_river_pebbles', burnt: 'burned_ground_01',
  // These keep their own colours.
  ashlar: 'stone_brick_wall_001', rubble: 'castle_wall_varriation', cobbles: 'cobblestone_floor_08', flags: 'monastery_stone_floor', slates: 'roof_slates_03', tiles: 'clay_roof_tiles_02',
  plaster: 'plaster_stone_wall_01', planks: 'medieval_wood', grassy: 'forrest_ground_01', path: 'grass_path_2',
} as const;
export interface Scans extends Record<keyof typeof SURFACES, Surface> { of: Record<FileName, Scan[]>; trees: Surface }

const at = (name: string) => `${import.meta.env.BASE_URL}scans/${name}`;

async function open(name: FileName): Promise<Scan[]> {
  const { scene } = await new GLTFLoader().loadAsync(at(`${name}.glb`));
  scene.updateMatrixWorld(true);
  const found: Scan[] = [];
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const shape = (o.geometry as BufferGeometry).clone().applyMatrix4(o.matrixWorld);
    shape.computeBoundingBox();
    const { min, max } = shape.boundingBox!;
    // Rocks are measured from the bottom. Things that were made come in several parts, which belong together.
    if (!MADE.test(name)) shape.translate(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2);
    const { map, normalMap } = o.material as MeshStandardMaterial;
    for (const picture of [map!, normalMap!]) picture.anisotropy = 4;
    found.push({ name: o.name, shape, color: map!, bumps: normalMap! });
  });
  if (MADE.test(name)) return [{ ...found[0]!, shape: mergeGeometries(found.map(({ shape }) => shape))!, own: true }];
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

async function picture(name: string, color: boolean): Promise<Texture> {
  const found = await new TextureLoader().loadAsync(at(name));
  found.wrapS = found.wrapT = RepeatWrapping;
  found.anisotropy = 8;
  if (color) found.colorSpace = SRGBColorSpace;
  return found;
}

export async function loadScans(): Promise<Scans> {
  const surface = async ([key, name]: [string, string]) => {
    const [color, bumps] = await Promise.all([picture(`${name}.webp`, true), picture(`${name}-bumps.webp`, false)]);
    return [key, { color, bumps }] as const;
  };
  const [all, surfaces, trees, ways] = await Promise.all([
    Promise.all(FILES.map(open)), Promise.all(Object.entries(SURFACES).map(surface)), picture('trees.webp', true), picture('trees-ways.webp', false),
  ]);
  return { of: Object.fromEntries(FILES.map((name, i) => [name, all[i]!])) as Scans['of'], trees: { color: trees, bumps: ways }, ...(Object.fromEntries(surfaces) as Record<keyof typeof SURFACES, Surface>) };
}
