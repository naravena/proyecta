import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { passwordHash } from '../src/auth';
import { fixture } from './github-fixture';
import { handle } from '../src/server';

const password = 'ab'.repeat(24);
const env = { ADMIN_USER: 'admin', ADMIN_PASSWORD_HASH: await passwordHash(password), SESSION_SECRET: 'ed'.repeat(32) };
const github = fixture();
let useGitHub = false;
const staticPaths = new Set(['/assets/workspace.css', '/assets/workspace.js', '/assets/site.css', '/assets/menu.js', '/assets/mountains.webp', '/assets/forms.webp', '/assets/balance.webp', '/assets/coast.webp']);
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/') return new Response(Bun.file('public/index.html'));
    if (staticPaths.has(pathname)) return new Response(Bun.file('public' + pathname));
    return useGitHub ? handle(request, { ...env, WEBSITE_GITHUB_TOKEN: 'synthetic-only' }, github) : handle(request, env);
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
  useGitHub = true;
  for (const [name, width] of [['desktop', 1440], ['tablet', 800], ['mobile', 375]]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, extraHTTPHeaders: { 'CF-Connecting-IP': 'browser-' + name } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(8000);
    const direct = new URL('/admin/docs?doc=docs%2FSTATUS.md', server.url).href;
    await page.goto(direct);
    await page.waitForURL(/\/admin\/login/);
    await page.getByLabel('Usuario').fill('admin');
    await page.getByLabel('Contraseña').fill(password);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.waitForURL(direct);
    await page.getByRole('heading', { name: 'DOCUMENTO PRIVADO' }).waitFor();
    assert.ok(await page.locator('body').evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const navigation = page.getByRole('navigation', { name: 'Secciones' });
    const sidebar = page.getByRole('button', { name: 'Barra lateral' });
    if (name === 'mobile') {
      assert.equal(await navigation.isVisible(), false);
      await sidebar.click();
    }
    await navigation.getByRole('link', { name: 'Documentación' }).waitFor();
    await page.getByRole('navigation', { name: 'Árbol de documentación' }).getByText('qa', { exact: true }).click();
    await page.getByRole('link', { name: 'TRACEABILITY.md', exact: true }).waitFor();
    await page.getByLabel('Tema', { exact: true }).selectOption('light');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    await page.getByLabel('Tema', { exact: true }).selectOption('dark');
    if (name !== 'mobile') {
      await page.getByLabel('Ancho de la barra').focus();
      await page.keyboard.press('End');
      assert.equal(await page.locator('#workspace-sidebar').evaluate(node => Math.round(node.getBoundingClientRect().width)), 360);
    }
    if (screenshots) await page.screenshot({ path: screenshots + '/workspace-' + name + '.png', fullPage: true });
    await sidebar.click();
    await page.reload();
    assert.equal(await sidebar.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await sidebar.click();
    if (name !== 'mobile') assert.equal(await page.getByLabel('Ancho de la barra').inputValue(), '360');
    await page.getByLabel('Buscar documentos y escenarios').fill('QA-PRO-001');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await page.getByRole('heading', { name: 'Búsqueda' }).waitFor();
    await page.getByRole('link', { name: 'QA-PRO-001 · Función' }).click();
    await page.locator('.source .syntax-keyword').first().waitFor();
    await navigation.getByRole('link', { name: 'Trazabilidad' }).click();
    const id = page.getByRole('button', { name: 'Ordenar por ID', exact: true });
    await id.click();
    assert.equal(await id.locator('..').getAttribute('aria-sort'), 'ascending');
    await page.getByLabel('Filtrar tabla').fill('sin coincidencia');
    assert.equal(await page.getByRole('status').innerText(), '0 de 1 filas');
    if (name === 'mobile') {
      assert.equal(await sidebar.getAttribute('aria-expanded'), 'false');
      await sidebar.click();
    }
    await navigation.getByRole('link', { name: 'Informes' }).click();
    await page.getByRole('link', { name: 'desktop-test-results' }).click();
    await page.getByRole('heading', { name: 'desktop.xml' }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Descargar evidencias' }).count(), 0);
    const response = await page.context().request.get(new URL('/admin/actions/101/artifact/202', server.url).href);
    assert.equal(response.status(), 403);
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await page.waitForURL(/\/admin\/login/);
    const privateReport = await page.context().request.get(new URL('/admin/actions/101/report/202?format=json', server.url).href);
    assert.equal(privateReport.status(), 401);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  server.stop(true);
}
