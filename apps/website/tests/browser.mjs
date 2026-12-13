import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { passwordHash } from '../src/auth';
import { handle } from '../src/server';

const password = 'ab'.repeat(24);
const env = { ADMIN_USER: 'admin', ADMIN_PASSWORD_HASH: await passwordHash(password), SESSION_SECRET: 'ed'.repeat(32) };
const staticPaths = new Set(['/assets/site.css', '/assets/menu.js', '/assets/mountains.webp', '/assets/forms.webp', '/assets/balance.webp', '/assets/coast.webp']);
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/') return new Response(Bun.file('public/index.html'));
    if (staticPaths.has(pathname)) return new Response(Bun.file('public' + pathname));
    return handle(request, env);
  },
});
let browser;
try {
  browser = await chromium.launch();
  const screenshots = process.env.WEBSITE_SCREENSHOTS;
  if (screenshots) await mkdir(screenshots, { recursive: true });
  for (const [name, width, height, columns] of [['desktop', 1440, 1000, 4], ['tablet', 800, 1000, 2], ['mobile', 375, 860, 1]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(server.url.href);
    await page.locator('h1').waitFor();
    assert.equal(await page.locator('.benefits').evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length), columns);
    assert.ok(await page.locator('body').evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (screenshots) {
      await page.locator('img').evaluateAll(async images => {
        for (const image of images) image.loading = 'eager';
        await Promise.all(images.map(image => image.decode()));
      });
      await page.screenshot({ path: screenshots + '/' + name + '.png', fullPage: true });
    }
    if (name === 'mobile') {
      const menu = page.getByRole('button', { name: 'Menú' });
      await menu.click();
      assert.equal(await menu.getAttribute('aria-expanded'), 'true');
      await page.keyboard.press('Escape');
      assert.equal(await menu.getAttribute('aria-expanded'), 'false');
      await menu.click();
    }
    await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Guías' }).click();
    assert.equal(new URL(page.url()).hash, '#flujo');
    await page.getByRole('link', { name: 'Administración' }).click();
    await page.waitForURL('**/admin/login?*');
    assert.equal(await page.locator('h1').innerText(), 'Acceso privado');
    await page.getByLabel('Usuario').fill('admin');
    await page.getByLabel('Contraseña').fill(password);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.waitForURL('**/admin');
    assert.equal(await page.locator('h1').innerText(), 'Fuentes de GitHub no configuradas');
    await page.goto(new URL('/admin/actions/1/report/1?format=json', server.url).href);
    assert.equal(await page.locator('h1').innerText(), 'Fuentes de GitHub no configuradas');
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  server.stop(true);
}
