import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
  type PrecacheEntry,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import {
  CacheFirst,
  NetworkFirst,
  NetworkOnly,
  StaleWhileRevalidate,
} from 'workbox-strategies';

/**
 * Minimal local types for ServiceWorkerGlobalScope so `tsc --noEmit`
 * stays conflict-free with DOM lib types.
 */
interface SwClientLike {
  url: string;
  focus: () => Promise<SwClientLike>;
  postMessage: (message: unknown) => void;
}

interface SwClientsLike {
  matchAll: (options?: {
    type?: 'window' | 'worker' | 'sharedworker' | 'all';
    includeUncontrolled?: boolean;
  }) => Promise<SwClientLike[]>;
  openWindow?: (url: string) => Promise<SwClientLike | null>;
}

interface SwRegistrationLike {
  showNotification: (
    title: string,
    options?: NotificationOptions
  ) => Promise<void>;
}

interface SwExtendableEvent extends Event {
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwSyncEvent extends SwExtendableEvent {
  tag: string;
}

interface SwPushEvent extends SwExtendableEvent {
  data?: {
    json: () => unknown;
    text: () => string;
  } | null;
}

interface SwNotificationEvent extends SwExtendableEvent {
  notification: Notification & { data?: { url?: string } };
  action: string;
}

interface SwMessageEvent extends SwExtendableEvent {
  data?: { type?: string };
  ports?: ReadonlyArray<MessagePort>;
}

interface SwGlobalScope {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
  location: Location;
  clients: SwClientsLike;
  registration: SwRegistrationLike;
  skipWaiting: () => Promise<void>;
  addEventListener: (type: string, listener: (event: never) => void) => void;
}

const sw = self as unknown as SwGlobalScope;

export const CLOUD_SYNC_TAG = 'ciphervault-cloud-sync';
const STATIC_CACHE = 'ciphervault-static-v1';
const NAV_CACHE = 'ciphervault-pages-v1';
const FONT_STYLES_CACHE = 'ciphervault-font-styles-v1';
const FONT_FILES_CACHE = 'ciphervault-font-files-v1';

// Take control cleanly and remove obsolete precache buckets from prior versions
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute((self as unknown as SwGlobalScope).__WB_MANIFEST);

// ---------------------------------------------------------------------------
// 1. Sensitive Auth / Cloud Vault Endpoints — ALWAYS NetworkOnly
// Never persist Firebase tokens, OAuth responses, or Firestore API payloads
// inside Service Worker Cache Storage.
// ---------------------------------------------------------------------------
const SENSITIVE_HOST_RE =
  /(^|\.)(firestore\.googleapis\.com|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firebaseinstallations\.googleapis\.com|firebase\.googleapis\.com|accounts\.google\.com|apis\.google\.com)$/i;

registerRoute(
  ({ url }) =>
    SENSITIVE_HOST_RE.test(url.hostname) || url.pathname.startsWith('/api/'),
  new NetworkOnly()
);

// ---------------------------------------------------------------------------
// 2. SPA Navigation Requests — NetworkFirst with offline shell fallback
// ---------------------------------------------------------------------------
const appShellHandler = (() => {
  try {
    return createHandlerBoundToURL('/index.html');
  } catch {
    return null;
  }
})();

const networkFirstPage = new NetworkFirst({
  cacheName: NAV_CACHE,
  networkTimeoutSeconds: 4,
  plugins: [
    new CacheableResponsePlugin({ statuses: [200] }),
    new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 7 }),
  ],
});

registerRoute(
  new NavigationRoute(
    async (options) => {
      try {
        const response = await networkFirstPage.handle(options);
        if (response) return response;
      } catch {
        // Fall through to precached shell when offline
      }
      if (appShellHandler) {
        return appShellHandler(options);
      }
      return Response.error();
    },
    {
      denylist: [/^\/api\//, /^\/__\//],
    }
  )
);

// ---------------------------------------------------------------------------
// 3. Google Fonts — CacheFirst (immutable font files & stylesheets)
// ---------------------------------------------------------------------------
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: FONT_STYLES_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: FONT_FILES_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 20,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  })
);

// ---------------------------------------------------------------------------
// 4. Same-origin Static Assets (images, icons, manifest) — StaleWhileRevalidate
// ---------------------------------------------------------------------------
registerRoute(
  ({ request, url }) =>
    url.origin === sw.location.origin &&
    (request.destination === 'image' ||
      request.destination === 'manifest' ||
      url.pathname.endsWith('.png') ||
      url.pathname.endsWith('.svg') ||
      url.pathname.endsWith('.webmanifest')),
  new StaleWhileRevalidate({
    cacheName: STATIC_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({
        maxEntries: 40,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
    ],
  })
);

// ---------------------------------------------------------------------------
// 5. Background Sync API — Notify app clients to replay encrypted cloud sync
// Zero-knowledge design: no decrypted secrets or auth tokens are stored here.
// ---------------------------------------------------------------------------
async function broadcastBackgroundSync(tag: string): Promise<void> {
  const clients = await sw.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  for (const client of clients) {
    client.postMessage({
      type: 'BACKGROUND_SYNC_TRIGGER',
      tag,
      timestamp: Date.now(),
    });
  }
}

sw.addEventListener('sync', ((event: SwSyncEvent) => {
  if (event.tag === CLOUD_SYNC_TAG) {
    event.waitUntil(broadcastBackgroundSync(event.tag));
  }
}) as (event: never) => void);

// ---------------------------------------------------------------------------
// 6. Push Notifications API — Safe generic payloads only (never expose codes)
// ---------------------------------------------------------------------------
interface PushPayload {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
}

function parsePushPayload(event: SwPushEvent): PushPayload {
  if (!event.data) {
    return {
      title: 'CipherVault',
      body: 'Open CipherVault to check your encrypted vault status.',
      url: '/',
      tag: 'ciphervault-notice',
    };
  }
  try {
    const parsed = event.data.json() as PushPayload;
    return {
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.slice(0, 80) : 'CipherVault',
      body:
        typeof parsed.body === 'string' && parsed.body.trim()
          ? parsed.body.slice(0, 200)
          : 'Security notification from CipherVault.',
      url:
        typeof parsed.url === 'string' && parsed.url.startsWith('/')
          ? parsed.url
          : '/',
      tag:
        typeof parsed.tag === 'string' && parsed.tag.trim()
          ? parsed.tag.slice(0, 48)
          : 'ciphervault-notice',
    };
  } catch {
    const text = event.data.text();
    return {
      title: 'CipherVault',
      body: text ? text.slice(0, 200) : 'Security notification from CipherVault.',
      url: '/',
      tag: 'ciphervault-notice',
    };
  }
}

sw.addEventListener('push', ((event: SwPushEvent) => {
  const payload = parsePushPayload(event);
  event.waitUntil(
    sw.registration.showNotification(payload.title ?? 'CipherVault', {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: payload.tag,
      data: { url: payload.url ?? '/' },
    })
  );
}) as (event: never) => void);

sw.addEventListener('notificationclick', ((event: SwNotificationEvent) => {
  event.notification.close();
  const targetUrl =
    typeof event.notification.data?.url === 'string' &&
    event.notification.data.url.startsWith('/')
      ? event.notification.data.url
      : '/';

  event.waitUntil(
    (async () => {
      const clients = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clients) {
        if (client.url.startsWith(sw.location.origin)) {
          await client.focus();
          client.postMessage({ type: 'NOTIFICATION_NAVIGATE', url: targetUrl });
          return;
        }
      }
      if (sw.clients.openWindow) {
        await sw.clients.openWindow(targetUrl);
      }
    })()
  );
}) as (event: never) => void);

// ---------------------------------------------------------------------------
// 7. Lifecycle & Status Messaging
// ---------------------------------------------------------------------------
sw.addEventListener('message', ((event: SwMessageEvent) => {
  const messageType = event.data?.type;
  if (messageType === 'SKIP_WAITING') {
    void sw.skipWaiting();
    return;
  }
  if (messageType === 'GET_SW_STATUS' && event.ports?.[0]) {
    event.ports[0].postMessage({
      active: true,
      caches: [STATIC_CACHE, NAV_CACHE, FONT_STYLES_CACHE, FONT_FILES_CACHE],
    });
  }
}) as (event: never) => void);
