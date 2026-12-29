// Cloudy patterns kept in one small repeating picture. Reading a picture is far cheaper than working noise out for every dot on screen.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, UnsignedByteType, type Node } from 'three/webgpu';
import { texture, vec2 } from 'three/tsl';
import { seeded } from '../random.ts';

const SIZE = 256;
let made: DataTexture | undefined;

/** Red and green: two soft patterns. Blue: a fine grain. */
function clouds(): DataTexture {
  const random = seeded(77);
  const layer = (cells: number) => {
    const grid = Float32Array.from({ length: cells * cells }, random);
    const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)]!;
    return (u: number, v: number) => {
      const [x, y] = [u * cells, v * cells];
      const [i, j] = [Math.floor(x), Math.floor(y)];
      const ease = (t: number) => t * t * (3 - 2 * t);
      const [a, b] = [ease(x - i), ease(y - j)];
      return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    };
  };
  const soft = () => {
    const [one, two, three, four] = [layer(8), layer(16), layer(32), layer(64)];
    return (u: number, v: number) => one(u, v) * 0.5 + two(u, v) * 0.27 + three(u, v) * 0.15 + four(u, v) * 0.08;
  };
  const [first, second, fine] = [soft(), soft(), layer(128)];
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++) data.set([first, second, fine].map((f) => Math.round(f(i / SIZE, j / SIZE) * 255)).concat(255), (j * SIZE + i) * 4);
  }
  const picture = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  picture.wrapS = picture.wrapT = RepeatWrapping;
  picture.magFilter = LinearFilter;
  picture.minFilter = LinearMipmapLinearFilter;
  picture.generateMipmaps = true;
  picture.needsUpdate = true;
  return picture;
}

/** The pattern at a place in the world, slanted so that upright and level surfaces both get one. About 8 blotches to `1 / scale` metres. */
export function cloudsAt(place: Node<'vec3'>, scale: number): Node<'vec4'> {
  made ??= clouds();
  return texture(made, vec2(place.x.add(place.y.mul(0.31)), place.z.add(place.y.mul(0.87))).mul(scale)) as unknown as Node<'vec4'>;
}
