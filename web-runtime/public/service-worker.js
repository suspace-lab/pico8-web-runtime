"use strict";

const CACHE_NAME = "pico8-web-runtime-shell-v32";
const LOCAL_ASSETS = [
  "ide.html", "ide.css", "ide.js", "resource-workspace.js", "resource-audio-preview.js", "pico-audio-engine.js", "pico-renderer.js", "pico-scene.js", "pico-renderer-browser.js", "media-lab.html", "resource-workspace-smoke.html", "project-store.js", "core/project-model.js", "core/project-templates.js", "core/resource-workspaces.js", "core/runtime-core.js", "ide-persistence-smoke.html", "p8-png.js", "cart-format.js", "cart-source.js", "pwa-manifest.json",
  "compiler.html", "compiler-smoke.html", "compiler-performance-smoke.html", "compiler-state-smoke.html", "compiler-worker.js", "compiler-client.js", "compiler/shrinko8-runtime.zip", "music-resource-smoke.html", "hot-switch-reset-smoke.html", "multicart-load-smoke.html",
  "compiler/pyodide/0.26.2/pyodide.js", "compiler/pyodide/0.26.2/pyodide.asm.js", "compiler/pyodide/0.26.2/pyodide.asm.wasm", "compiler/pyodide/0.26.2/python_stdlib.zip", "compiler/pyodide/0.26.2/pyodide-lock.json",
  "runtime/runtime.js", "runtime/empty.wasm", "bootstrap.js", "player-sdk.js", "index.html",
  "carts/a.cart", "carts/b.cart", "carts/music_resource.cart",
];

self.addEventListener("install", event => {
  const refreshedAssets = LOCAL_ASSETS.map(asset => new Request(asset, { cache: "reload" }));
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(refreshedAssets)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(caches.match(request, { ignoreSearch: true }).then(cached => cached || fetch(request).then(response => {
    const copy = response.clone();
    caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
    return response;
  }).catch(() => request.mode === "navigate" ? caches.match("ide.html") : Response.error())));
});
