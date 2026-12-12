// Headless smoke test. Uses an already-installed Chrome/Chromium (never downloads one).
// Serves dist/ with `vite preview`, checks the bundled city renders without WebGL/shader errors,
// mocks api.github.com to load a large repo, and saves screenshots to docs/.
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';

const candidates = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean);
const exe = candidates.find((p) => existsSync(p));
if (!exe) {
  console.log('SKIP: no Chromium binary on this machine');
  process.exit(0);
}
const port = 4179;
const server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'pipe' });
await new Promise((r) => setTimeout(r, 2500));
const errors = [];
const browser = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  const bigTree = process.env.SMOKE_TREE && existsSync(process.env.SMOKE_TREE) ? readFileSync(process.env.SMOKE_TREE, 'utf8') : null;
  await page.route('https://api.github.com/**', async (route) => {
    const url = route.request().url();
    if (url.endsWith('/repos/facebook/react'))
      return route.fulfill({ json: { default_branch: 'main', name: 'react', owner: { login: 'facebook' }, stargazers_count: 240000, description: 'The library for web and native user interfaces.' } });
    if (url.includes('/repos/facebook/react/git/trees/main') && bigTree)
      return route.fulfill({ body: bigTree, contentType: 'application/json' });
    if (url.includes('/repos/nope/'))
      return route.fulfill({ status: 404, json: { message: 'Not Found' } });
    return route.fulfill({ status: 403, json: { message: 'API rate limit exceeded' }, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 900) } });
  });
  mkdirSync('docs', { recursive: true });
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => window.__metropolis.city.rising === false, null, { timeout: 60000 });
  await page.waitForTimeout(500);
  const files = await page.evaluate(() => window.__metropolis.current?.parsed.files.length);
  console.log('sample city files:', files);
  await page.screenshot({ path: 'docs/screenshot.png' });

  // search + legend
  await page.fill('#find-input', 'vite/src/node');
  await page.waitForTimeout(500);
  console.log('search:', await page.textContent('#find-count'));
  await page.screenshot({ path: 'docs/search.png' });
  await page.fill('#find-input', '');

  // top-10 fly-to
  await page.click('#top10 li:first-child');
  await page.waitForTimeout(2200);
  await page.screenshot({ path: 'docs/flyto.png' });

  // hover tooltip at the centre of the screen after going home
  await page.keyboard.press('h');
  await page.waitForTimeout(2200);
  await page.mouse.move(800, 470);
  await page.waitForTimeout(400);
  console.log('tooltip visible:', await page.isVisible('#tooltip'));

  // 404 + rate limit toasts
  await page.fill('#repo-input', 'nope/nothing');
  await page.press('#repo-input', 'Enter');
  await page.waitForSelector('#toast:not([hidden])', { timeout: 5000 });
  console.log('404 toast:', (await page.textContent('#toast')).replace(/\s+/g, ' ').trim());
  await page.fill('#repo-input', 'some/other');
  await page.press('#repo-input', 'Enter');
  await page.waitForTimeout(800);
  console.log('rate-limit toast:', (await page.textContent('#toast')).replace(/\s+/g, ' ').trim());

  if (bigTree) {
    const t0 = Date.now();
    await page.fill('#repo-input', 'facebook/react');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => window.__metropolis.current?.repo === 'react', null, { timeout: 15000 });
    console.log(`facebook/react (mocked API) built in ${Date.now() - t0} ms; files:`, await page.evaluate(() => window.__metropolis.current.parsed.files.length), 'hash:', await page.evaluate(() => location.hash));
    await page.waitForFunction(() => window.__metropolis.city.rising === false, null, { timeout: 60000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: 'docs/react.png' });
    console.log('recent:', await page.evaluate(() => localStorage.getItem('repo-metropolis:recent')));
  }
  const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / 2); }; requestAnimationFrame(f); }));
  console.log('fps (software GL, headless):', fps);
} finally {
  await browser.close();
  server.kill();
}
// expected: the deliberate 404 / 403 responses above are logged by the browser itself
const bad = errors.filter((e) => !/favicon|Failed to load resource/.test(e));
if (bad.length) {
  console.error('console errors:\n' + bad.join('\n'));
  process.exit(1);
}
console.log('SMOKE PASS');
