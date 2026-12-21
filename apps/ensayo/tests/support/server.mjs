// @ts-check
import { createServer } from 'node:http';
import { readFile, access } from 'node:fs/promises';
import { resolve, extname } from 'node:path';

const SMOKE_ALLOWLIST = new Set([
  'index.html',
  'collaboration.js',
  'history-model.js',
  'history-panel-web.js',
  'app.js',
  'controller.js',
  'state.js',
  'commands.js',
  'native.js',
  'motion.js',
  'format.js',
  'components.js',
  'shell.js',
  'feedback.js',
  'navigation.js',
  'screens.js',
  'styles.css',
  'tokens.css',
  'components.css',
  'screens.css',
  'layout.css',
  'catalog.css',
  'catalog.js',
  'song-form.js',
  'song-files.js',
  'reader.js',
  'charts.js',
  'reader.css',
  'remote.js',
  'remote.css',
  'viewer.js',
  'viewer.css',
  'lan-web.js',
  'setlists.js',
  'setlists.css',
  'connection-view.js',
  'connections.js',
  'connections.css',
  'backup-ui.js',
  'adapters/tauri.js',
  'pwa.js',
]);

/** @type {Record<string, string>} */
const MIME_TYPES = {
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.css': 'text/css',
  '.html': 'text/html',
  '.webmanifest': 'application/manifest+json',
};

/**
 * Arranca servidor HTTP estático con lista blanca estricta para `smoke.mjs`.
 *
 * @param {string} webRoot
 */
export async function startSmokeServer(webRoot) {
  const server = createServer(async (request, response) => {
    const url = request.url || '/';
    const name = url === '/' ? 'index.html' : url.slice(1);
    if (!SMOKE_ALLOWLIST.has(name)) {
      response.writeHead(404).end();
      return;
    }
    const contentType = name.endsWith('.js')
      ? 'text/javascript'
      : name.endsWith('.css')
        ? 'text/css'
        : 'text/html';
    response.setHeader('content-type', contentType);
    try {
      response.end(await readFile(resolve(webRoot, name)));
    } catch {
      response.writeHead(404).end();
    }
  });

  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      done(undefined);
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Unexpected server address');
  }
  const baseUrl = `http://127.0.0.1:${address.port}/`;
  return {
    baseUrl,
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((done, reject) => server.close((error) => error ? reject(error) : done(undefined))),
  };
}

/**
 * Arranca servidor HTTP estándar (compatible con Node y Bun) para pruebas PWA/WASM/Service Worker.
 *
 * @param {string} webRoot
 * @param {() => number} getAssetVersion
 */
export async function startPwaServer(webRoot, getAssetVersion) {
  const root = resolve(webRoot);
  const server = createServer(async (request, response) => {
    const reqUrl = new URL(request.url || '/', 'http://127.0.0.1');
    const path = decodeURIComponent(reqUrl.pathname);
    if (path === '/index.html') {
      response.writeHead(308, { Location: '/' }).end();
      return;
    }
    const filename = resolve(root, '.' + (path === '/' ? '/index.html' : path));
    if (filename !== root && !filename.startsWith(root + '\\') && !filename.startsWith(root + '/')) {
      response.writeHead(404).end();
      return;
    }
    try {
      await access(filename);
    } catch {
      response.writeHead(404).end();
      return;
    }
    if (path === '/public-assets.js') {
      const content = await readFile(filename, 'utf8');
      response.writeHead(200, {
        'Content-Type': 'text/javascript',
        'Cache-Control': 'no-store',
      });
      response.end(`${content}\nself.PUBLIC_CACHE+='-test-${getAssetVersion()}';`);
      return;
    }
    const type = MIME_TYPES[extname(filename)];
    response.writeHead(200, {
      ...(type ? { 'Content-Type': type } : {}),
      'Cache-Control': 'no-cache',
    });
    response.end(await readFile(filename));
  });

  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      done(undefined);
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Unexpected PWA server address');
  }
  return {
    baseUrl: `http://127.0.0.1:${address.port}/`,
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((done, reject) => server.close((error) => error ? reject(error) : done(undefined))),
  };
}
