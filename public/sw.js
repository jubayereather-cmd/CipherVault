/* Cipher Vault Service Worker
 * Provides offline shell caching, safe request interception, Background Sync
 * triggers, and Push Notification handling while never caching sensitive auth
 * or Firestore cloud traffic.
 */

const CACHE_VERSION = 'ciphervault-v1';
const APP_SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const CLOUD_SYNC_TAG = 'ciphervault-cloud-sync';

const CORE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
];

const SENSITIVE_HOST_RE =
  /(^|\.)(firestore\.googleapis\.com|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firebaseinstallations\.googleapis\.com|firebase\.googleapis\.com|accounts\.google\.com|apis\.google\.com)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_SHELL_CACHE)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== APP_SHELL_CACHE && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Only handle http(s) requests
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Never cache Firebase Auth, Firestore API calls, or backend /api/ routes
  if (SENSITIVE_HOST_RE.test(url.hostname) || url.pathname.startsWith('/api/')) {
    return;
  }

  // Navigation requests: NetworkFirst with cached app-shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            const cache = await caches.open(APP_SHELL_CACHE);
            cache.put('/index.html', networkResponse.clone());
          }
          return networkResponse;
        } catch {
          const cached =
            (await caches.match('/index.html')) || (await caches.match('/'));
          return cached || Response.error();
        }
      })()
    );
    return;
  }

  // Same-origin assets and Google Fonts: StaleWhileRevalidate
  const isSameOrigin = url.origin === self.location.origin;
  const isGoogleFonts =
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com';

  if (isSameOrigin || isGoogleFonts) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(RUNTIME_CACHE);
        const cached = await cache.match(request);

        const fetchPromise = fetch(request)
          .then((response) => {
            if (response && (response.status === 200 || response.type === 'opaque')) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => undefined);

        if (cached) {
          event.waitUntil(fetchPromise);
          return cached;
        }

        const networkResponse = await fetchPromise;
        if (networkResponse) return networkResponse;
        const shellFallback = await caches.match(request);
        return shellFallback || Response.error();
      })()
    );
  }
});

// Background Sync API: wake open clients to replay encrypted cloud sync
self.addEventListener('sync', (event) => {
  if (event.tag !== CLOUD_SYNC_TAG) return;
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clients) {
        client.postMessage({
          type: 'BACKGROUND_SYNC_TRIGGER',
          tag: event.tag,
          timestamp: Date.now(),
        });
      }
    })()
  );
});

// Push Notifications API: safe generic payloads only (never expose codes)
self.addEventListener('push', (event) => {
  let title = 'Cipher Vault';
  let body = 'Open Cipher Vault to check your encrypted vault status.';
  let url = '/';
  let tag = 'ciphervault-notice';

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (typeof parsed.title === 'string' && parsed.title.trim()) {
        title = parsed.title.slice(0, 80);
      }
      if (typeof parsed.body === 'string' && parsed.body.trim()) {
        body = parsed.body.slice(0, 200);
      }
      if (typeof parsed.url === 'string' && parsed.url.startsWith('/')) {
        url = parsed.url;
      }
      if (typeof parsed.tag === 'string' && parsed.tag.trim()) {
        tag = parsed.tag.slice(0, 48);
      }
    } catch {
      const text = event.data.text();
      if (text) body = text.slice(0, 200);
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag,
      data: { url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    event.notification.data &&
    typeof event.notification.data.url === 'string' &&
    event.notification.data.url.startsWith('/')
      ? event.notification.data.url
      : '/';

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clients) {
        if (client.url.startsWith(self.location.origin)) {
          await client.focus();
          client.postMessage({ type: 'NOTIFICATION_NAVIGATE', url: targetUrl });
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});

self.addEventListener('message', (event) => {
  if (!event.data || typeof event.data.type !== 'string') return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data.type === 'GET_SW_STATUS' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({
      active: true,
      caches: [APP_SHELL_CACHE, RUNTIME_CACHE],
    });
  }
});
