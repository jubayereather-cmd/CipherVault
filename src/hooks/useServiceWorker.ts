import { useCallback, useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import {
  applyWaitingSwUpdate,
  checkForSwUpdate,
  getSwCapabilities,
  requestNotificationPermission,
  sendTestNotification,
  type SwCapabilities,
  type SwLifecycleState,
} from '../lib/swClient';

export function useServiceWorker() {
  const [swState, setSwState] = useState<SwLifecycleState>(() =>
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? 'installing'
      : 'unsupported'
  );
  const [offlineReady, setOfflineReady] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [capabilities, setCapabilities] = useState<SwCapabilities>(() =>
    getSwCapabilities()
  );

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      setSwState('unsupported');
      return;
    }

    let cancelled = false;

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        if (cancelled) return;
        setUpdateAvailable(true);
        setSwState('update-ready');
      },
      onOfflineReady() {
        if (cancelled) return;
        setOfflineReady(true);
        setSwState('active');
      },
      onRegisteredSW(_swUrl, registration) {
        if (cancelled) return;
        if (registration?.waiting) {
          setUpdateAvailable(true);
          setSwState('update-ready');
        } else {
          setSwState('active');
        }
        setCapabilities(getSwCapabilities());
      },
      onRegisterError() {
        if (cancelled) return;
        setSwState('error');
      },
    });

    // Expose controllerchange listener for smooth update reload
    const handleControllerChange = () => {
      if (!cancelled) {
        setUpdateAvailable(false);
        setSwState('active');
      }
    };
    navigator.serviceWorker.addEventListener(
      'controllerchange',
      handleControllerChange
    );

    // Keep ref referenced cleanly so TypeScript doesn't warn on unused
    void updateSW;

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener(
        'controllerchange',
        handleControllerChange
      );
    };
  }, []);

  const checkForUpdates = useCallback(async () => {
    setCheckingUpdate(true);
    try {
      const result = await checkForSwUpdate();
      if (result === 'updated') {
        setUpdateAvailable(true);
        setSwState('update-ready');
      }
      setCapabilities(getSwCapabilities());
      return result;
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  const applyUpdate = useCallback(async () => {
    if ('serviceWorker' in navigator) {
      await new Promise<void>((resolve) => {
        const timeout = window.setTimeout(resolve, 1200);
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => {
            window.clearTimeout(timeout);
            resolve();
          },
          { once: true }
        );
        void applyWaitingSwUpdate();
      });
    }
    window.location.reload();
  }, []);

  const enableNotifications = useCallback(async () => {
    const permission = await requestNotificationPermission();
    setCapabilities(getSwCapabilities());
    return permission;
  }, []);

  const sendTestAlert = useCallback(async () => {
    const ok = await sendTestNotification();
    setCapabilities(getSwCapabilities());
    return ok;
  }, []);

  return {
    swState,
    offlineReady,
    updateAvailable,
    checkingUpdate,
    capabilities,
    checkForUpdates,
    applyUpdate,
    enableNotifications,
    sendTestAlert,
  };
}
