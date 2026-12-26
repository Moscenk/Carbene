/**
 * Carbene PWA Service Worker
 *
 * 策略：
 *  - 应用外壳（HTML/JS/CSS/图标）：stale-while-revalidate，离线可用
 *  - 大体积静态资源（wasm / 模型 / ocl_resources）：cache-first，只存一次
 *  - 网络请求（PubChem / LLM API）：不缓存，直接放行
 */

const VERSION = 'carbene-v1.0.2';
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;

/** 安装时预缓存最小外壳 */
const PRECACHE = ['./', './index.html', './manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

/** 需要 cache-first 的大文件类型（不含 /data/kb/*.json，词库走 stale-while-revalidate 保证更新即时生效） */
function isHeavyAsset(url) {
  if (url.pathname.includes('/data/kb/')) return false;
  return /\.(wasm|onnx|woff2?)$/i.test(url.pathname) ||
    url.pathname.includes('/assets/ocl') ||
    url.pathname.includes('/assets/resources');
}

/** 不应缓存的第三方请求 */
function isPassthrough(url) {
  return (
    url.hostname !== self.location.hostname &&
    !url.pathname.startsWith('/assets/')
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  if (isPassthrough(url)) return;

  if (isHeavyAsset(url)) {
    event.respondWith(
      caches.open(ASSET_CACHE).then((cache) =>
        cache.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((resp) => {
              if (resp.ok) cache.put(req, resp.clone());
              return resp;
            })
        )
      )
    );
    return;
  }

  event.respondWith(
    caches.open(SHELL_CACHE).then((cache) =>
      cache.match(req).then((hit) => {
        const network = fetch(req)
          .then((resp) => {
            if (resp.ok) cache.put(req, resp.clone());
            return resp;
          })
          .catch(() => hit);
        return hit || network;
      })
    )
  );
});
