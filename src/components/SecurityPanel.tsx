import { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { evaluatePasswordStrength } from '../lib/crypto';
import type { SwCapabilities, SwLifecycleState } from '../lib/swClient';
import type { SecuritySettings } from '../types/vault';
import { PWAInstallButton } from './PWAInstallButton';

interface SecurityPanelProps {
  ownerLabel: string;
  iterations: number;
  settings: SecuritySettings;
  onUpdateSettings: (next: SecuritySettings) => Promise<void>;
  onChangeMasterPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onWipeVault: () => void;
  isOnline: boolean;
  swState: SwLifecycleState;
  swCapabilities: SwCapabilities;
  checkingUpdate: boolean;
  pendingSyncCount: number | null;
  hasCloudAccount: boolean;
  onCheckForUpdates: () => Promise<'updated' | 'up-to-date' | 'unsupported'>;
  onApplyUpdate: () => Promise<void>;
  onEnableNotifications: () => Promise<NotificationPermission | 'unsupported'>;
  onSendTestNotification: () => Promise<boolean>;
  onFlushPendingSync: () => Promise<void>;
}

export function SecurityPanel({
  ownerLabel,
  iterations,
  settings,
  onUpdateSettings,
  onChangeMasterPassword,
  onWipeVault,
  isOnline,
  swState,
  swCapabilities,
  checkingUpdate,
  pendingSyncCount,
  hasCloudAccount,
  onCheckForUpdates,
  onApplyUpdate,
  onEnableNotifications,
  onSendTestNotification,
  onFlushPendingSync,
}: SecurityPanelProps) {
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [changingPw, setChangingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  const [wipeConfirmText, setWipeConfirmText] = useState('');
  const [wipeError, setWipeError] = useState<string | null>(null);
  const [swNotice, setSwNotice] = useState<string | null>(null);
  const [notifBusy, setNotifBusy] = useState(false);

  const strength = evaluatePasswordStrength(newPw);

  const swStateLabel: Record<SwLifecycleState, string> = {
    unsupported: 'Not supported',
    installing: 'Registering…',
    active: 'Active (offline ready)',
    'update-ready': 'Update ready',
    error: 'Registration failed',
  };

  async function handleCheckUpdates() {
    setSwNotice(null);
    const result = await onCheckForUpdates();
    if (result === 'updated') {
      setSwNotice('A new version is ready. Click Reload to update.');
    } else if (result === 'up-to-date') {
      setSwNotice('CipherVault is up to date.');
    } else {
      setSwNotice('Service Worker is not active in this browser session.');
    }
  }

  async function handleEnableAlerts() {
    setSwNotice(null);
    setNotifBusy(true);
    try {
      const perm = await onEnableNotifications();
      if (perm === 'granted') {
        setSwNotice('Notifications enabled. You can send a test alert below.');
      } else if (perm === 'denied') {
        setSwNotice('Notifications are blocked in your browser settings.');
      } else if (perm === 'unsupported') {
        setSwNotice('This browser does not support notifications.');
      }
    } finally {
      setNotifBusy(false);
    }
  }

  async function handleTestAlert() {
    setSwNotice(null);
    setNotifBusy(true);
    try {
      const ok = await onSendTestNotification();
      setSwNotice(
        ok
          ? 'Test notification sent via the Service Worker.'
          : 'Could not display notification. Check browser permissions.'
      );
    } finally {
      setNotifBusy(false);
    }
  }

  async function handlePasswordChange(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);
    if (!currentPw) {
      setPwError('Enter your current master password.');
      return;
    }
    if (!strength.meetsMinimum) {
      setPwError('Choose a stronger new password (at least 10 characters, Fair or stronger).');
      return;
    }
    if (newPw !== confirmPw) {
      setPwError('New passwords do not match.');
      return;
    }
    setChangingPw(true);
    try {
      await onChangeMasterPassword(currentPw, newPw);
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setPwSuccess('Master password updated and vault re-encrypted.');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setChangingPw(false);
    }
  }

  function handleWipeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (wipeConfirmText.trim().toUpperCase() !== 'DELETE') {
      setWipeError('Type DELETE in uppercase to confirm.');
      return;
    }
    onWipeVault();
  }

  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-semibold tracking-tight">Security & App</h2>
          <p className="text-xs sm:text-sm text-[#515a55] dark:text-[#a4aca7]">
            {ownerLabel} — auto-lock, clipboard clearing, privacy mask, and password controls.
          </p>
        </div>
        <PWAInstallButton compact />
      </div>

      <div className="bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] rounded-xl divide-y divide-[#eceae3] dark:divide-[#1c2521]">
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Auto-lock after inactivity</p>
            <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
              Automatically wipes decrypted keys and codes from memory when idle.
            </p>
          </div>
          <select
            value={settings.autoLockMinutes}
            onChange={(e) =>
              void onUpdateSettings({
                ...settings,
                autoLockMinutes: Number(e.target.value) as SecuritySettings['autoLockMinutes'],
              })
            }
            className="h-9 px-2.5 text-xs rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c]"
          >
            <option value={1}>1 minute</option>
            <option value={2}>2 minutes</option>
            <option value={5}>5 minutes</option>
            <option value={15}>15 minutes</option>
            <option value={0}>Manual only</option>
          </select>
        </div>

        <div className="px-5 py-3.5 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Lock when switching tabs</p>
            <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
              Locks immediately whenever this tab or app is hidden.
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.lockOnTabHide}
            onChange={(e) =>
              void onUpdateSettings({ ...settings, lockOnTabHide: e.target.checked })
            }
            className="w-4 h-4 accent-[#c88a2e] cursor-pointer shrink-0"
          />
        </div>

        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Clipboard auto-clear</p>
            <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
              Clears copied verification codes automatically after a short delay.
            </p>
          </div>
          <select
            value={settings.clipboardClearSeconds}
            onChange={(e) =>
              void onUpdateSettings({
                ...settings,
                clipboardClearSeconds: Number(
                  e.target.value
                ) as SecuritySettings['clipboardClearSeconds'],
              })
            }
            className="h-9 px-2.5 text-xs rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c]"
          >
            <option value={15}>After 15 seconds</option>
            <option value={30}>After 30 seconds</option>
            <option value={60}>After 60 seconds</option>
            <option value={0}>Do not clear</option>
          </select>
        </div>

        <div className="px-5 py-3.5 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Mask codes by default</p>
            <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
              Blurs codes until you hover or click Reveal to prevent shoulder surfing.
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.maskCodesByDefault}
            onChange={(e) =>
              void onUpdateSettings({ ...settings, maskCodesByDefault: e.target.checked })
            }
            className="w-4 h-4 accent-[#c88a2e] cursor-pointer shrink-0"
          />
        </div>

        <div className="px-5 py-3.5 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Preview next code before expiry</p>
            <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
              Shows the upcoming token when fewer than 6 seconds remain.
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.showNextCodePreview}
            onChange={(e) =>
              void onUpdateSettings({ ...settings, showNextCodePreview: e.target.checked })
            }
            className="w-4 h-4 accent-[#c88a2e] cursor-pointer shrink-0"
          />
        </div>

        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Auto-wipe after failed unlocks (optional)</p>
            <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
              Erases local encrypted data after repeated wrong passwords. Keep a backup before enabling.
            </p>
          </div>
          <select
            value={settings.maxFailedAttemptsBeforeWipe}
            onChange={(e) =>
              void onUpdateSettings({
                ...settings,
                maxFailedAttemptsBeforeWipe: Number(
                  e.target.value
                ) as SecuritySettings['maxFailedAttemptsBeforeWipe'],
              })
            }
            className="h-9 px-2.5 text-xs rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c]"
          >
            <option value={0}>Disabled</option>
            <option value={10}>After 10 failures</option>
            <option value={15}>After 15 failures</option>
            <option value={20}>After 20 failures</option>
          </select>
        </div>

        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6c7670] dark:text-[#98a39d]">
          <span>Active encryption</span>
          <span className="font-mono text-[#141917] dark:text-[#f4f2ec] tabular-nums">
            AES-256-GCM · PBKDF2 ({iterations.toLocaleString()})
          </span>
        </div>
      </div>

      <div className="bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] rounded-xl divide-y divide-[#eceae3] dark:divide-[#1c2521]">
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Offline Service Worker &amp; Sync</p>
            <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
              Intercepts requests for offline launch and queues encrypted cloud sync until online.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#515a55] dark:text-[#d0d6d2]">
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-[#1f9d6b]" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-[#c88a2e]" />
            )}
            <span>{isOnline ? 'Online' : 'Offline'}</span>
          </span>
        </div>

        <div className="px-5 py-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px]">
          <div className="space-y-0.5">
            <p className="text-[#6c7670] dark:text-[#98a39d]">Service Worker</p>
            <p className="font-medium text-[#141917] dark:text-[#f4f2ec]">
              {swStateLabel[swState]}
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[#6c7670] dark:text-[#98a39d]">Background Sync</p>
            <p className="font-medium text-[#141917] dark:text-[#f4f2ec]">
              {pendingSyncCount !== null
                ? `Queued (${pendingSyncCount} accounts)`
                : swCapabilities.backgroundSyncSupported
                  ? 'Supported · Idle'
                  : 'Online fallback ready'}
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[#6c7670] dark:text-[#98a39d]">Push &amp; Alerts</p>
            <p className="font-medium text-[#141917] dark:text-[#f4f2ec] capitalize">
              {swCapabilities.notificationPermission}
            </p>
          </div>
        </div>

        <div className="px-5 py-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {swState === 'update-ready' ? (
              <button
                type="button"
                onClick={() => void onApplyUpdate()}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] text-[#0a0d0c] text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reload to update</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleCheckUpdates()}
                disabled={checkingUpdate || swState === 'unsupported'}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#dedcd3] dark:border-[#26322d] hover:border-[#c88a2e] disabled:opacity-50 text-xs font-medium cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                <span>{checkingUpdate ? 'Checking…' : 'Check for updates'}</span>
              </button>
            )}

            {hasCloudAccount && pendingSyncCount !== null && isOnline && (
              <button
                type="button"
                onClick={() => void onFlushPendingSync()}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#c88a2e]/50 bg-[#c88a2e]/10 text-[#9c691c] dark:text-[#e3b05d] text-xs font-medium cursor-pointer"
              >
                <Wifi className="w-3.5 h-3.5" />
                <span>Sync queued changes</span>
              </button>
            )}

            {swCapabilities.notificationsSupported &&
              swCapabilities.notificationPermission !== 'granted' && (
                <button
                  type="button"
                  onClick={() => void handleEnableAlerts()}
                  disabled={notifBusy || swCapabilities.notificationPermission === 'denied'}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#dedcd3] dark:border-[#26322d] hover:border-[#c88a2e] disabled:opacity-50 text-xs font-medium cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>Enable notifications</span>
                </button>
              )}

            {swCapabilities.notificationPermission === 'granted' && (
              <button
                type="button"
                onClick={() => void handleTestAlert()}
                disabled={notifBusy}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#dedcd3] dark:border-[#26322d] hover:border-[#c88a2e] disabled:opacity-50 text-xs font-medium cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>Send test alert</span>
              </button>
            )}
          </div>

          {swNotice && (
            <p className="text-[11px] text-[#515a55] dark:text-[#a4aca7]">{swNotice}</p>
          )}
          <p className="text-[10px] text-[#6c7670] dark:text-[#848f88]">
            Cloud auth tokens and Firestore API traffic bypass Service Worker caching completely.
          </p>
        </div>
      </div>

      <form
        onSubmit={handlePasswordChange}
        className="bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] rounded-xl p-5 space-y-3.5"
      >
        <div className="pb-2.5 border-b border-[#eceae3] dark:border-[#1c2521]">
          <h3 className="text-sm font-semibold">Change Master Password</h3>
          <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
            Updates your master password while keeping your Emergency Recovery Key active.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="password"
            value={currentPw}
            onChange={(e) => setCurrentPw(e.target.value)}
            autoComplete="current-password"
            spellCheck={false}
            placeholder="Current password"
            className="h-10 px-3 text-xs sm:text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
          />
          <div>
            <input
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              autoComplete="new-password"
              spellCheck={false}
              placeholder="New password"
              className="w-full h-10 px-3 text-xs sm:text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
            />
            {newPw && (
              <p className="mt-1 text-[10px] text-[#6c7670] tabular-nums">
                {strength.label} · {strength.entropyBits} bits
              </p>
            )}
          </div>
          <input
            type="password"
            value={confirmPw}
            onChange={(e) => setConfirmPw(e.target.value)}
            autoComplete="new-password"
            spellCheck={false}
            placeholder="Confirm new"
            className="h-10 px-3 text-xs sm:text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
          />
        </div>

        {pwError && (
          <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-center gap-1.5" role="alert">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{pwError}</span>
          </p>
        )}
        {pwSuccess && (
          <p className="text-xs text-[#1f9d6b] flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{pwSuccess}</span>
          </p>
        )}

        <button
          type="submit"
          disabled={changingPw}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] disabled:opacity-50 text-[#0a0d0c] text-xs font-semibold cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span>{changingPw ? 'Updating...' : 'Update Master Password'}</span>
        </button>
      </form>

      <form
        onSubmit={handleWipeSubmit}
        className="bg-white dark:bg-[#111614] border border-red-500/30 rounded-xl p-5 space-y-3"
      >
        <div>
          <h3 className="text-sm font-semibold text-[#c94a4a] dark:text-red-400">
            Erase Local Vault
          </h3>
          <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d] mt-0.5">
            Permanently removes all encrypted data from this browser. Download a backup first.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={wipeConfirmText}
            onChange={(e) => {
              setWipeConfirmText(e.target.value);
              setWipeError(null);
            }}
            placeholder="Type DELETE"
            className="h-9 px-3 text-xs font-mono rounded-lg border border-red-500/40 bg-[#f5f4f0] dark:bg-[#0a0d0c]"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#c94a4a] hover:bg-red-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Erase Everything</span>
          </button>
        </div>
        {wipeError && <p className="text-xs text-[#c94a4a] dark:text-red-400">{wipeError}</p>}
      </form>
    </div>
  );
}
