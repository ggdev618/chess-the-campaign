// Downloads photographed landscapes (Poly Haven, CC0) and cuts them to size for public/skies.
//   npm run skies            uses .scans-cache for anything already downloaded
// Each becomes two pictures. NAME.webp is the half that the cameras look at, sharp. NAME-all.webp is everything, small: for the
// colour of distant things, and for what metal and water reflect.
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const CACHE = '.scans-cache/skies';
const OUT = 'public/skies';
/** Which photograph, and how far to turn it, from 0 to 1: what is there is straight ahead of the usual camera. The sun is at 0.6 in all of them. */
const SKIES: Record<string, [photo: string, ahead: number]> = {
  arden: ['rural_asphalt_road', 0.2], carrow: ['alps_field', 0.01], wheat: ['evening_meadow', 0.1], woods: ['lilienstein', 0.13],
  river: ['meadow_2', 0.16], gate: ['spaichingen_hill', 0.88], camp: ['immenstadter_horn', 0.93], tower: ['immenstadter_horn', 0.8],
};
/** Anything that wasn't there in the Middle Ages is covered with what is beside it. Measured in the sharp picture. */
const COVER: Record<string, { left: number; top: number; width: number; height: number; from: number }[]> = {
  arden: [{ left: 1610, top: 985, width: 400, height: 150, from: 420 }],
};
/** Degrees above the horizon, at the top and the bottom of the sharp one. The small one goes from straight up to the same bottom. */
export const [TOP, BOTTOM] = [52, -12];

const [WIDE, HIGH] = [8192, 4096];
const row = (degrees: number) => Math.round(((90 - degrees) / 180) * HIGH);
await mkdir(OUT, { recursive: true });
await mkdir(CACHE, { recursive: true });
sharp.cache(false);
for (const [name, [photo, ahead]] of Object.entries(SKIES)) {
  const path = join(CACHE, `${photo}.jpg`);
  if (!existsSync(path)) {
    const files = await (await fetch(`https://api.polyhaven.com/files/${photo}`)).json() as { tonemapped: { url: string } };
    const answer = await fetch(files.tonemapped.url);
    if (!answer.ok) throw new Error(`${answer.status} for ${photo}`);
    await writeFile(path, Buffer.from(await answer.arrayBuffer()));
  }
  const { data, info } = await sharp(await readFile(path), { limitInputPixels: false }).resize(WIDE, HIGH).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  // Turned so that what is ahead comes to the middle.
  const shift = Math.round((ahead - 0.5) * WIDE);
  const turned = Buffer.alloc(data.length);
  for (let y = 0; y < HIGH; y++) for (const [from, to, many] of [[(shift + WIDE) % WIDE, 0, WIDE - ((shift + WIDE) % WIDE)], [0, WIDE - ((shift + WIDE) % WIDE), (shift + WIDE) % WIDE]] as const) {
    data.copy(turned, (y * WIDE + to) * 3, (y * WIDE + from) * 3, (y * WIDE + from + many) * 3);
  }
  const all = () => sharp(turned, { raw: { width: info.width, height: info.height, channels: 3 } });
  for (const { left, top, width, height, from } of COVER[name] ?? []) {
    const [x0, y0] = [WIDE / 4 + left, row(TOP) + top];
    const old = Buffer.from(turned);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const share = Math.min(1, Math.min(x, width - x, y, height - y) / 40);
      for (let k = 0; k < 3; k++) {
        const at = ((y0 + y) * WIDE + x0 + x) * 3 + k;
        turned[at] = old[at]! * (1 - share) + old[at + from * 3]! * share;
      }
    }
  }
  await all().extract({ left: WIDE / 4, top: row(TOP), width: WIDE / 2, height: row(BOTTOM) - row(TOP) }).webp({ quality: 80 }).toFile(join(OUT, `${name}.webp`));
  await all().extract({ left: 0, top: 0, width: WIDE, height: row(BOTTOM) }).resize(1024, 580, { fit: 'fill' }).webp({ quality: 82 }).toFile(join(OUT, `${name}-all.webp`));
  console.log(name);
}
