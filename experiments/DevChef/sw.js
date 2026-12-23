/**
 * DevChef - Service Worker
 * Offline PWA support: precached app shell, stale-while-revalidate for assets,
 * network-first for everything else.
 *
 * All URLs are resolved against the service worker's own location so the app
 * works from the site root as well as from a sub-path.
 */

const CACHE_VERSION = 'devchef-v12.0.0';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const DYNAMIC_CACHE = `${CACHE_VERSION}-dynamic`;
const TOOLS_CACHE = `${CACHE_VERSION}-tools`;

// App shell: every file here MUST exist. If one is missing the install fails
// loudly (and the previous worker stays active) instead of shipping a broken
// offline cache. tests/unit/service-worker.test.js keeps this list honest.
const STATIC_FILES = [
  './',
  'index.html',
  'app.js',
  'app.css',
  'manifest.json',
  'favicon.ico',
  'icon-144.png',
  'icon-192.png',
  'icon-512.png',
  'core/deepsearch.css',
  'tools/shared-styles.css',
  'tools/index.json',
  'core/aiassistant.js',
  'core/analytics.js',
  'core/automation.js',
  'core/clipboard.js',
  'core/collaboration.js',
  'core/components.js',
  'core/console.js',
  'core/contextengine.js',
  'core/databridge.js',
  'core/deepsearch-ui.js',
  'core/devtools.js',
  'core/errorboundary.js',
  'core/flowcanvas.js',
  'core/loader.js',
  'core/multiplier.js',
  'core/notifications.js',
  'core/onboarding.js',
  'core/perfmonitor.js',
  'core/pipeline.js',
  'core/productivityengine.js',
  'core/prompt-slots.js',
  'core/quickactions.js',
  'core/quickinput.js',
  'core/quickpanel.js',
  'core/registry.js',
  'core/search-unified.js',
  'core/shortcuts.js',
  'core/snippets.js',
  'core/snippetsplus.js',
  'core/state.js',
  'core/statemanager.js',
  'core/storage.js',
  'core/tool-health.js',
  'core/tool-metadata.js',
  'core/tool-presets.js',
  'core/tool-shell.js',
  'core/tool-ux.js',
  'core/sidebar-ux.js',
  'core/icons.js',
  'core/v12.css',
  'core/formats.js',
  'core/table-parse.js',
  'core/tool-utils.js',
  'core/toolbuilder.js',
  'core/toolorchestrator.js',
  'core/ui.js',
  'core/uiengine.js',
  'core/universalfavorites.js',
  'core/v7-ux.js',
  'core/workflowsnapshots.js',
  'core/workspace.js'
];

// Maximum cache sizes
const MAX_DYNAMIC_CACHE_SIZE = 50;
const MAX_TOOLS_CACHE_SIZE = 100;

const scopeUrl = (path) => new URL(path, self.registration.scope);
const scopePath = () => new URL(self.registration.scope).pathname;

/**
 * Install - precache the app shell. Tools are precached best-effort so a
 * single bad tool never blocks the install.
 */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const staticCache = await caches.open(STATIC_CACHE);
    await staticCache.addAll(STATIC_FILES.map((path) => scopeUrl(path).href));

    try {
      const response = await fetch(scopeUrl('tools/index.json').href);
      const entries = response.ok ? await response.json() : [];
      const files = (Array.isArray(entries) ? entries : [])
        .map((entry) => (typeof entry === 'string' ? entry : entry && entry.file))
        .filter((file) => typeof file === 'string' && file.endsWith('.html'));
      const toolsCache = await caches.open(TOOLS_CACHE);
      await Promise.allSettled(
        files.map((file) => toolsCache.add(scopeUrl(`tools/${file}`).href))
      );
    } catch (error) {
      console.warn('Service Worker: tool precache skipped', error);
    }
    // No skipWaiting() here: the page asks for it (SKIP_WAITING message) so an
    // update never reloads the app underneath the user.
  })());
});

/**
 * Activate - drop caches from older versions and take control.
 */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((name) => name.startsWith('devchef-') && !name.startsWith(`${CACHE_VERSION}-`))
        .map((name) => caches.delete(name))
    );
    await self.clients.claim();
  })());
});

/**
 * Fetch routing
 */
self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (!url.protocol.startsWith('http') || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(navigationStrategy(request));
  } else if (isToolFile(url)) {
    event.respondWith(staleWhileRevalidate(event, TOOLS_CACHE, MAX_TOOLS_CACHE_SIZE));
  } else if (isStaticFile(url)) {
    event.respondWith(staleWhileRevalidate(event, STATIC_CACHE, Infinity));
  } else {
    event.respondWith(networkFirstStrategy(request, DYNAMIC_CACHE));
  }
});

const offlineResponse = () =>
  new Response('Offline - resource not available', {
    status: 503,
    statusText: 'Service Unavailable',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });

/**
 * Navigations: network first, fall back to the cached shell. Query strings
 * (?tool=..., ?action=...) are ignored for the fallback so deep links open
 * offline too.
 */
async function navigationStrategy(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(STATIC_CACHE);
      cache.put(scopeUrl('index.html'), response.clone()).catch(() => {});
    }
    return response;
  } catch (error) {
    const cached =
      (await caches.match(request, { ignoreSearch: true })) ||
      (await caches.match(scopeUrl('index.html').href)) ||
      (await caches.match(scopeUrl('./').href));
    return cached || offlineResponse();
  }
}

/**
 * Stale-while-revalidate: serve the cached copy immediately and refresh it in
 * the background, so deployed fixes reach users on their next load without a
 * manual cache-version bump.
 */
async function staleWhileRevalidate(event, cacheName, maxSize) {
  const { request } = event;
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const refresh = fetch(request)
    .then((response) => {
      if (response && response.ok) {
        cache.put(request, response.clone()).catch(() => {});
        if (Number.isFinite(maxSize)) limitCacheSize(cacheName, maxSize);
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    // Keep the worker alive until the background refresh settles.
    event.waitUntil(refresh);
    return cached;
  }

  const response = await refresh;
  return response || offlineResponse();
}

/**
 * Network-first strategy (dynamic content)
 */
async function networkFirstStrategy(request, cacheName) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(cacheName);
      cache.put(request, response.clone()).catch(() => {});
      limitCacheSize(cacheName, MAX_DYNAMIC_CACHE_SIZE);
    }
    return response;
  } catch (error) {
    const cached = await caches.match(request);
    return cached || offlineResponse();
  }
}

function isToolFile(url) {
  return url.pathname.startsWith(`${scopePath()}tools/`) && url.pathname.endsWith('.html');
}

function isStaticFile(url) {
  const path = url.pathname;
  return path.startsWith(`${scopePath()}core/`) ||
         path.startsWith(`${scopePath()}tools/`) ||
         path.endsWith('.js') ||
         path.endsWith('.css') ||
         path.endsWith('.json') ||
         path.endsWith('.png') ||
         path.endsWith('.ico');
}

/**
 * Limit cache size by removing oldest entries (FIFO)
 */
async function limitCacheSize(cacheName, maxSize) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    for (let i = 0; i < keys.length - maxSize; i++) {
      await cache.delete(keys[i]);
    }
  } catch (error) {
    // Cache trimming is best-effort.
  }
}

/**
 * Message handler for communication with the main app
 */
self.addEventListener('message', (event) => {
  const { type, data } = event.data || {};
  const reply = (payload) => {
    if (event.ports && event.ports[0]) event.ports[0].postMessage(payload);
  };

  switch (type) {
    case 'SKIP_WAITING':
      self.skipWaiting();
      break;

    case 'CLEAR_CACHE':
      event.waitUntil(clearAllCaches().then(() => reply({ success: true })));
      break;

    case 'GET_CACHE_SIZE':
      event.waitUntil(getCacheSize().then((size) => reply({ size })));
      break;

    case 'PREFETCH_TOOLS':
      event.waitUntil(
        prefetchTools(Array.isArray(data && data.tools) ? data.tools : [])
          .then(() => reply({ success: true }))
      );
      break;

    default:
      console.warn('Unknown message type:', type);
  }
});

async function clearAllCaches() {
  const cacheNames = await caches.keys();
  await Promise.all(cacheNames.map((cacheName) => caches.delete(cacheName)));
}

async function getCacheSize() {
  if (self.navigator && self.navigator.storage && 'estimate' in self.navigator.storage) {
    const estimate = await self.navigator.storage.estimate();
    return {
      usage: estimate.usage,
      quota: estimate.quota,
      percentage: estimate.quota ? (estimate.usage / estimate.quota) * 100 : 0
    };
  }
  return null;
}

async function prefetchTools(tools) {
  const cache = await caches.open(TOOLS_CACHE);
  await Promise.all(
    tools
      .filter((tool) => typeof tool === 'string' && !tool.includes('..') && !tool.startsWith('/'))
      .map(async (tool) => {
        const url = scopeUrl(`tools/${tool}`).href;
        try {
          const response = await fetch(url);
          if (response.ok) await cache.put(url, response);
        } catch (error) {
          console.warn(`Failed to prefetch ${url}:`, error);
        }
      })
  );
}

/**
 * Push notification handler
 */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (error) {
    data = { body: event.data ? event.data.text() : '' };
  }

  event.waitUntil(
    self.registration.showNotification(data.title || 'DevChef', {
      body: data.body || 'DevChef notification',
      icon: scopeUrl('icon-192.png').href,
      data
    })
  );
});

/**
 * Notification click handler - focus an open window or open the app.
 */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(
    (event.notification.data && event.notification.data.url) || './',
    self.registration.scope
  );
  // Only ever navigate within this app's origin.
  const href = target.origin === self.location.origin ? target.href : self.registration.scope;

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) return client.focus();
    }
    return self.clients.openWindow(href);
  })());
});
