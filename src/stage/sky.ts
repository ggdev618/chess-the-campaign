// Photographed skies and far country, from public/skies. See tools/fetch-skies.ts.
// They are the real light of a real place, so whatever is far off fades into them, and metal reflects them.
import { ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicNodeMaterial, BackSide, RepeatWrapping, SphereGeometry, SRGBColorSpace, Texture, type Node } from 'three/webgpu';
import { asin, atan, cameraPosition, float, fog, max, mix, positionWorld, sin, smoothstep, sqrt, texture, vec2, vec3 } from 'three/tsl';
import { beat, light } from './light.ts';
import { inked } from './material.ts';
import { cloudsAt } from './noise.ts';

export type SkyName = 'arden' | 'carrow' | 'wheat' | 'woods' | 'river' | 'gate' | 'camp' | 'tower';
/** Degrees above the horizon at the top and the bottom of the sharp picture. The small one begins straight up. */
const [TOP, BOTTOM] = [52, -12];

interface Sky { near: Texture; all: Texture }
const skies = new Map<SkyName, Promise<Sky>>();

const blank = () => {
  const one = new Texture(new ImageData(new Uint8ClampedArray([140, 160, 180, 255]), 1, 1) as unknown as HTMLImageElement);
  one.colorSpace = SRGBColorSpace;
  one.flipY = false;
  one.needsUpdate = true;
  return one;
};
/** What is ahead of the camera, sharp. */
const near = texture(blank());
/** Everything there is all round, small. */
const all = texture(blank());

async function open(name: string, round: boolean): Promise<Texture> {
  const answer = await fetch(`${import.meta.env.BASE_URL}skies/${name}.webp`);
  const picture = new Texture(await createImageBitmap(await answer.blob()) as unknown as HTMLImageElement);
  picture.colorSpace = SRGBColorSpace;
  picture.flipY = false;
  picture.wrapS = round ? RepeatWrapping : ClampToEdgeWrapping;
  picture.wrapT = ClampToEdgeWrapping;
  picture.magFilter = LinearFilter;
  picture.minFilter = round ? LinearMipmapLinearFilter : LinearFilter;
  picture.generateMipmaps = round;
  picture.needsUpdate = true;
  return picture;
}
export function loadSky(name: SkyName): Promise<Sky> {
  let found = skies.get(name);
  if (!found) {
    skies.set(name, found = Promise.all([open(name, false), open(`${name}-all`, true)]).then(([near, all]) => ({ near, all })));
    // It can be tried again if the connection was lost.
    found.catch(() => skies.delete(name));
  }
  return found;
}
/** Hangs a sky that has been loaded. */
export function hang(sky: Sky): void {
  near.value = sky.near;
  all.value = sky.all;
}

const degrees = 180 / Math.PI;
const upOf = (way: Node<'vec3'>) => asin(way.y.clamp(-1, 1)).mul(degrees);
const roundOf = (way: Node<'vec3'>) => atan(way.x, way.z.negate()).div(Math.PI);
/** The filter treats light as film does. This is the light that comes out of it looking like the photograph. */
function unfilmed(seen: Node<'vec3'>): Node<'vec3'> {
  const y = seen.min(0.955);
  const [a, b, c] = [y.mul(2.43).sub(2.51), y.mul(0.59).sub(0.03), y.mul(0.14)];
  return max(b.negate().sub(sqrt(b.mul(b).sub(a.mul(c).mul(4)))).div(a.mul(2)), 0).div(light.exposure) as Node<'vec3'>;
}
/** The far country in one direction. A higher `blur` leaves only its colours. */
export function farColor(way: Node<'vec3'>, blur = 0): Node<'vec3'> {
  const at = vec2(roundOf(way).mul(0.5).add(0.5), float(90).sub(upOf(way)).div(90 - BOTTOM).clamp(0.002, 0.995));
  return unfilmed((all as unknown as { sample(at: unknown): { level(n: number): { rgb: Node<'vec3'> } } }).sample(at).level(blur).rgb);
}
export function sharpColor(way: Node<'vec3'>): Node<'vec3'> {
  const [across, up] = [roundOf(way), upOf(way)];
  const at = vec2(across.add(0.5), float(TOP).sub(up).div(TOP - BOTTOM).clamp(0.001, 0.999));
  const inside = smoothstep(0.495, 0.42, across.abs()).mul(smoothstep(TOP - 0.5, TOP - 9, up));
  const seen = (near as unknown as { sample(at: unknown): { level(n: number): { rgb: Node<'vec3'> } } }).sample(at).level(0).rgb;
  return mix(farColor(way), unfilmed(seen), inside) as Node<'vec3'>;
}
/** From the camera to whatever is being painted. */
const looking = () => positionWorld.sub(cameraPosition).normalize() as Node<'vec3'>;

export function sky(): Mesh {
  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  material.colorNode = sharpColor(looking());
  const mesh = new Mesh(new SphereGeometry(900, 48, 32), inked(material, 0));
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  return mesh;
}
/** Far things take on the colour of the air in front of them. */
export const haze = () => {
  const away = positionWorld.sub(cameraPosition).length();
  const way = looking();
  const air = mix(light.haze, farColor(vec3(way.x, way.y.clamp(0.015, 0.06), way.z).normalize() as Node<'vec3'>, 3), light.outdoors);
  return fog(air, float(1).sub(away.div(light.hazeDepth).negate().exp()).clamp(0, 0.94));
};
/** How much of the photograph there is at some distance: all of it from `to` metres on. */
export const melting = (from: number, to: number) => smoothstep(from, to, positionWorld.sub(cameraPosition).length()) as Node<'float'>;
/** The photograph itself, laid over whatever is there. */
export const beyond = () => sharpColor(looking());

/** How much sun gets through. Under the trees it falls in patches, and underground only one shaft of it comes down. */
export function sunThrough(): Node<'float'> {
  // Straight up along the sunlight, so that a patch falls on the ground and on whoever stands in it alike.
  const up = positionWorld.add(light.sunFrom.mul(float(9).sub(positionWorld.y).div(light.sunFrom.y.max(0.2)))) as Node<'vec3'>;
  const middle = smoothstep(5.5, 1.5, positionWorld.xz.length()).mul(0.1);
  const leaves = smoothstep(0.5, 0.58, cloudsAt(up.add(vec3(sin(beat.mul(0.7)).mul(0.05), 0, 0)) as Node<'vec3'>, 0.13).g.add(middle)).mul(0.93).add(0.07);
  const shaft = smoothstep(1.05, 0.28, positionWorld.sub(vec3(-0.1, 1.3, -0.7)).mul(vec3(0.115, 0.125, 0.12)).length()).mul(0.84).add(0.16);
  return mix(mix(shaft, leaves, light.outdoors), float(1), light.open) as Node<'float'>;
}
