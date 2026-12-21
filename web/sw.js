const SHELL_CACHE = 'instantdict-shell-v17';
const DATA_CACHE = 'instantdict-data-v2';
const MT_CACHE = 'instantdict-mt-v1';

const SHELL_ASSETS = [
    './',
    './index.html',
    './styles.css',
    './app.js',
    './translate-worker.js',
    './manifest.json',
    './icon.svg',
];

function fetchWithTimeout(request, timeoutMs = 3000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function precacheCoreDictionary(dataCache) {
    try {
        const res = await fetchWithTimeout('./data/manifest.json', 5000);
        if (!res.ok) return;
        await dataCache.put('./data/manifest.json', res.clone());
        const manifest = await res.json();
        const defaultFiles = manifest?.es?.files || manifest?.languages?.es?.files || manifest?.fr?.files || manifest?.languages?.fr?.files;
        if (!defaultFiles) return;
        const stage1Keys = ['dict10k', 'forms10k', 'reverse'];
        const urls = stage1Keys
            .map((k) => defaultFiles[k])
            .filter(Boolean)
            .map((f) => `./${f.path}?v=${f.hash}`);
        await Promise.all(
            urls.map(async (u) => {
                const existing = await dataCache.match(u);
                if (existing) return;
                const r = await fetch(u);
                if (r.ok) await dataCache.put(u, r);
            })
        );
    } catch (_) {
        // Offline install or slow network; app still loads shell and retries lazily.
    }
}

async function pruneOldDataVersions(dataCache, pathname, keepUrl) {
    const keys = await dataCache.keys();
    await Promise.all(
        keys
            .filter((req) => {
                const u = new URL(req.url);
                return u.pathname === pathname && req.url !== keepUrl;
            })
            .map((req) => dataCache.delete(req))
    );
}

self.addEventListener('install', (event) => {
    event.waitUntil(
        Promise.all([
            caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)),
            caches.open(DATA_CACHE).then((cache) => precacheCoreDictionary(cache)),
        ]).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) =>
                Promise.all(
                    keys
                        .filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE && k !== MT_CACHE)
                        .map((k) => caches.delete(k))
                )
            )
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin) return;

    // Data manifest: network-first with 2.5s timeout so version updates land promptly without stalling offline
    if (url.pathname.endsWith('/data/manifest.json')) {
        event.respondWith(
            caches.open(DATA_CACHE).then(async (cache) => {
                try {
                    const res = await fetchWithTimeout(event.request, 2500);
                    if (res.ok) cache.put('./data/manifest.json', res.clone());
                    return res;
                } catch (_) {
                    const cached = await cache.match('./data/manifest.json');
                    if (cached) return cached;
                    return new Response('Offline', { status: 503 });
                }
            })
        );
        return;
    }

    // Versioned dictionary .json.gz assets: cache-first in dedicated DATA_CACHE (survives shell updates)
    if (url.pathname.endsWith('.json.gz')) {
        event.respondWith(
            caches.open(DATA_CACHE).then(async (cache) => {
                const cached = await cache.match(event.request);
                if (cached) return cached;
                try {
                    const res = await fetch(event.request);
                    if (res.ok) {
                        const copy = res.clone();
                        // Never block or fail a live dictionary download on Cache Storage write/quota errors.
                        event.waitUntil(
                            cache.put(event.request, copy)
                                .then(() => pruneOldDataVersions(cache, url.pathname, event.request.url))
                                .catch(() => {})
                        );
                    }
                    return res;
                } catch (_) {
                    // Fallback: match same pathname with any previous cached hash when offline
                    const fallback = await cache.match(event.request, { ignoreSearch: true });
                    if (fallback) return fallback;
                    return new Response('Offline', { status: 503 });
                }
            })
        );
        return;
    }

    // Navigation requests (?l=es&q=...): map cleanly to ./index.html (no per-query cache pollution)
    if (event.request.mode === 'navigate') {
        event.respondWith(
            caches.open(SHELL_CACHE).then(async (cache) => {
                const cached = await cache.match('./index.html');
                const networkUpdate = fetchWithTimeout('./index.html', 2500)
                    .then((res) => {
                        if (res.ok) cache.put('./index.html', res.clone());
                        return res;
                    })
                    .catch(() => null);
                if (cached) {
                    event.waitUntil(networkUpdate);
                    return cached;
                }
                return (await networkUpdate) || new Response('Offline', { status: 503 });
            })
        );
        return;
    }

    // Static app shell assets (CSS, JS, manifest, icon): stale-while-revalidate for instant startup
    event.respondWith(
        caches.open(SHELL_CACHE).then(async (cache) => {
            const cacheKey = new URL(url.pathname, self.location.origin).toString();
            const cached = await cache.match(cacheKey);
            const networkUpdate = fetchWithTimeout(event.request, 3000)
                .then((res) => {
                    if (res.ok) cache.put(cacheKey, res.clone());
                    return res;
                })
                .catch(() => null);
            if (cached) {
                event.waitUntil(networkUpdate);
                return cached;
            }
            return (await networkUpdate) || new Response('Offline', { status: 503 });
        })
    );
});
