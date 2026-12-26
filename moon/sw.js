/**
 * uniiqcode.com/moon/ - The Moon 用 Service Worker（範囲は moon/ のみ）
 * 画面のファイルは「保存した物をすぐ出し、裏で新しくする」。月面の地図は大きいので、一度保存したら取り直さない。
 * GitHub Pages のファイルはブラウザに10分残るので、取り直す時は必ずサーバーに確かめる（no-cache）。
 *   そうしないと、更新の直後に古いファイルが新しい CACHE_NAME の中に保存され、新旧が混ざる。
 * ファイルを変えたら CACHE_NAME の番号を上げる（地図を作り直した時も）。
 */
const CACHE_PREFIX = 'uniiqcode-moon-';
const CACHE_NAME = CACHE_PREFIX + 'v6';

const APP_SHELL = [
  './', 'index.html', 'app.js', 'sky.js', 'render.js', 'lib/astronomy.browser.min.js', 'manifest.json',
  'icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
  'maps/albedo-2048.jpg', 'maps/slope-x-2048.jpg', 'maps/slope-y-2048.jpg', 'maps/relief-2048.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(APP_SHELL.map((u) => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(caches.open(CACHE_NAME).then(async (cache) => {
    const cached = await cache.match(event.request, { ignoreSearch: true });
    if (cached && url.pathname.includes('/maps/')) return cached;
    const network = fetch(event.request, { cache: 'no-cache' }).then((response) => {
      if (response.status === 200) cache.put(event.request, response.clone());
      return response;
    });
    if (!cached) return network;
    event.waitUntil(network.catch(() => {}));
    return cached;
  }));
});
