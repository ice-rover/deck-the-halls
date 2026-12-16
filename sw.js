// Service worker: precaches the whole game so it runs offline after one visit.
// VERSION and FILES are written by tools/build-sw.mjs (npm run build:sw);
// any change to a cached file changes VERSION, which makes browsers update.

// <generated>
const VERSION = 'aa132c9beb60';
const FILES = [
  "./",
  "css/style.css",
  "data/bergen/buildings.json",
  "data/bergen/terrain/13/4215/2358.png",
  "data/bergen/terrain/13/4215/2359.png",
  "data/bergen/terrain/13/4215/2360.png",
  "data/bergen/terrain/13/4215/2361.png",
  "data/bergen/terrain/13/4215/2362.png",
  "data/bergen/terrain/13/4216/2358.png",
  "data/bergen/terrain/13/4216/2359.png",
  "data/bergen/terrain/13/4216/2360.png",
  "data/bergen/terrain/13/4216/2361.png",
  "data/bergen/terrain/13/4216/2362.png",
  "data/bergen/terrain/13/4217/2358.png",
  "data/bergen/terrain/13/4217/2359.png",
  "data/bergen/terrain/13/4217/2360.png",
  "data/bergen/terrain/13/4217/2361.png",
  "data/bergen/terrain/13/4217/2362.png",
  "data/bergen/terrain/13/4218/2358.png",
  "data/bergen/terrain/13/4218/2359.png",
  "data/bergen/terrain/13/4218/2360.png",
  "data/bergen/terrain/13/4218/2361.png",
  "data/bergen/terrain/13/4218/2362.png",
  "data/bergen/terrain/13/4219/2358.png",
  "data/bergen/terrain/13/4219/2359.png",
  "data/bergen/terrain/13/4219/2360.png",
  "data/bergen/terrain/13/4219/2361.png",
  "data/bergen/terrain/13/4219/2362.png",
  "data/helsinki/buildings.json",
  "data/helsinki/terrain/13/4661/2369.png",
  "data/helsinki/terrain/13/4661/2370.png",
  "data/helsinki/terrain/13/4661/2371.png",
  "data/helsinki/terrain/13/4661/2372.png",
  "data/helsinki/terrain/13/4661/2373.png",
  "data/helsinki/terrain/13/4662/2369.png",
  "data/helsinki/terrain/13/4662/2370.png",
  "data/helsinki/terrain/13/4662/2371.png",
  "data/helsinki/terrain/13/4662/2372.png",
  "data/helsinki/terrain/13/4662/2373.png",
  "data/helsinki/terrain/13/4663/2369.png",
  "data/helsinki/terrain/13/4663/2370.png",
  "data/helsinki/terrain/13/4663/2371.png",
  "data/helsinki/terrain/13/4663/2372.png",
  "data/helsinki/terrain/13/4663/2373.png",
  "data/helsinki/terrain/13/4664/2369.png",
  "data/helsinki/terrain/13/4664/2370.png",
  "data/helsinki/terrain/13/4664/2371.png",
  "data/helsinki/terrain/13/4664/2372.png",
  "data/helsinki/terrain/13/4664/2373.png",
  "data/helsinki/terrain/13/4665/2369.png",
  "data/helsinki/terrain/13/4665/2370.png",
  "data/helsinki/terrain/13/4665/2371.png",
  "data/helsinki/terrain/13/4665/2372.png",
  "data/helsinki/terrain/13/4665/2373.png",
  "data/innsbruck/buildings.json",
  "data/innsbruck/terrain/13/4353/2870.png",
  "data/innsbruck/terrain/13/4353/2871.png",
  "data/innsbruck/terrain/13/4353/2872.png",
  "data/innsbruck/terrain/13/4353/2873.png",
  "data/innsbruck/terrain/13/4353/2874.png",
  "data/innsbruck/terrain/13/4354/2870.png",
  "data/innsbruck/terrain/13/4354/2871.png",
  "data/innsbruck/terrain/13/4354/2872.png",
  "data/innsbruck/terrain/13/4354/2873.png",
  "data/innsbruck/terrain/13/4354/2874.png",
  "data/innsbruck/terrain/13/4355/2870.png",
  "data/innsbruck/terrain/13/4355/2871.png",
  "data/innsbruck/terrain/13/4355/2872.png",
  "data/innsbruck/terrain/13/4355/2873.png",
  "data/innsbruck/terrain/13/4355/2874.png",
  "data/innsbruck/terrain/13/4356/2870.png",
  "data/innsbruck/terrain/13/4356/2871.png",
  "data/innsbruck/terrain/13/4356/2872.png",
  "data/innsbruck/terrain/13/4356/2873.png",
  "data/innsbruck/terrain/13/4356/2874.png",
  "data/innsbruck/terrain/13/4357/2870.png",
  "data/innsbruck/terrain/13/4357/2871.png",
  "data/innsbruck/terrain/13/4357/2872.png",
  "data/innsbruck/terrain/13/4357/2873.png",
  "data/innsbruck/terrain/13/4357/2874.png",
  "data/lauterbrunnen/buildings.json",
  "data/lauterbrunnen/terrain/13/4273/2893.png",
  "data/lauterbrunnen/terrain/13/4273/2894.png",
  "data/lauterbrunnen/terrain/13/4273/2895.png",
  "data/lauterbrunnen/terrain/13/4273/2896.png",
  "data/lauterbrunnen/terrain/13/4273/2897.png",
  "data/lauterbrunnen/terrain/13/4274/2893.png",
  "data/lauterbrunnen/terrain/13/4274/2894.png",
  "data/lauterbrunnen/terrain/13/4274/2895.png",
  "data/lauterbrunnen/terrain/13/4274/2896.png",
  "data/lauterbrunnen/terrain/13/4274/2897.png",
  "data/lauterbrunnen/terrain/13/4275/2893.png",
  "data/lauterbrunnen/terrain/13/4275/2894.png",
  "data/lauterbrunnen/terrain/13/4275/2895.png",
  "data/lauterbrunnen/terrain/13/4275/2896.png",
  "data/lauterbrunnen/terrain/13/4275/2897.png",
  "data/lauterbrunnen/terrain/13/4276/2893.png",
  "data/lauterbrunnen/terrain/13/4276/2894.png",
  "data/lauterbrunnen/terrain/13/4276/2895.png",
  "data/lauterbrunnen/terrain/13/4276/2896.png",
  "data/lauterbrunnen/terrain/13/4276/2897.png",
  "data/lauterbrunnen/terrain/13/4277/2893.png",
  "data/lauterbrunnen/terrain/13/4277/2894.png",
  "data/lauterbrunnen/terrain/13/4277/2895.png",
  "data/lauterbrunnen/terrain/13/4277/2896.png",
  "data/lauterbrunnen/terrain/13/4277/2897.png",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "index.html",
  "js/adventure.js",
  "js/buildings.js",
  "js/config.js",
  "js/fallback.js",
  "js/feed.js",
  "js/flight.js",
  "js/geo.js",
  "js/hud.js",
  "js/input/gamepad.js",
  "js/input/keyboard.js",
  "js/input/manager.js",
  "js/input/touch.js",
  "js/interior.js",
  "js/levels.js",
  "js/locations.js",
  "js/main.js",
  "js/osm.js",
  "js/presents.js",
  "js/sky.js",
  "js/sleigh.js",
  "js/targets.js",
  "js/terrain.js",
  "js/util.js",
  "manifest.webmanifest",
  "vendor/three/LICENSE",
  "vendor/three/three.module.js"
];
// </generated>

const PREFIX = 'deck-the-halls-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // cache: 'reload' skips the HTTP cache so a new version never stores stale files.
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  // Live Overpass / remote terrain fallbacks go straight to the network.
  if (new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)),
    ),
  );
});
