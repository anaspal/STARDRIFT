/* STARDRIFT 2.0 — same-origin offline app shell. */
'use strict';

const CACHE_NAME = 'stardrift-app-shell-v7';
const APP_SHELL = [
  "./",
  "./index.html",
  "./game.js",
  "./js/core/storage.js",
  "./js/core/state-machine.js",
  "./js/core/settings.js",
  "./js/systems/combat.js",
  "./js/systems/progression.js",
  "./js/systems/worlds.js",
  "./js/systems/boss.js",
  "./js/systems/shipyard.js",
  "./vendor/three-r128/three.min.js",
  "./vendor/three-r128/shaders/CopyShader.js",
  "./vendor/three-r128/shaders/LuminosityHighPassShader.js",
  "./vendor/three-r128/postprocessing/EffectComposer.js",
  "./vendor/three-r128/postprocessing/RenderPass.js",
  "./vendor/three-r128/postprocessing/ShaderPass.js",
  "./vendor/three-r128/postprocessing/MaskPass.js",
  "./vendor/three-r128/postprocessing/UnrealBloomPass.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-180.png",
  "./icons/favicon-64.png",
  "./icons/icon.svg"
];
const APP_ENTRY = new URL('./index.html', self.registration.scope).href;
const APP_ROOT = new URL('./', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('stardrift-app-shell-') && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
        }
        return response;
      } catch (error) {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match(request)) || (await cache.match(APP_ENTRY)) || (await cache.match(APP_ROOT));
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response && response.ok && response.type === 'basic') event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
      return response;
    } catch (error) {
      return Response.error();
    }
  })());
});
