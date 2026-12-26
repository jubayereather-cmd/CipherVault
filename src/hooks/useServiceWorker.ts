import { useCallback, useEffect, useState } from 'react';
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
    let trackedRegistration: ServiceWorkerRegistration | null = null;
    let trackedInstalling: ServiceWorker | null = null;

    const handleInstallingState = () => {
      if (cancelled || !trackedInstalling) return;
      if (trackedInstalling.state === 'installed') {
        if (navigator.serviceWorker.controller) {
          setUpdateAvailable(true);
          setSwState('update-ready');
        } else {
          setOfflineReady(true);
          setSwState('active');
        }
      }
    };

    const handleUpdateFound = () => {
      if (!trackedRegistration || cancelled) return;
      const nextWorker = trackedRegistration.installing;
      if (!nextWorker) return;
      if (trackedInstalling) {
        trackedInstalling.removeEventListener('statechange', handleInstallingState);
      }
      trackedInstalling = nextWorker;
      nextWorker.addEventListener('statechange', handleInstallingState);
    };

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

    const monitorRegistration = (registration: ServiceWorkerRegistration) => {
      if (cancelled) return;
      trackedRegistration = registration;
      if (registration.waiting) {
        setUpdateAvailable(true);
        setSwState('update-ready');
      } else if (registration.active) {
        setOfflineReady(true);
        setSwState('active');
      } else {
        setSwState('installing');
      }
      registration.addEventListener('updatefound', handleUpdateFound);
      setCapabilities(getSwCapabilities());
    };

    navigator.serviceWorker
      .getRegistration('/')
      .then((existing) => {
        if (cancelled) return;
        if (existing) {
          monitorRegistration(existing);
          return;
        }
        return navigator.serviceWorker
          .register('/sw.js', { scope: '/' })
          .then(monitorRegistration);
      })
      .catch(() => {
        if (!cancelled) setSwState('error');
      });

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener(
        'controllerchange',
        handleControllerChange
      );
      if (trackedRegistration) {
        trackedRegistration.removeEventListener('updatefound', handleUpdateFound);
      }
      if (trackedInstalling) {
        trackedInstalling.removeEventListener('statechange', handleInstallingState);
      }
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
