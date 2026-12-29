// Takes pictures of the look test and times it.
//   npm run look-shots -- folder [view:light:style ...]
import { chromium, firefox } from 'playwright';

const [folder = '.', ...asked] = process.argv.slice(2);
const wanted = asked.length ? asked : [...['back', 'near', 'wide', 'game'].map((view) => `${view}:night:painted`), ...['dawn', 'storm', 'dusk'].map((light) => `back:${light}:plain`)];
const base = process.env.LOOK_URL ?? 'http://localhost:5173/look-test.html';
const inFirefox = process.env.BROWSER === 'firefox';
const browser = inFirefox ? await firefox.launch({ headless: false }) : await chromium.launch({ args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-webgpu'] });
await Promise.all(wanted.map(async (name) => {
  const [view, light, style = 'plain'] = name.split(':');
  const page = await browser.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: Number(process.env.DPR ?? 1) });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(name, m.text().slice(0, 900)); });
  page.on('pageerror', (e) => console.log(name, 'ERROR', e.message));
  await page.goto(`${base}?view=${view}&light=${light}&style=${style}&time=${process.env.TIME ?? 3}&bare${process.env.WEBGL ? '&webgl' : ''}`);
  await page.waitForFunction(() => Number(document.querySelector<HTMLElement>('#look')?.dataset.frames ?? 0) > 2, null, { timeout: 60_000 }).catch(() => console.log(name, 'never drew'));
  await page.screenshot({ path: `${folder}/${view}-${light}-${style}.png` });
}));
await browser.close();
