'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
assert.equal(manifest.start_url, './');
assert.equal(manifest.scope, './');
assert.equal(manifest.display, 'standalone');
assert.ok(manifest.icons.some(icon => icon.sizes === '192x192'));
assert.ok(manifest.icons.some(icon => icon.sizes === '512x512'));
for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(root, icon.src.replace(/^\.\//, ''))), 'missing manifest icon: ' + icon.src);

const handlers = {};
const cached = [];
let cacheDeleted = [];
const cache = { async addAll(urls) { cached.push(...urls); }, async match(request) { const url = typeof request === 'string' ? request : request.url; return url && url.endsWith('/game/index.html') ? { source: 'cached-index' } : null; }, async put() {} };
const fakeCaches = {
  async open() { return cache; },
  async keys() { return ['stardrift-app-shell-old', 'other-cache']; },
  async delete(name) { cacheDeleted.push(name); return true; }
};
const self = {
  location: { origin: 'https://example.github.io' },
  registration: { scope: 'https://example.github.io/game/' },
  clients: { async claim() {} },
  addEventListener(type, fn) { handlers[type] = fn; },
  async skipWaiting() {}
};
const source = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
vm.runInNewContext(source, { self, caches: fakeCaches, URL, fetch: async () => { throw new Error('offline test'); }, Response: { error() { return {}; } }, Promise });
assert.ok(handlers.install && handlers.activate && handlers.fetch, 'service worker lifecycle handlers must exist');
let installPromise;
handlers.install({ waitUntil(p) { installPromise = p; } });
installPromise.then(async () => {
  assert.ok(cached.length > 0, 'precache list must not be empty');
  for (const url of cached) {
    assert.ok(!/^https?:\/\//i.test(url), 'precache must use only relative same-origin URLs');
    if (url === './') continue;
    assert.ok(fs.existsSync(path.join(root, url.replace(/^\.\//, ''))), 'missing precached asset: ' + url);
  }
  let activatePromise;
  handlers.activate({ waitUntil(p) { activatePromise = p; } });
  await activatePromise;
  assert.deepEqual(cacheDeleted, ['stardrift-app-shell-old']);

  let navigationResponse;
  const navigationEvent = {
    request: { method: 'GET', mode: 'navigate', url: 'https://example.github.io/game/' },
    respondWith(promise) { navigationResponse = promise; },
    waitUntil(promise) { promise.catch(() => {}); }
  };
  handlers.fetch(navigationEvent);
  const offlinePage = await navigationResponse;
  assert.equal(offlinePage.source, 'cached-index', 'offline navigation must fall back to the cached app entry');

  let crossOriginIntercepted = false;
  handlers.fetch({
    request: { method: 'GET', mode: 'cors', url: 'https://cdn.example.net/external.js' },
    respondWith() { crossOriginIntercepted = true; }
  });
  assert.equal(crossOriginIntercepted, false, 'cross-origin requests must bypass the service worker cache strategy');

  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /rel="manifest" href="\.\/manifest\.webmanifest"/);
  assert.match(html, /register\('\.\/service-worker\.js'/);
  assert.match(html, /beforeinstallprompt/);
  assert.match(html, /id="installApp"/);
  assert.match(html, /Add to Home Screen/);
  for (const file of ['index.html', 'game.js', 'service-worker.js', 'manifest.webmanifest']) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(text, /https?:\/\//i, file + ' must not contain external runtime URLs');
  }
  const game = fs.readFileSync(path.join(root, 'game.js'), 'utf8');
  assert.match(game, /updateAdaptiveQuality/);
  assert.match(game, /stopAnimationLoop/);
  console.log('Phase 7 PWA manifest, local precache, offline navigation fallback, cross-origin bypass and performance hooks: OK');
}).catch(error => { console.error(error); process.exitCode = 1; });
