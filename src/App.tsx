import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchiveRestore,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import { AccountCard } from './components/AccountCard';
import { AccountListRow } from './components/AccountListRow';
import { AccountModal } from './components/AccountModal';
import { BackupsPanel, type CloudSyncState } from './components/BackupsPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RecoveryKitModal } from './components/RecoveryKitModal';
import { SecurityPanel } from './components/SecurityPanel';
import { VaultAuthScreen } from './components/VaultAuthScreen';
import { useAuth } from './contexts/AuthContext';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useServiceWorker } from './hooks/useServiceWorker';
import {
  clearPendingCloudSync,
  getPendingCloudSync,
  queuePendingCloudSync,
  subscribeSwMessages,
} from './lib/swClient';
import {
  fetchCloudVault,
  pushCloudVault,
  type CloudVaultRecord,
} from './lib/cloudVault';
import {
  calculateLockoutDurationMs,
  changeVaultMasterPassword,
  createDualWrappedVault,
  getEnvelopeIterations,
  KDF_ITERATIONS,
  reEncryptExistingEnvelope,
  recoverVaultWithRecoveryKey,
  regenerateRecoveryKey,
  unlockEncryptedEnvelope,
  type RecoveryFormat,
} from './lib/crypto';
import {
  clearVaultStorage,
  loadLockoutState,
  loadStoredEnvelope,
  loadThemePreference,
  loadWipeThreshold,
  resetLockoutState,
  saveLockoutState,
  saveStoredEnvelope,
  saveThemePreference,
  saveWipeThreshold,
} from './lib/storage';
import { generateLiveTotp, type LiveTotpPair } from './lib/totp';
import {
  ACCOUNT_CATEGORIES,
  CATEGORY_LABELS_BN,
  DEFAULT_SECURITY_SETTINGS,
  type AccountCategory,
  type ActiveView,
  type EncryptedVaultEnvelope,
  type LockoutState,
  type SecuritySettings,
  type SortOrder,
  type TotpAccount,
  type VaultPayload,
} from './types/vault';

type CategoryFilter = 'All' | 'Pinned' | AccountCategory;

interface NoticeToast {
  message: string;
  clearAt?: number;
}

interface RecoveryKitState {
  key: string;
  createdAt: string;
  reason: 'created' | 'upgraded' | 'regenerated';
}

export default function App() {
  const {
    user,
    authReady,
    signingIn,
    authError,
    signInWithGoogle,
    signOutUser,
  } = useAuth();
  const isOnline = useOnlineStatus();
  const {
    swState,
    updateAvailable,
    checkingUpdate,
    capabilities: swCapabilities,
    checkForUpdates: handleCheckSwUpdates,
    applyUpdate: handleApplySwUpdate,
    enableNotifications: handleEnableNotifications,
    sendTestAlert: handleSendTestNotification,
  } = useServiceWorker();
  const [theme, setTheme] = useState<'dark' | 'light'>(() => loadThemePreference());
  const [envelope, setEnvelope] = useState<EncryptedVaultEnvelope | null>(() => loadStoredEnvelope());
  const [lockout, setLockout] = useState<LockoutState>(() => loadLockoutState());
  const [wipeThreshold, setWipeThreshold] = useState<number>(() => loadWipeThreshold());

  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>('idle');
  const [cloudRecord, setCloudRecord] = useState<CloudVaultRecord | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState<number | null>(null);
  const [privacyShielded, setPrivacyShielded] = useState(false);

  const [payload, setPayload] = useState<VaultPayload | null>(null);
  const cryptoKeyRef = useRef<CryptoKey | null>(null);
  const envelopeRef = useRef<EncryptedVaultEnvelope | null>(envelope);
  envelopeRef.current = envelope;

  const [activeView, setActiveView] = useState<ActiveView>('accounts');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('pinned');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>(() => {
    try {
      return localStorage.getItem('ciphervault_view_v1') === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const [sessionMaskOverride, setSessionMaskOverride] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('ciphervault_view_v1', viewMode);
    } catch {
      // Ignore storage quota errors
    }
  }, [viewMode]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<TotpAccount | null>(null);
  const [recoveryKit, setRecoveryKit] = useState<RecoveryKitState | null>(null);

  const [totpMap, setTotpMap] = useState<Record<string, LiveTotpPair>>({});
  const [copiedAccountId, setCopiedAccountId] = useState<string | null>(null);
  const [toast, setToast] = useState<NoticeToast | null>(null);
  const [toastTick, setToastTick] = useState(() => Date.now());

  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const clipboardTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const copiedCodeRef = useRef<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0a0d0c' : '#f5f4f0');
    }
    saveThemePreference(theme);
  }, [theme]);

  const showToast = useCallback((message: string, durationMs = 3500, clearAt?: number) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ message, clearAt });
    setToastTick(Date.now());
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, durationMs);
  }, []);

  const syncEnvelopeToCloud = useCallback(
    async (env: EncryptedVaultEnvelope, accountCount: number): Promise<boolean> => {
      if (!user || env.version !== 2) return false;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queuePendingCloudSync(accountCount);
        setPendingSyncCount(accountCount);
        setCloudSyncState('idle');
        setCloudError('Offline — encrypted change queued for Background Sync.');
        return false;
      }
      setCloudSyncState('syncing');
      setCloudError(null);
      try {
        const syncedAt = await pushCloudVault(user, env, accountCount);
        await clearPendingCloudSync();
        setPendingSyncCount(null);
        setCloudRecord({
          envelope: env,
          accountCount,
          clientUpdatedAt: syncedAt,
        });
        setCloudSyncState('synced');
        return true;
      } catch (err) {
        await queuePendingCloudSync(accountCount);
        setPendingSyncCount(accountCount);
        setCloudSyncState('error');
        setCloudError(
          err instanceof Error && !err.message.startsWith('{')
            ? err.message
            : 'Cloud sync queued. Changes remain safely saved on this device.'
        );
        return false;
      }
    },
    [user]
  );

  const flushPendingCloudSync = useCallback(async () => {
    if (!user || !envelopeRef.current || envelopeRef.current.version !== 2) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const pending = await getPendingCloudSync();
    if (!pending) {
      setPendingSyncCount(null);
      return;
    }
    const ok = await syncEnvelopeToCloud(envelopeRef.current, pending.accountCount);
    if (ok) {
      showToast('Queued offline changes synced to your encrypted cloud vault.');
    }
  }, [syncEnvelopeToCloud, user, showToast]);

  // Load any pending offline sync marker on mount
  useEffect(() => {
    let active = true;
    void getPendingCloudSync().then((record) => {
      if (active) setPendingSyncCount(record ? record.accountCount : null);
    });
    return () => {
      active = false;
    };
  }, []);

  // Replay queued encrypted cloud sync when Background Sync or online event fires
  useEffect(() => {
    if (isOnline && pendingSyncCount !== null && user) {
      void flushPendingCloudSync();
    }
  }, [isOnline, pendingSyncCount, user, flushPendingCloudSync]);

  // Listen to Service Worker messages (Background Sync triggers & notification navigation)
  useEffect(() => {
    const applyRouteUrl = (rawUrl: string) => {
      try {
        const parsed = new URL(rawUrl, window.location.origin);
        const tab = parsed.searchParams.get('tab');
        if (tab === 'backups' || tab === 'security' || tab === 'accounts') {
          setActiveView(tab);
        }
        if (parsed.searchParams.get('action') === 'add' && payload) {
          setEditingAccount(null);
          setModalOpen(true);
        }
      } catch {
        // Ignore invalid message URLs
      }
    };

    return subscribeSwMessages({
      onBackgroundSync: () => {
        void flushPendingCloudSync();
      },
      onNavigate: (url) => {
        applyRouteUrl(url);
      },
    });
  }, [flushPendingCloudSync, payload]);

  // Honor Web App Manifest shortcuts when launching with ?tab= or ?action=add
  const shortcutHandledRef = useRef(false);
  useEffect(() => {
    if (!payload || shortcutHandledRef.current) return;
    shortcutHandledRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    const action = params.get('action');
    if (tab === 'backups' || tab === 'security' || tab === 'accounts') {
      setActiveView(tab);
    }
    if (action === 'add') {
      setActiveView('accounts');
      setEditingAccount(null);
      setModalOpen(true);
    }
    if (tab || action) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [payload]);

  // One-time cloud check whenever the signed-in Google user changes
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setCloudRecord(null);
      setCloudSyncState('idle');
      setCloudError(null);
      return;
    }

    let cancelled = false;
    setCloudSyncState('checking');
    setCloudError(null);

    void fetchCloudVault(user.uid)
      .then((record) => {
        if (cancelled) return;
        setCloudRecord(record);
        if (record && !envelopeRef.current) {
          // New device with no local vault: automatically load the encrypted cloud vault
          saveStoredEnvelope(record.envelope);
          setEnvelope(record.envelope);
          setCloudSyncState('synced');
          showToast('Encrypted cloud vault loaded. Enter your master password to unlock.');
        } else {
          setCloudSyncState(record ? 'synced' : 'idle');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCloudSyncState('error');
          setCloudError('Could not check cloud vault right now.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user, showToast]);

  const clearClipboardNow = useCallback(async () => {
    if (clipboardTimerRef.current) {
      window.clearTimeout(clipboardTimerRef.current);
      clipboardTimerRef.current = null;
    }
    const lastCopied = copiedCodeRef.current;
    copiedCodeRef.current = null;
    if (lastCopied && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText('');
      } catch {
        // Ignore clipboard errors when unfocused
      }
    }
  }, []);

  const lockVault = useCallback(
    (reason?: string) => {
      cryptoKeyRef.current = null;
      setPrivacyShielded(false);
      setPayload(null);
      setTotpMap({});
      setModalOpen(false);
      setEditingAccount(null);
      setRecoveryKit(null);
      setSearchQuery('');
      setSessionMaskOverride(null);
      setCopiedAccountId(null);
      setActiveView('accounts');
      void clearClipboardNow();
      if (reason) showToast(reason, 3200);
    },
    [clearClipboardNow, showToast]
  );

  useEffect(() => {
    return () => {
      if (clipboardTimerRef.current) window.clearTimeout(clipboardTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!toast?.clearAt) return;
    const id = window.setInterval(() => setToastTick(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [toast?.clearAt]);

  useEffect(() => {
    if (!payload) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        lockVault('Vault locked.');
        return;
      }
      if (
        e.key === '/' &&
        activeView === 'accounts' &&
        !modalOpen &&
        !recoveryKit &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [payload, activeView, modalOpen, recoveryKit, lockVault]);

  useEffect(() => {
    if (!payload || recoveryKit) return;
    const settings = payload.settings;
    lastActivityRef.current = Date.now();

    const bumpActivity = () => {
      lastActivityRef.current = Date.now();
    };
    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    activityEvents.forEach((ev) => window.addEventListener(ev, bumpActivity, { passive: true }));

    const checkInterval = window.setInterval(() => {
      if (settings.autoLockMinutes > 0) {
        const idleMs = Date.now() - lastActivityRef.current;
        if (idleMs >= settings.autoLockMinutes * 60_000) {
          lockVault('Vault locked after inactivity.');
        }
      }
    }, 5_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (settings.lockOnTabHide) {
          lockVault();
        } else {
          setPrivacyShielded(true);
        }
      } else {
        setPrivacyShielded(false);
      }
    };
    const handleBlur = () => {
      if (!signingIn) setPrivacyShielded(true);
    };
    const handleFocus = () => setPrivacyShielded(false);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);

    return () => {
      activityEvents.forEach((ev) => window.removeEventListener(ev, bumpActivity));
      window.clearInterval(checkInterval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
    };
  }, [payload, recoveryKit, lockVault, signingIn]);

  useEffect(() => {
    if (!payload || payload.accounts.length === 0) {
      setTotpMap({});
      return;
    }
    let cancelled = false;
    const accountsSnapshot = payload.accounts;

    const tick = async () => {
      const now = Date.now();
      const entries = await Promise.all(
        accountsSnapshot.map(async (acc) => {
          try {
            const pair = await generateLiveTotp(acc, now);
            return [acc.id, pair] as const;
          } catch {
            return null;
          }
        })
      );
      if (cancelled) return;
      const nextMap: Record<string, LiveTotpPair> = {};
      for (const entry of entries) {
        if (entry) nextMap[entry[0]] = entry[1];
      }
      setTotpMap(nextMap);
    };

    void tick();
    const interval = window.setInterval(() => void tick(), 500);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [payload]);

  const persistPayload = useCallback(
    async (nextPayload: VaultPayload) => {
      const key = cryptoKeyRef.current;
      const currentEnv = envelope;
      if (!key || !currentEnv) {
        throw new Error('Vault is locked. Unlock to save changes.');
      }
      const nextEnvelope = await reEncryptExistingEnvelope(currentEnv, nextPayload, key);
      saveStoredEnvelope(nextEnvelope);
      setEnvelope(nextEnvelope);
      setPayload({ ...nextPayload, updatedAt: nextEnvelope.updatedAt });
      void syncEnvelopeToCloud(nextEnvelope, nextPayload.accounts.length);
    },
    [envelope, syncEnvelopeToCloud]
  );

  async function handleCreateVault(
    password: string,
    ownerLabel: string,
    recoveryFormat: RecoveryFormat
  ) {
    const now = new Date().toISOString();
    const initialPayload: VaultPayload = {
      schemaVersion: 1,
      ownerLabel,
      accounts: [],
      settings: { ...DEFAULT_SECURITY_SETTINGS },
      createdAt: now,
      updatedAt: now,
      recoveryKeyCreatedAt: now,
    };
    const { envelope: created, key, recoveryKey } = await createDualWrappedVault(
      initialPayload,
      password,
      KDF_ITERATIONS,
      recoveryFormat
    );
    saveStoredEnvelope(created);
    resetLockoutState();
    saveWipeThreshold(0);
    cryptoKeyRef.current = key;
    setEnvelope(created);
    setPayload(initialPayload);
    setLockout({ failedAttempts: 0, lockoutUntil: null, lastFailedAt: null });
    setWipeThreshold(0);
    setRecoveryKit({ key: recoveryKey, createdAt: now, reason: 'created' });
    void syncEnvelopeToCloud(created, 0);
  }

  async function handleUnlockVault(password: string) {
    if (!envelope) throw new Error('No vault found on this device.');
    try {
      const result = await unlockEncryptedEnvelope(envelope, password);
      resetLockoutState();
      cryptoKeyRef.current = result.key;
      setLockout({ failedAttempts: 0, lockoutUntil: null, lastFailedAt: null });
      setWipeThreshold(result.payload.settings.maxFailedAttemptsBeforeWipe);
      saveWipeThreshold(result.payload.settings.maxFailedAttemptsBeforeWipe);

      if (result.upgradedEnvelope && result.newRecoveryKey) {
        saveStoredEnvelope(result.upgradedEnvelope);
        setEnvelope(result.upgradedEnvelope);
        setRecoveryKit({
          key: result.newRecoveryKey,
          createdAt: new Date().toISOString(),
          reason: 'upgraded',
        });
        void syncEnvelopeToCloud(result.upgradedEnvelope, result.payload.accounts.length);
      }

      setPayload(result.payload);
      lastActivityRef.current = Date.now();
    } catch {
      const nextAttempts = lockout.failedAttempts + 1;
      if (wipeThreshold > 0 && nextAttempts >= wipeThreshold) {
        clearVaultStorage();
        cryptoKeyRef.current = null;
        setEnvelope(null);
        setPayload(null);
        setWipeThreshold(0);
        setLockout({ failedAttempts: 0, lockoutUntil: null, lastFailedAt: null });
        throw new Error('Too many failed attempts. Local vault erased for protection.');
      }
      const delayMs = calculateLockoutDurationMs(nextAttempts);
      const nextLockout: LockoutState = {
        failedAttempts: nextAttempts,
        lockoutUntil: delayMs > 0 ? Date.now() + delayMs : null,
        lastFailedAt: Date.now(),
      };
      saveLockoutState(nextLockout);
      setLockout(nextLockout);
      throw new Error('Incorrect master password. Please try again.');
    }
  }

  async function handleRecoverVault(
    rawRecoveryKey: string,
    newPassword: string,
    rotateKey: boolean,
    nextRecoveryFormat: RecoveryFormat
  ) {
    if (!envelope) throw new Error('No vault found.');
    const result = await recoverVaultWithRecoveryKey(
      envelope,
      rawRecoveryKey,
      newPassword,
      rotateKey,
      nextRecoveryFormat
    );
    saveStoredEnvelope(result.envelope);
    resetLockoutState();
    cryptoKeyRef.current = result.key;
    setEnvelope(result.envelope);
    setPayload(result.payload);
    setLockout({ failedAttempts: 0, lockoutUntil: null, lastFailedAt: null });
    setWipeThreshold(result.payload.settings.maxFailedAttemptsBeforeWipe);
    saveWipeThreshold(result.payload.settings.maxFailedAttemptsBeforeWipe);
    if (result.rotatedRecoveryKey) {
      setRecoveryKit({
        key: result.rotatedRecoveryKey,
        createdAt: new Date().toISOString(),
        reason: 'regenerated',
      });
    }
    void syncEnvelopeToCloud(result.envelope, result.payload.accounts.length);
    showToast('Password reset and vault unlocked.');
  }

  async function handleRestoreEnvelope(restoredEnv: EncryptedVaultEnvelope, password: string) {
    const result = await unlockEncryptedEnvelope(restoredEnv, password);
    const activeEnv = result.upgradedEnvelope ?? restoredEnv;
    saveStoredEnvelope(activeEnv);
    resetLockoutState();
    saveWipeThreshold(result.payload.settings.maxFailedAttemptsBeforeWipe);
    cryptoKeyRef.current = result.key;
    setEnvelope(activeEnv);
    setPayload(result.payload);
    setWipeThreshold(result.payload.settings.maxFailedAttemptsBeforeWipe);
    setLockout({ failedAttempts: 0, lockoutUntil: null, lastFailedAt: null });
    setActiveView('accounts');
    if (result.newRecoveryKey) {
      setRecoveryKit({
        key: result.newRecoveryKey,
        createdAt: new Date().toISOString(),
        reason: 'upgraded',
      });
    }
    void syncEnvelopeToCloud(activeEnv, result.payload.accounts.length);
    showToast('Vault restored from backup.');
  }

  function handleResetVault() {
    clearVaultStorage();
    cryptoKeyRef.current = null;
    setEnvelope(null);
    setPayload(null);
    setTotpMap({});
    setRecoveryKit(null);
    setWipeThreshold(0);
    setLockout({ failedAttempts: 0, lockoutUntil: null, lastFailedAt: null });
    setActiveView('accounts');
    showToast('Local vault erased.');
  }

  async function handleSaveAccount(account: TotpAccount) {
    if (!payload) return;
    const exists = payload.accounts.some((a) => a.id === account.id);
    const nextAccounts = exists
      ? payload.accounts.map((a) => (a.id === account.id ? account : a))
      : [account, ...payload.accounts];
    await persistPayload({ ...payload, accounts: nextAccounts });
    showToast(exists ? `Updated ${account.issuer}.` : `Saved ${account.issuer}.`);
  }

  async function handleDeleteAccount(accountId: string) {
    if (!payload) return;
    const target = payload.accounts.find((a) => a.id === accountId);
    const nextAccounts = payload.accounts.filter((a) => a.id !== accountId);
    await persistPayload({ ...payload, accounts: nextAccounts });
    if (target) showToast(`Removed ${target.issuer}.`);
  }

  async function handleTogglePin(accountId: string) {
    if (!payload) return;
    const nextAccounts = payload.accounts.map((a) =>
      a.id === accountId ? { ...a, pinned: !a.pinned, updatedAt: new Date().toISOString() } : a
    );
    await persistPayload({ ...payload, accounts: nextAccounts });
  }

  async function handleUpdateSettings(nextSettings: SecuritySettings) {
    if (!payload) return;
    saveWipeThreshold(nextSettings.maxFailedAttemptsBeforeWipe);
    setWipeThreshold(nextSettings.maxFailedAttemptsBeforeWipe);
    setSessionMaskOverride(null);
    await persistPayload({ ...payload, settings: nextSettings });
    showToast('Security settings saved.');
  }

  async function handleChangeMasterPassword(currentPassword: string, newPassword: string) {
    if (!envelope || !payload) throw new Error('Vault is locked.');
    const result = await changeVaultMasterPassword(envelope, currentPassword, newPassword, payload);
    saveStoredEnvelope(result.envelope);
    cryptoKeyRef.current = result.key;
    setEnvelope(result.envelope);
    if (result.newRecoveryKey) {
      setRecoveryKit({
        key: result.newRecoveryKey,
        createdAt: new Date().toISOString(),
        reason: 'upgraded',
      });
    }
    void syncEnvelopeToCloud(result.envelope, payload.accounts.length);
  }

  async function handleRegenerateRecoveryKey(
    currentPassword: string,
    format: RecoveryFormat
  ) {
    if (!envelope || !payload) throw new Error('Vault is locked.');
    const result = await regenerateRecoveryKey(envelope, currentPassword, payload, format);
    saveStoredEnvelope(result.envelope);
    cryptoKeyRef.current = result.key;
    setEnvelope(result.envelope);
    setPayload(result.payload);
    setRecoveryKit({
      key: result.recoveryKey,
      createdAt: result.payload.recoveryKeyCreatedAt ?? new Date().toISOString(),
      reason: 'regenerated',
    });
    void syncEnvelopeToCloud(result.envelope, result.payload.accounts.length);
  }

  async function handlePushCloudNow() {
    if (!user || !envelope || !payload) return;
    if (envelope.version !== 2) {
      showToast('Please lock and unlock once to upgrade your vault for cloud sync.');
      return;
    }
    const ok = await syncEnvelopeToCloud(envelope, payload.accounts.length);
    if (ok) {
      showToast('Encrypted vault synced to cloud.');
    }
  }

  async function handlePullCloudNow() {
    if (!user) return;
    setCloudSyncState('checking');
    setCloudError(null);
    try {
      const record = await fetchCloudVault(user.uid);
      if (!record) {
        setCloudSyncState('idle');
        showToast('No cloud vault found for this Google account yet.');
        return;
      }
      setCloudRecord(record);
      saveStoredEnvelope(record.envelope);
      cryptoKeyRef.current = null;
      setEnvelope(record.envelope);
      setPayload(null);
      setTotpMap({});
      setCloudSyncState('synced');
      showToast('Latest cloud vault loaded. Enter your master password to unlock.');
    } catch {
      setCloudSyncState('error');
      setCloudError('Could not load vault from cloud.');
    }
  }

  async function handleSignInGoogle() {
    const signedIn = await signInWithGoogle();
    if (signedIn) {
      showToast(`Signed in as ${signedIn.email ?? 'Google user'}.`);
    }
  }

  async function handleSignOutGoogle() {
    await signOutUser();
    showToast('Signed out of Google Cloud Sync.');
  }

  async function handleRecordBackup() {
    if (!payload) return;
    await persistPayload({ ...payload, lastBackupAt: new Date().toISOString() });
  }

  async function handleMergeAccounts(incoming: TotpAccount[]) {
    if (!payload) return { added: 0, skipped: 0 };
    const existingKeys = new Set(
      payload.accounts.map((a) => `${a.issuer.toLowerCase()}|${a.accountName.toLowerCase()}|${a.secret}`)
    );
    const uniqueNew: TotpAccount[] = [];
    let skipped = 0;

    for (const acc of incoming) {
      const fp = `${acc.issuer.toLowerCase()}|${acc.accountName.toLowerCase()}|${acc.secret}`;
      if (existingKeys.has(fp)) {
        skipped += 1;
      } else {
        existingKeys.add(fp);
        uniqueNew.push(acc);
      }
    }

    if (uniqueNew.length > 0) {
      await persistPayload({ ...payload, accounts: [...uniqueNew, ...payload.accounts] });
    }
    return { added: uniqueNew.length, skipped };
  }

  async function handleBatchImportAccounts(incoming: TotpAccount[]) {
    const result = await handleMergeAccounts(incoming);
    if (result.added > 0) {
      showToast(
        `Imported ${result.added} account${result.added === 1 ? '' : 's'}${
          result.skipped > 0 ? ` (${result.skipped} duplicate${result.skipped === 1 ? '' : 's'} skipped)` : ''
        }.`
      );
    } else if (result.skipped > 0) {
      showToast('All accounts from this transfer QR are already in your vault.');
    }
    return result;
  }

  async function handleCopyText(label: string, text: string, accountId?: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      showToast('Clipboard access was blocked by the browser.');
      return;
    }

    if (accountId) {
      setCopiedAccountId(accountId);
      window.setTimeout(() => {
        setCopiedAccountId((prev) => (prev === accountId ? null : prev));
      }, 1800);
    }

    const clearSec = payload?.settings.clipboardClearSeconds ?? 30;
    if (clipboardTimerRef.current) {
      window.clearTimeout(clipboardTimerRef.current);
      clipboardTimerRef.current = null;
    }

    if (clearSec > 0) {
      copiedCodeRef.current = text;
      const clearAt = Date.now() + clearSec * 1000;
      showToast(`Copied ${label}. Clipboard clears in`, clearSec * 1000, clearAt);
      clipboardTimerRef.current = window.setTimeout(() => {
        void clearClipboardNow();
      }, clearSec * 1000);
    } else {
      showToast(`Copied ${label}.`);
    }
  }

  const effectiveMaskCodes =
    sessionMaskOverride !== null
      ? sessionMaskOverride
      : (payload?.settings.maskCodesByDefault ?? false);

  const filteredAccounts = useMemo(() => {
    if (!payload) return [];
    const query = searchQuery.trim().toLowerCase();
    const list = payload.accounts.filter((acc) => {
      if (categoryFilter === 'Pinned' && !acc.pinned) return false;
      if (categoryFilter !== 'All' && categoryFilter !== 'Pinned' && acc.category !== categoryFilter) {
        return false;
      }
      if (!query) return true;
      return (
        acc.issuer.toLowerCase().includes(query) ||
        acc.accountName.toLowerCase().includes(query) ||
        CATEGORY_LABELS_BN[acc.category].toLowerCase().includes(query) ||
        acc.notes.toLowerCase().includes(query)
      );
    });

    const sorted = [...list];
    if (sortOrder === 'alpha') {
      sorted.sort((a, b) => a.issuer.localeCompare(b.issuer));
    } else if (sortOrder === 'recent') {
      sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } else {
      sorted.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return a.issuer.localeCompare(b.issuer);
      });
    }
    return sorted;
  }, [payload, searchQuery, categoryFilter, sortOrder]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: 0, Pinned: 0 };
    for (const cat of ACCOUNT_CATEGORIES) counts[cat] = 0;
    if (!payload) return counts;
    counts.All = payload.accounts.length;
    for (const acc of payload.accounts) {
      if (acc.pinned) counts.Pinned += 1;
      counts[acc.category] = (counts[acc.category] ?? 0) + 1;
    }
    return counts;
  }, [payload]);

  const offlineBanner = !isOnline ? (
    <div className="fixed top-2 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-lg bg-[#c88a2e] text-[#0a0d0c] text-[11px] font-semibold inline-flex items-center gap-1.5 shadow-md">
      <WifiOff className="w-3.5 h-3.5" />
      <span>
        Offline mode — codes work locally
        {pendingSyncCount !== null ? ' · sync queued' : ''}
      </span>
    </div>
  ) : updateAvailable ? (
    <div className="fixed top-2 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-lg bg-[#111614] border border-[#c88a2e]/70 text-[#f4f2ec] text-[11px] font-medium inline-flex items-center gap-2.5 shadow-md">
      <span>Update ready for CipherVault.</span>
      <button
        type="button"
        onClick={() => void handleApplySwUpdate()}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#c88a2e] text-[#0a0d0c] font-semibold cursor-pointer"
      >
        <RefreshCw className="w-3 h-3" />
        <span>Reload</span>
      </button>
    </div>
  ) : null;

  const toastClearCountdown = toast?.clearAt
    ? Math.max(0, Math.ceil((toast.clearAt - toastTick) / 1000))
    : 0;

  const toastBanner = toast ? (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-18 lg:bottom-5 right-4 left-4 sm:left-auto sm:right-5 z-50 sm:max-w-sm rounded-xl border border-[#dedcd3] dark:border-[#2a3832] bg-white dark:bg-[#171e1b] text-[#141917] dark:text-[#f4f2ec] px-4 py-2.5 shadow-lg text-xs flex items-center justify-between gap-3"
    >
      <span>
        {toast.message}
        {toast.clearAt && toastClearCountdown > 0 ? (
          <span className="font-mono text-[#b57b24] dark:text-[#d99b38] tabular-nums">
            {' '}
            ({toastClearCountdown}s)
          </span>
        ) : null}
      </span>
      <button
        type="button"
        onClick={() => setToast(null)}
        className="text-[#6c7670] cursor-pointer"
        aria-label="Dismiss"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  ) : null;

  if (!envelope || !payload) {
    return (
      <>
        {offlineBanner}
        <VaultAuthScreen
          mode={envelope ? 'unlock' : 'setup'}
          envelope={envelope}
          lockout={lockout}
          wipeThreshold={wipeThreshold}
          theme={theme}
          user={user}
          signingIn={signingIn}
          authError={authError}
          cloudChecking={cloudSyncState === 'checking'}
          cloudHasVault={Boolean(cloudRecord)}
          cloudAccountCount={cloudRecord?.accountCount ?? null}
          onSignInGoogle={handleSignInGoogle}
          onSignOutGoogle={handleSignOutGoogle}
          onPullCloudVault={handlePullCloudNow}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onCreateVault={handleCreateVault}
          onUnlockVault={handleUnlockVault}
          onRecoverVault={handleRecoverVault}
          onRestoreEnvelope={handleRestoreEnvelope}
          onResetVault={handleResetVault}
        />
        {toastBanner}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f4f0] dark:bg-[#0a0d0c] text-[#141917] dark:text-[#f4f2ec] flex">
      {offlineBanner}

      <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-[#dedcd3] dark:border-[#222d28] bg-white dark:bg-[#0e1311]">
        <div className="h-14 px-5 flex items-center gap-2.5 border-b border-[#eceae3] dark:border-[#1c2521]">
          <div className="w-7 h-7 rounded-lg bg-[#111614] dark:bg-[#171e1b] border border-[#c88a2e]/60 text-[#d99b38] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" strokeWidth={2.2} />
          </div>
          <span className="text-sm font-semibold tracking-tight whitespace-nowrap truncate">
            CipherVault
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          <div className="space-y-1">
            {(
              [
                { id: 'accounts', label: 'Codes', icon: KeyRound },
                { id: 'backups', label: 'Backup & Recovery', icon: ArchiveRestore },
                { id: 'security', label: 'Security', icon: SlidersHorizontal },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveView(id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  activeView === id
                    ? 'bg-[#c88a2e]/15 text-[#9c691c] dark:text-[#e3b05d]'
                    : 'text-[#515a55] dark:text-[#a4aca7] hover:bg-[#f5f4f0] dark:hover:bg-[#171e1b]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {activeView === 'accounts' && (
            <div className="space-y-0.5">
              <p className="px-3 pb-1 text-[11px] font-medium text-[#848f88]">Categories</p>
              {(['All', 'Pinned', ...ACCOUNT_CATEGORIES] as CategoryFilter[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap ${
                    categoryFilter === cat
                      ? 'bg-[#eceae3] dark:bg-[#171e1b] text-[#141917] dark:text-[#f4f2ec] font-medium'
                      : 'text-[#515a55] dark:text-[#a4aca7] hover:bg-[#f5f4f0] dark:hover:bg-[#141a17]'
                  }`}
                >
                  <span>{CATEGORY_LABELS_BN[cat]}</span>
                  <span className="text-[11px] font-mono tabular-nums text-[#848f88]">
                    {categoryCounts[cat] ?? 0}
                  </span>
                </button>
              ))}
            </div>
          )}
        </nav>

        <div className="p-3 border-t border-[#eceae3] dark:border-[#1c2521] space-y-1.5">
          {user && (
            <div className="px-3 py-1.5 rounded-lg bg-[#f5f4f0] dark:bg-[#141a17] flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#515a55] dark:text-[#a4aca7] truncate">
                <Cloud className="w-3.5 h-3.5 text-[#b57b24] dark:text-[#d99b38] shrink-0" />
                <span className="truncate">{user.email ?? 'Synced'}</span>
              </span>
              <button
                type="button"
                onClick={() => void handleSignOutGoogle()}
                className="text-[#6c7670] hover:text-[#c94a4a] cursor-pointer shrink-0"
                aria-label="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#515a55] dark:text-[#a4aca7] hover:bg-[#f5f4f0] dark:hover:bg-[#171e1b] cursor-pointer whitespace-nowrap"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
          </button>
          <button
            type="button"
            onClick={() => lockVault('Vault locked.')}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#141917] dark:text-[#f4f2ec] hover:bg-[#eceae3] dark:hover:bg-[#171e1b] cursor-pointer whitespace-nowrap"
          >
            <span className="inline-flex items-center gap-2.5">
              <Lock className="w-4 h-4" />
              <span>Lock Vault</span>
            </span>
            <kbd className="text-[10px] font-mono text-[#848f88]">⌘L</kbd>
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 px-4 sm:px-6 border-b border-[#dedcd3] dark:border-[#222d28] bg-white/90 dark:bg-[#0e1311]/90 backdrop-blur-xs flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden w-7 h-7 rounded-lg bg-[#111614] dark:bg-[#171e1b] border border-[#c88a2e]/60 text-[#d99b38] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" strokeWidth={2.2} />
            </div>
            <h1 className="text-sm sm:text-base font-semibold tracking-tight truncate whitespace-nowrap">
              {activeView === 'accounts'
                ? categoryFilter === 'All'
                  ? payload.ownerLabel
                  : `${payload.ownerLabel} · ${CATEGORY_LABELS_BN[categoryFilter]}`
                : activeView === 'backups'
                  ? 'Backup & Recovery'
                  : 'Security & App'}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="lg:hidden min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg border border-[#dedcd3] dark:border-[#222d28] text-[#515a55] dark:text-[#d0d6d2] cursor-pointer"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingAccount(null);
                setModalOpen(true);
              }}
              className="h-9 px-3 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] text-[#0a0d0c] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Code</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 pb-24 lg:pb-8 max-w-6xl w-full mx-auto">
          {activeView === 'backups' ? (
            <BackupsPanel
              payload={payload}
              user={user}
              signingIn={signingIn}
              authError={authError}
              cloudSyncState={cloudSyncState}
              cloudLastSyncAt={cloudRecord?.clientUpdatedAt ?? null}
              cloudAccountCount={cloudRecord?.accountCount ?? null}
              cloudError={cloudError}
              onSignInGoogle={handleSignInGoogle}
              onSignOutGoogle={handleSignOutGoogle}
              onPushCloud={handlePushCloudNow}
              onPullCloud={handlePullCloudNow}
              onRecordBackup={handleRecordBackup}
              onMergeAccounts={handleMergeAccounts}
              onReplaceVault={handleRestoreEnvelope}
              onRegenerateRecoveryKey={handleRegenerateRecoveryKey}
            />
          ) : activeView === 'security' ? (
            <SecurityPanel
              ownerLabel={payload.ownerLabel}
              iterations={getEnvelopeIterations(envelope)}
              settings={payload.settings}
              onUpdateSettings={handleUpdateSettings}
              onChangeMasterPassword={handleChangeMasterPassword}
              onWipeVault={handleResetVault}
              isOnline={isOnline}
              swState={swState}
              swCapabilities={swCapabilities}
              checkingUpdate={checkingUpdate}
              pendingSyncCount={pendingSyncCount}
              hasCloudAccount={Boolean(user)}
              onCheckForUpdates={handleCheckSwUpdates}
              onApplyUpdate={handleApplySwUpdate}
              onEnableNotifications={handleEnableNotifications}
              onSendTestNotification={handleSendTestNotification}
              onFlushPendingSync={flushPendingCloudSync}
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#848f88] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search services or accounts..."
                    className="w-full h-10 pl-9 pr-9 text-sm rounded-lg border border-[#dedcd3] dark:border-[#222d28] bg-white dark:bg-[#111614] placeholder:text-[#848f88]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#848f88] cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div
                    className="inline-flex items-center h-10 p-1 rounded-lg border border-[#dedcd3] dark:border-[#222d28] bg-white dark:bg-[#111614]"
                    role="group"
                    aria-label="View layout"
                  >
                    <button
                      type="button"
                      onClick={() => setViewMode('list')}
                      aria-label="List view"
                      aria-pressed={viewMode === 'list'}
                      className={`h-full px-2 rounded-md inline-flex items-center justify-center transition-colors cursor-pointer ${
                        viewMode === 'list'
                          ? 'bg-[#c88a2e]/18 text-[#9c691c] dark:text-[#e3b05d]'
                          : 'text-[#6c7670] dark:text-[#98a39d] hover:text-[#141917] dark:hover:text-[#f4f2ec]'
                      }`}
                    >
                      <List className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      aria-label="Grid view"
                      aria-pressed={viewMode === 'grid'}
                      className={`h-full px-2 rounded-md inline-flex items-center justify-center transition-colors cursor-pointer ${
                        viewMode === 'grid'
                          ? 'bg-[#c88a2e]/18 text-[#9c691c] dark:text-[#e3b05d]'
                          : 'text-[#6c7670] dark:text-[#98a39d] hover:text-[#141917] dark:hover:text-[#f4f2ec]'
                      }`}
                    >
                      <LayoutGrid className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSessionMaskOverride(!effectiveMaskCodes)}
                    className={`h-10 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      effectiveMaskCodes
                        ? 'border-[#c88a2e] bg-[#c88a2e]/15 text-[#9c691c] dark:text-[#e3b05d]'
                        : 'border-[#dedcd3] dark:border-[#222d28] bg-white dark:bg-[#111614] text-[#515a55] dark:text-[#d0d6d2]'
                    }`}
                  >
                    {effectiveMaskCodes ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{effectiveMaskCodes ? 'Codes masked' : 'Mask codes'}</span>
                  </button>

                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                    aria-label="Sort order"
                    className="h-10 px-2.5 rounded-lg border border-[#dedcd3] dark:border-[#222d28] bg-white dark:bg-[#111614] text-xs font-medium"
                  >
                    <option value="pinned">Pinned first</option>
                    <option value="alpha">Name (A–Z)</option>
                    <option value="recent">Recently added</option>
                  </select>
                </div>
              </div>

              {payload.accounts.length > 0 && (
                <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1">
                  {(['All', 'Pinned', ...ACCOUNT_CATEGORIES] as CategoryFilter[]).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-3 py-1.5 rounded-lg text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        categoryFilter === cat
                          ? 'bg-[#c88a2e]/18 text-[#9c691c] dark:text-[#e3b05d] font-medium'
                          : 'bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] text-[#515a55] dark:text-[#a4aca7]'
                      }`}
                    >
                      {CATEGORY_LABELS_BN[cat]} ({categoryCounts[cat] ?? 0})
                    </button>
                  ))}
                </div>
              )}

              {payload.accounts.length === 0 ? (
                <div className="bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] rounded-2xl px-6 py-14 text-center max-w-lg mx-auto mt-4 space-y-4">
                  <div className="w-12 h-12 rounded-xl bg-[#c88a2e]/15 text-[#b57b24] dark:text-[#d99b38] flex items-center justify-center mx-auto">
                    <KeyRound className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-base sm:text-lg font-semibold">Your vault is ready</h2>
                    <p className="text-xs sm:text-sm text-[#515a55] dark:text-[#a4aca7] leading-relaxed">
                      Scan a QR code with your camera, import a Google Authenticator transfer QR, or enter a Base32 setup key manually.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAccount(null);
                        setModalOpen(true);
                      }}
                      className="h-10 px-4 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] text-[#0a0d0c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add First Code</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveView('backups')}
                      className="h-10 px-4 rounded-lg border border-[#dedcd3] dark:border-[#26322d] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArchiveRestore className="w-4 h-4" />
                      <span>Restore Backup</span>
                    </button>
                  </div>
                </div>
              ) : filteredAccounts.length === 0 ? (
                <div className="bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] rounded-xl px-6 py-10 text-center space-y-2.5">
                  <p className="text-sm font-medium">No matching accounts</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCategoryFilter('All');
                    }}
                    className="text-xs font-medium text-[#b57b24] dark:text-[#d99b38] hover:underline cursor-pointer"
                  >
                    Reset search and filters
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d] tabular-nums">
                    Showing {filteredAccounts.length} of {payload.accounts.length} account
                    {payload.accounts.length === 1 ? '' : 's'}
                    {!payload.lastBackupAt && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <button
                          type="button"
                          onClick={() => setActiveView('backups')}
                          className="text-[#b57b24] dark:text-[#d99b38] hover:underline cursor-pointer"
                        >
                          Save an encrypted backup
                        </button>
                      </>
                    )}
                  </p>
                  {viewMode === 'list' ? (
                    <div className="bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] rounded-xl divide-y divide-[#eceae3] dark:divide-[#1c2521] overflow-hidden">
                      {filteredAccounts.map((account) => (
                        <AccountListRow
                          key={account.id}
                          account={account}
                          totp={totpMap[account.id]}
                          maskCodes={effectiveMaskCodes}
                          showNextCode={payload.settings.showNextCodePreview}
                          isCopied={copiedAccountId === account.id}
                          onCopy={(acc, code) => void handleCopyText(`${acc.issuer} code`, code, acc.id)}
                          onTogglePin={(id) => void handleTogglePin(id)}
                          onEdit={(acc) => {
                            setEditingAccount(acc);
                            setModalOpen(true);
                          }}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                      {filteredAccounts.map((account) => (
                        <AccountCard
                          key={account.id}
                          account={account}
                          totp={totpMap[account.id]}
                          maskCodes={effectiveMaskCodes}
                          showNextCode={payload.settings.showNextCodePreview}
                          isCopied={copiedAccountId === account.id}
                          onCopy={(acc, code) => void handleCopyText(`${acc.issuer} code`, code, acc.id)}
                          onTogglePin={(id) => void handleTogglePin(id)}
                          onEdit={(acc) => {
                            setEditingAccount(acc);
                            setModalOpen(true);
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-[#0e1311]/95 backdrop-blur-md border-t border-[#dedcd3] dark:border-[#222d28] grid grid-cols-4 h-15 pb-safe"
        aria-label="Mobile navigation"
      >
        <button
          type="button"
          onClick={() => setActiveView('accounts')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            activeView === 'accounts'
              ? 'text-[#b57b24] dark:text-[#d99b38]'
              : 'text-[#6c7670] dark:text-[#98a39d]'
          }`}
        >
          <KeyRound className="w-4.5 h-4.5" />
          <span>Codes</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveView('backups')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            activeView === 'backups'
              ? 'text-[#b57b24] dark:text-[#d99b38]'
              : 'text-[#6c7670] dark:text-[#98a39d]'
          }`}
        >
          <ArchiveRestore className="w-4.5 h-4.5" />
          <span>Backup</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveView('security')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            activeView === 'security'
              ? 'text-[#b57b24] dark:text-[#d99b38]'
              : 'text-[#6c7670] dark:text-[#98a39d]'
          }`}
        >
          <SlidersHorizontal className="w-4.5 h-4.5" />
          <span>Security</span>
        </button>
        <button
          type="button"
          onClick={() => lockVault('Vault locked.')}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-[#6c7670] dark:text-[#98a39d] hover:text-[#c94a4a] cursor-pointer"
        >
          <Lock className="w-4.5 h-4.5" />
          <span>Lock</span>
        </button>
      </nav>

      <AccountModal
        open={modalOpen}
        editingAccount={editingAccount}
        onClose={() => {
          setModalOpen(false);
          setEditingAccount(null);
        }}
        onSave={handleSaveAccount}
        onBatchImport={handleBatchImportAccounts}
        onDelete={handleDeleteAccount}
        onCopyText={(label, text) => void handleCopyText(label, text)}
      />

      <RecoveryKitModal
        open={Boolean(recoveryKit)}
        ownerLabel={payload.ownerLabel}
        recoveryKey={recoveryKit?.key ?? ''}
        createdAt={recoveryKit?.createdAt ?? new Date().toISOString()}
        reason={recoveryKit?.reason ?? 'created'}
        onConfirmSaved={() => setRecoveryKit(null)}
      />

      {privacyShielded && !signingIn && (
        <div
          className="fixed inset-0 z-[70] bg-[#0a0d0c]/88 backdrop-blur-xl flex flex-col items-center justify-center gap-3 text-center p-6"
          onClick={() => setPrivacyShielded(false)}
        >
          <div className="w-12 h-12 rounded-xl bg-[#171e1b] border border-[#c88a2e]/50 text-[#d99b38] flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-[#f4f2ec]">Screen shielded</p>
          <p className="text-xs text-[#98a39d] max-w-xs">
            2FA codes are hidden while this window is inactive to protect against screen captures. Click anywhere to resume.
          </p>
        </div>
      )}

      {toastBanner}
    </div>
  );
}
