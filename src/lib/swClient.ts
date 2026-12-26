/**
 * Client-side Service Worker, Background Sync queue marker, and
 * Push/Local Notification helper.
 *
 * Zero-knowledge guarantee: Only a lightweight non-sensitive flag
 * (`{ queuedAt, accountCount }`) is stored in IndexedDB so offline changes
 * know to replay the already-encrypted cloud envelope when connectivity returns.
 * No passwords, TOTP secrets, recovery phrases, or auth tokens are ever stored here.
 */

export const CLOUD_SYNC_TAG = 'ciphervault-cloud-sync';

const SYNC_DB_NAME = 'ciphervault-sw-meta';
const SYNC_DB_VERSION = 1;
const SYNC_STORE = 'pending';
const SYNC_KEY = 'cloud-sync';

export interface PendingSyncRecord {
  queuedAt: number;
  accountCount: number;
}

export type SwLifecycleState =
  | 'unsupported'
  | 'installing'
  | 'active'
  | 'update-ready'
  | 'error';

export interface SwCapabilities {
  swSupported: boolean;
  backgroundSyncSupported: boolean;
  notificationsSupported: boolean;
  pushSupported: boolean;
  notificationPermission: NotificationPermission | 'unsupported';
}

interface SyncManagerLike {
  register: (tag: string) => Promise<void>;
}

interface RegistrationWithSync extends ServiceWorkerRegistration {
  sync?: SyncManagerLike;
}

function openMetaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(SYNC_DB_NAME, SYNC_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SYNC_STORE)) {
        db.createObjectStore(SYNC_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

export async function getPendingCloudSync(): Promise<PendingSyncRecord | null> {
  try {
    const db = await openMetaDb();
    return await new Promise<PendingSyncRecord | null>((resolve, reject) => {
      const tx = db.transaction(SYNC_STORE, 'readonly');
      const req = tx.objectStore(SYNC_STORE).get(SYNC_KEY);
      req.onsuccess = () => resolve((req.result as PendingSyncRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function queuePendingCloudSync(accountCount: number): Promise<void> {
  const record: PendingSyncRecord = { queuedAt: Date.now(), accountCount };
  try {
    const db = await openMetaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SYNC_STORE, 'readwrite');
      tx.objectStore(SYNC_STORE).put(record, SYNC_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Ignore storage errors; online fallback will still attempt sync
  }

  // Register Background Sync API tag when supported by the browser
  try {
    if ('serviceWorker' in navigator) {
      const reg = (await navigator.serviceWorker.ready) as RegistrationWithSync;
      await reg.sync?.register(CLOUD_SYNC_TAG);
    }
  } catch {
    // Safari / Firefox do not support SyncManager; handled by online listener
  }
}

export async function clearPendingCloudSync(): Promise<void> {
  try {
    const db = await openMetaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SYNC_STORE, 'readwrite');
      tx.objectStore(SYNC_STORE).delete(SYNC_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Non-fatal
  }
}

export function getSwCapabilities(): SwCapabilities {
  const swSupported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const notificationsSupported = typeof window !== 'undefined' && 'Notification' in window;
  const pushSupported = typeof window !== 'undefined' && 'PushManager' in window;
  const backgroundSyncSupported =
    typeof window !== 'undefined' && 'SyncManager' in window;
  return {
    swSupported,
    backgroundSyncSupported,
    notificationsSupported,
    pushSupported,
    notificationPermission: notificationsSupported ? Notification.permission : 'unsupported',
  };
}

export async function checkForSwUpdate(): Promise<'updated' | 'up-to-date' | 'unsupported'> {
  if (!('serviceWorker' in navigator)) return 'unsupported';
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return 'unsupported';
  await reg.update();
  if (reg.waiting) return 'updated';
  return 'up-to-date';
}

export async function applyWaitingSwUpdate(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration();
  if (reg?.waiting) {
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return await Notification.requestPermission();
}

export async function sendTestNotification(): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const title = 'CipherVault Alerts Active';
  const options: NotificationOptions = {
    body: 'Offline sync and security alerts are ready. Verification codes are never shown in notifications.',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: 'ciphervault-test-alert',
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(title, options);
      return true;
    }
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

export function subscribeSwMessages(handlers: {
  onBackgroundSync?: (tag: string) => void;
  onNavigate?: (url: string) => void;
}): () => void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }
  const listener = (event: MessageEvent) => {
    const data = event.data as { type?: string; tag?: string; url?: string } | undefined;
    if (!data?.type) return;
    if (data.type === 'BACKGROUND_SYNC_TRIGGER' && data.tag) {
      handlers.onBackgroundSync?.(data.tag);
    } else if (data.type === 'NOTIFICATION_NAVIGATE' && data.url) {
      handlers.onNavigate?.(data.url);
    }
  };
  navigator.serviceWorker.addEventListener('message', listener);
  return () => navigator.serviceWorker.removeEventListener('message', listener);
}
