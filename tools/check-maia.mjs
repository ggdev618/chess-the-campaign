// Opens the Maia-3 proof page in Firefox and Chromium and reports what it says.
//   node tools/check-maia.mjs [--built] [screenshot folder]
import { chromium, firefox } from 'playwright';
import { createServer, preview } from 'vite';

const built = process.argv.includes('--built');
const shots = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
const server = built
  ? await preview({ preview: { port: 0 } })
  : await createServer({ cacheDir: 'node_modules/.vite-checks', server: { port: 0 } }).then((s) => s.listen());
const url = `${server.resolvedUrls.local[0]}maia-proof.html`;

let failed = false;
await Promise.all([firefox, chromium].map(async (type) => {
  const browser = await type.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
    const problems = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    await page.goto(url);
    await page.waitForFunction(() => window.proof, null, { timeout: 90_000 });
    const proof = await page.evaluate(() => window.proof);
    const ok = !proof.error && proof.worstDifference < 0.005 && problems.length === 0;
    failed ||= !ok;
    console.log(ok ? 'PASS' : 'FAIL', type.name(), built ? 'built' : 'dev', JSON.stringify({ ...proof, problems }, null, 1));
    if (shots) await page.screenshot({ path: `${shots}/maia-${type.name()}.png`, fullPage: true });
  } catch (error) {
    failed = true;
    console.log('FAIL', type.name(), error.message);
  } finally {
    await browser.close();
  }
}));
await server.close();
process.exit(failed ? 1 : 0);
