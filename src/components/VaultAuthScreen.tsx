import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  Cloud,
  CloudDownload,
  Eye,
  EyeOff,
  KeyRound,
  LifeBuoy,
  Lock,
  LogOut,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  Upload,
} from 'lucide-react';
import {
  evaluatePasswordStrength,
  generateStrongPassphrase,
  getEnvelopeIterations,
  isValidRecoveryInput,
  parseBackupFileText,
  type RecoveryFormat,
} from '../lib/crypto';
import type { EncryptedVaultEnvelope, LockoutState } from '../types/vault';
import { GoogleSignInButton } from './GoogleSignInButton';
import { PWAInstallButton } from './PWAInstallButton';
import { VaultGuardian, type GuardianMood } from './VaultGuardian';

interface VaultAuthScreenProps {
  mode: 'setup' | 'unlock';
  envelope: EncryptedVaultEnvelope | null;
  lockout: LockoutState;
  wipeThreshold: number;
  theme: 'dark' | 'light';
  user: User | null;
  signingIn: boolean;
  authError: string | null;
  cloudChecking: boolean;
  cloudHasVault: boolean;
  cloudAccountCount: number | null;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onPullCloudVault: () => Promise<void>;
  onToggleTheme: () => void;
  onCreateVault: (password: string, ownerLabel: string, recoveryFormat: RecoveryFormat) => Promise<void>;
  onUnlockVault: (password: string) => Promise<void>;
  onRecoverVault: (
    recoveryKey: string,
    newPassword: string,
    rotateRecoveryKey: boolean,
    nextRecoveryFormat: RecoveryFormat
  ) => Promise<void>;
  onRestoreEnvelope: (envelope: EncryptedVaultEnvelope, password: string) => Promise<void>;
  onResetVault: () => void;
}

const STRENGTH_BAR_COLORS = [
  'bg-[#dedcd3] dark:bg-[#222d28]',
  'bg-[#c94a4a]',
  'bg-amber-500',
  'bg-[#c88a2e]',
  'bg-[#1f9d6b]',
];

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(1, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins > 0) {
    return `${mins}m ${secs.toString().padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

export function VaultAuthScreen({
  mode,
  envelope,
  lockout,
  wipeThreshold,
  theme,
  user,
  signingIn,
  authError,
  cloudChecking,
  cloudHasVault,
  cloudAccountCount,
  onSignInGoogle,
  onSignOutGoogle,
  onPullCloudVault,
  onToggleTheme,
  onCreateVault,
  onUnlockVault,
  onRecoverVault,
  onRestoreEnvelope,
  onResetVault,
}: VaultAuthScreenProps) {
  const [viewMode, setViewMode] = useState<'default' | 'resetOptions' | 'recover' | 'restore'>('default');
  const [ownerLabel, setOwnerLabel] = useState('Personal Vault');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupRecoveryFormat, setSetupRecoveryFormat] = useState<RecoveryFormat>('phrase12');
  const [showPassword, setShowPassword] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generatedNote, setGeneratedNote] = useState(false);

  const [recoveryKeyInput, setRecoveryKeyInput] = useState('');
  const [newPasswordAfterRecovery, setNewPasswordAfterRecovery] = useState('');
  const [confirmAfterRecovery, setConfirmAfterRecovery] = useState('');
  const [rotateKeyOnRecover, setRotateKeyOnRecover] = useState(true);
  const [nextRecoveryFormat, setNextRecoveryFormat] = useState<RecoveryFormat>('phrase12');

  const [pendingRestore, setPendingRestore] = useState<EncryptedVaultEnvelope | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [restoreFileName, setRestoreFileName] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [errorPulse, setErrorPulse] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!error) return;
    setErrorPulse(true);
    const id = window.setTimeout(() => setErrorPulse(false), 1100);
    return () => window.clearTimeout(id);
  }, [error]);

  const guardianMood: GuardianMood = errorPulse
    ? 'error'
    : submitting
      ? 'success'
      : passwordFocused
        ? showPassword
          ? 'peeking'
          : 'typing'
        : 'idle';

  function handleCardPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'mouse' || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    cardRef.current.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    cardRef.current.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }

  const lockoutRemainingMs =
    lockout.lockoutUntil && lockout.lockoutUntil > nowMs ? lockout.lockoutUntil - nowMs : 0;
  const isLockedOut = lockoutRemainingMs > 0;

  useEffect(() => {
    if (!lockout.lockoutUntil || lockout.lockoutUntil <= Date.now()) return;
    const interval = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, [lockout.lockoutUntil]);

  const strength = evaluatePasswordStrength(
    viewMode === 'recover' ? newPasswordAfterRecovery : password
  );

  const hasRecoverySupport = envelope?.version === 2;

  async function handleSetupSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!strength.meetsMinimum) {
      setError('Choose a stronger master password (at least 10 characters, Fair or stronger).');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!acknowledged) {
      setError('Please check the box to confirm before continuing.');
      return;
    }
    setSubmitting(true);
    try {
      await onCreateVault(password, ownerLabel.trim() || 'Personal Vault', setupRecoveryFormat);
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create vault.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUnlockSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isLockedOut || !password) return;
    setError(null);
    setSubmitting(true);
    try {
      await onUnlockVault(password);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect master password.');
      setNowMs(Date.now());
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecoverSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isValidRecoveryInput(recoveryKeyInput)) {
      setError('Enter a valid 12-word recovery phrase or 24-character secret code.');
      return;
    }
    if (!strength.meetsMinimum) {
      setError('Choose a stronger new password (at least 10 characters, Fair or stronger).');
      return;
    }
    if (newPasswordAfterRecovery !== confirmAfterRecovery) {
      setError('New passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await onRecoverVault(
        recoveryKeyInput,
        newPasswordAfterRecovery,
        rotateKeyOnRecover,
        nextRecoveryFormat
      );
      setRecoveryKeyInput('');
      setNewPasswordAfterRecovery('');
      setConfirmAfterRecovery('');
      setViewMode('default');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Invalid recovery key or unable to unlock vault.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRestoreFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackupFileText(text);
      setPendingRestore(parsed);
      setRestoreFileName(file.name);
      setRestorePassword('');
      setViewMode('restore');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read backup file.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleRestoreSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingRestore || !restorePassword) return;
    setError(null);
    setSubmitting(true);
    try {
      await onRestoreEnvelope(pendingRestore, restorePassword);
      setPendingRestore(null);
      setRestorePassword('');
      setViewMode('default');
    } catch {
      setError('Wrong password or tampered backup file.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleGeneratePassphrase() {
    const generated = generateStrongPassphrase();
    setPassword(generated);
    setConfirmPassword(generated);
    setShowPassword(true);
    setGeneratedNote(true);
    setError(null);
  }

  const attemptsRemainingBeforeWipe =
    wipeThreshold > 0 ? Math.max(0, wipeThreshold - lockout.failedAttempts) : 0;

  return (
    <div className="min-h-screen bg-[#f5f4f0] dark:bg-[#0a0d0c] text-[#141917] dark:text-[#f4f2ec] vault-grid-texture flex flex-col">
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#111614] dark:bg-[#171e1b] border border-[#c88a2e]/60 text-[#d99b38] flex items-center justify-center">
            <ShieldCheck className="w-4 h-4" strokeWidth={2.2} />
          </div>
          <span className="text-sm font-semibold tracking-tight">CipherVault</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onToggleTheme}
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#dedcd3] dark:border-[#222d28] bg-white dark:bg-[#111614] text-[#515a55] dark:text-[#d0d6d2] hover:border-[#c88a2e] transition-colors cursor-pointer"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-6 sm:py-10">
        <div className="w-full max-w-3xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          <div className="lg:col-span-5 space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#b57b24] dark:text-[#d99b38]">
                Personal offline vault
              </p>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight leading-snug text-balance">
                {mode === 'setup'
                  ? 'Keep your 2FA codes locked behind your own key.'
                  : 'Your vault is encrypted and locked.'}
              </h1>
              <p className="text-xs sm:text-sm leading-relaxed text-[#515a55] dark:text-[#a4aca7]">
                {mode === 'setup'
                  ? 'Along with your master password, choose a 12-word recovery phrase or a 24-character secret code so you can reset your password anytime without losing codes.'
                  : 'Enter your master password to unlock. Forgot it? Use your 12-word recovery phrase, secret code, backup file, or cloud sync to recover access.'}
              </p>
            </div>

            <div className="border-t border-[#dedcd3] dark:border-[#222d28] pt-4 space-y-2 text-[11px] text-[#515a55] dark:text-[#a4aca7]">
              <div className="flex items-center justify-between gap-2">
                <span>Cipher</span>
                <span className="font-mono text-[#141917] dark:text-[#f4f2ec]">AES-256-GCM</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>Key derivation</span>
                <span className="font-mono text-[#141917] dark:text-[#f4f2ec] tabular-nums">
                  PBKDF2 · {getEnvelopeIterations(envelope).toLocaleString()}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>Password recovery</span>
                <span className="text-[#141917] dark:text-[#f4f2ec]">Emergency Recovery Key</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 panel-rise">
            <div
              ref={cardRef}
              onPointerMove={handleCardPointerMove}
              className="spotlight-surface bg-white/95 dark:bg-[#111614]/95 backdrop-blur-sm border border-[#dedcd3] dark:border-[#222d28] hover:border-[#c88a2e]/45 rounded-2xl p-6 sm:p-7 shadow-[0_20px_60px_-24px_rgba(0,0,0,0.45)] space-y-5 transition-colors duration-200"
            >
              <div className="flex flex-col items-center text-center gap-1.5">
                <VaultGuardian mood={guardianMood} />
                <p className="text-[11px] font-medium text-[#6c7670] dark:text-[#98a39d] min-h-[16px] transition-colors">
                  {guardianMood === 'typing'
                    ? 'Eyes covered while you type'
                    : guardianMood === 'peeking'
                      ? 'Peeking — keep your screen private'
                      : guardianMood === 'error'
                        ? 'Check your entry and try again'
                        : guardianMood === 'success'
                          ? 'Decrypting locally...'
                          : 'Zero-knowledge local encryption'}
                </p>
              </div>

              {viewMode === 'restore' && pendingRestore ? (
                <form onSubmit={handleRestoreSubmit} className="space-y-4">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingRestore(null);
                      setRestorePassword('');
                      setError(null);
                      setViewMode('default');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs text-[#515a55] dark:text-[#a4aca7] hover:text-[#141917] dark:hover:text-[#f4f2ec] cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back</span>
                  </button>

                  <div className="space-y-0.5">
                    <h2 className="text-base font-semibold">Restore Backup File</h2>
                    <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d] truncate">
                      {restoreFileName}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="restore-pw"
                      className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]"
                    >
                      Backup password
                    </label>
                    <div className="relative">
                      <input
                        id="restore-pw"
                        type={showPassword ? 'text' : 'password'}
                        value={restorePassword}
                        onChange={(e) => setRestorePassword(e.target.value)}
                        onFocus={() => setPasswordFocused(true)}
                        onBlur={() => setPasswordFocused(false)}
                        autoComplete="current-password"
                        autoFocus
                        spellCheck={false}
                        placeholder="Enter backup password"
                        className="w-full h-11 pl-3.5 pr-11 text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-[#6c7670] cursor-pointer"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {error && (
                    <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-start gap-1.5" role="alert">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !restorePassword}
                    className="w-full h-11 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] disabled:opacity-50 text-[#0a0d0c] text-sm font-semibold transition-colors cursor-pointer"
                  >
                    {submitting ? 'Decrypting...' : 'Unlock & Restore'}
                  </button>
                </form>
              ) : viewMode === 'resetOptions' && mode === 'unlock' ? (
                <div className="space-y-4">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setConfirmResetOpen(false);
                      setViewMode('default');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs text-[#515a55] dark:text-[#a4aca7] hover:text-[#141917] dark:hover:text-[#f4f2ec] cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to unlock</span>
                  </button>

                  <div className="space-y-1">
                    <h2 className="text-base font-semibold">Reset & Recovery Options</h2>
                    <p className="text-xs text-[#515a55] dark:text-[#a4aca7]">
                      Choose how to recover your vault. Deleting everything is only the last resort.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    {hasRecoverySupport && (
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setViewMode('recover');
                        }}
                        className="w-full p-3.5 rounded-xl border border-[#c88a2e]/50 bg-[#c88a2e]/8 hover:bg-[#c88a2e]/14 text-left flex items-start gap-3 transition-colors cursor-pointer"
                      >
                        <div className="w-8 h-8 rounded-lg bg-[#c88a2e]/20 text-[#b57b24] dark:text-[#d99b38] flex items-center justify-center shrink-0 mt-0.5">
                          <LifeBuoy className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-semibold text-[#141917] dark:text-[#f4f2ec]">
                            Use 12-word phrase or Secret code
                          </p>
                          <p className="text-[11px] text-[#515a55] dark:text-[#a4aca7] mt-0.5">
                            Recommended — set a new master password while keeping all your 2FA codes.
                          </p>
                        </div>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full p-3.5 rounded-xl border border-[#dedcd3] dark:border-[#222d28] bg-[#f5f4f0]/60 dark:bg-[#0d1110] hover:border-[#c88a2e]/50 text-left flex items-start gap-3 transition-colors cursor-pointer"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#eceae3] dark:bg-[#171e1b] text-[#515a55] dark:text-[#d0d6d2] flex items-center justify-center shrink-0 mt-0.5">
                        <Upload className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-[#141917] dark:text-[#f4f2ec]">
                          Restore from .cvault backup file
                        </p>
                        <p className="text-[11px] text-[#515a55] dark:text-[#a4aca7] mt-0.5">
                          Recover using an encrypted backup file saved on your device.
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (user && cloudHasVault) {
                          void onPullCloudVault();
                          setViewMode('default');
                        } else if (!user) {
                          void onSignInGoogle();
                        }
                      }}
                      disabled={Boolean(user && !cloudHasVault)}
                      className="w-full p-3.5 rounded-xl border border-[#dedcd3] dark:border-[#222d28] bg-[#f5f4f0]/60 dark:bg-[#0d1110] hover:border-[#c88a2e]/50 disabled:opacity-55 text-left flex items-start gap-3 transition-colors cursor-pointer"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#eceae3] dark:bg-[#171e1b] text-[#515a55] dark:text-[#d0d6d2] flex items-center justify-center shrink-0 mt-0.5">
                        <CloudDownload className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-[#141917] dark:text-[#f4f2ec]">
                          {!user
                            ? 'Sign in with Google to check Cloud Sync'
                            : cloudHasVault
                              ? `Load Cloud Vault${cloudAccountCount !== null ? ` (${cloudAccountCount} codes)` : ''}`
                              : 'No Cloud Vault found on this Google account'}
                        </p>
                        <p className="text-[11px] text-[#515a55] dark:text-[#a4aca7] mt-0.5">
                          Restore the latest encrypted copy synced with your Google account.
                        </p>
                      </div>
                    </button>
                  </div>

                  <div className="pt-3 border-t border-[#eceae3] dark:border-[#1c2521]">
                    {!confirmResetOpen ? (
                      <button
                        type="button"
                        onClick={() => setConfirmResetOpen(true)}
                        className="w-full h-9 rounded-lg border border-red-500/25 text-xs font-medium text-[#c94a4a] dark:text-red-400 hover:bg-red-500/10 cursor-pointer transition-colors"
                      >
                        Last resort: Erase local vault & start fresh
                      </button>
                    ) : (
                      <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 space-y-2.5 text-xs">
                        <p className="font-medium text-[#c94a4a] dark:text-red-300">
                          Are you sure? This permanently erases all local 2FA codes on this device unless you have a recovery phrase, backup file, or cloud copy.
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmResetOpen(false);
                              setViewMode('default');
                              onResetVault();
                            }}
                            className="h-8 px-3 rounded-lg bg-[#c94a4a] text-white font-semibold cursor-pointer"
                          >
                            Yes, erase local vault
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmResetOpen(false)}
                            className="h-8 px-3 rounded-lg border border-[#dedcd3] dark:border-[#26322d] text-[#515a55] dark:text-[#d0d6d2] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : viewMode === 'recover' && mode === 'unlock' ? (
                <form onSubmit={handleRecoverSubmit} className="space-y-4">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setViewMode('resetOptions');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs text-[#515a55] dark:text-[#a4aca7] hover:text-[#141917] dark:hover:text-[#f4f2ec] cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to recovery options</span>
                  </button>

                  <div className="space-y-1">
                    <h2 className="text-base font-semibold">Reset Password Safely</h2>
                    <p className="text-xs text-[#515a55] dark:text-[#a4aca7]">
                      Enter your 12-word recovery phrase <strong>or</strong> 24-character secret code and pick a new master password. All saved 2FA codes stay intact.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="recovery-key-input"
                      className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]"
                    >
                      12-word recovery phrase or secret code
                    </label>
                    <textarea
                      id="recovery-key-input"
                      value={recoveryKeyInput}
                      onChange={(e) => setRecoveryKeyInput(e.target.value)}
                      rows={2}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Enter 12 words separated by spaces, or XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                      className="w-full p-3 text-xs sm:text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="recover-new-pw"
                        className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]"
                      >
                        New master password
                      </label>
                      <input
                        id="recover-new-pw"
                        type={showPassword ? 'text' : 'password'}
                        value={newPasswordAfterRecovery}
                        onChange={(e) => setNewPasswordAfterRecovery(e.target.value)}
                        onFocus={() => setPasswordFocused(true)}
                        onBlur={() => setPasswordFocused(false)}
                        autoComplete="new-password"
                        spellCheck={false}
                        placeholder="At least 12 characters"
                        className="w-full h-10 px-3 text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="recover-confirm-pw"
                        className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]"
                      >
                        Confirm new password
                      </label>
                      <input
                        id="recover-confirm-pw"
                        type={showPassword ? 'text' : 'password'}
                        value={confirmAfterRecovery}
                        onChange={(e) => setConfirmAfterRecovery(e.target.value)}
                        onFocus={() => setPasswordFocused(true)}
                        onBlur={() => setPasswordFocused(false)}
                        autoComplete="new-password"
                        spellCheck={false}
                        placeholder="Re-enter password"
                        className="w-full h-10 px-3 text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
                      />
                    </div>
                  </div>

                  {newPasswordAfterRecovery && (
                    <div className="space-y-1">
                      <div className="grid grid-cols-4 gap-1" aria-hidden="true">
                        {[1, 2, 3, 4].map((step) => (
                          <div
                            key={step}
                            className={`h-1.5 rounded-full ${
                              strength.score >= step
                                ? STRENGTH_BAR_COLORS[strength.score]
                                : 'bg-[#dedcd3] dark:bg-[#222d28]'
                            }`}
                          />
                        ))}
                      </div>
                      <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d] flex justify-between">
                        <span>{strength.label}</span>
                        <span className="font-mono tabular-nums">{strength.entropyBits} bits</span>
                      </p>
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="flex items-start gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rotateKeyOnRecover}
                        onChange={(e) => setRotateKeyOnRecover(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-[#c88a2e]"
                      />
                      <span className="text-xs text-[#515a55] dark:text-[#a4aca7]">
                        Generate a fresh recovery kit after resetting (recommended).
                      </span>
                    </label>
                    {rotateKeyOnRecover && (
                      <div className="grid grid-cols-2 gap-1.5 pl-6">
                        <button
                          type="button"
                          onClick={() => setNextRecoveryFormat('phrase12')}
                          className={`h-8 rounded-lg text-[11px] font-medium border cursor-pointer ${
                            nextRecoveryFormat === 'phrase12'
                              ? 'border-[#c88a2e] bg-[#c88a2e]/15 text-[#9c691c] dark:text-[#e3b05d]'
                              : 'border-[#dedcd3] dark:border-[#26322d] text-[#6c7670]'
                          }`}
                        >
                          12-word phrase
                        </button>
                        <button
                          type="button"
                          onClick={() => setNextRecoveryFormat('code24')}
                          className={`h-8 rounded-lg text-[11px] font-medium border cursor-pointer ${
                            nextRecoveryFormat === 'code24'
                              ? 'border-[#c88a2e] bg-[#c88a2e]/15 text-[#9c691c] dark:text-[#e3b05d]'
                              : 'border-[#dedcd3] dark:border-[#26322d] text-[#6c7670]'
                          }`}
                        >
                          Secret code
                        </button>
                      </div>
                    )}
                  </div>

                  {error && (
                    <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-start gap-1.5" role="alert">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] disabled:opacity-50 text-[#0a0d0c] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <LifeBuoy className="w-4 h-4" />
                    <span>{submitting ? 'Recovering vault...' : 'Reset Password & Unlock'}</span>
                  </button>
                </form>
              ) : mode === 'setup' ? (
                <form onSubmit={handleSetupSubmit} className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold">Create New Vault</h2>
                      <p className="text-xs text-[#6c7670] dark:text-[#98a39d]">
                        Set a strong master password; you will receive a Recovery Key next.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleGeneratePassphrase}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#b57b24] dark:text-[#d99b38] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Suggest</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="vault-label"
                      className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]"
                    >
                      Vault name
                    </label>
                    <input
                      id="vault-label"
                      type="text"
                      value={ownerLabel}
                      onChange={(e) => setOwnerLabel(e.target.value)}
                      maxLength={48}
                      placeholder="Personal Vault"
                      className="w-full h-10 px-3 text-sm rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="setup-password"
                      className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]"
                    >
                      Master password
                    </label>
                    <div className="relative">
                      <input
                        id="setup-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setGeneratedNote(false);
                        }}
                        onFocus={() => setPasswordFocused(true)}
                        onBlur={() => setPasswordFocused(false)}
                        autoComplete="new-password"
                        spellCheck={false}
                        placeholder="At least 12 characters"
                        className="w-full h-10 pl-3 pr-10 text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-[#6c7670] cursor-pointer"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    <div className="space-y-1 pt-0.5">
                      <div className="grid grid-cols-4 gap-1" aria-hidden="true">
                        {[1, 2, 3, 4].map((step) => (
                          <div
                            key={step}
                            className={`h-1.5 rounded-full transition-colors ${
                              strength.score >= step
                                ? STRENGTH_BAR_COLORS[strength.score]
                                : 'bg-[#dedcd3] dark:bg-[#222d28]'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#515a55] dark:text-[#a4aca7]">{strength.label}</span>
                        {password && (
                          <span className="font-mono text-[#6c7670] tabular-nums">
                            {strength.entropyBits} bits
                          </span>
                        )}
                      </div>
                      {generatedNote && (
                        <p className="text-[11px] text-[#b57b24] dark:text-[#d99b38]">
                          Write this passphrase down somewhere safe offline.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="setup-confirm"
                      className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]"
                    >
                      Confirm master password
                    </label>
                    <input
                      id="setup-confirm"
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      onFocus={() => setPasswordFocused(true)}
                      onBlur={() => setPasswordFocused(false)}
                      autoComplete="new-password"
                      spellCheck={false}
                      placeholder="Re-enter password"
                      className="w-full h-10 px-3 text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]">
                      Recovery backup format
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSetupRecoveryFormat('phrase12')}
                        className={`h-9 px-2.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                          setupRecoveryFormat === 'phrase12'
                            ? 'border-[#c88a2e] bg-[#c88a2e]/15 text-[#9c691c] dark:text-[#e3b05d]'
                            : 'border-[#dedcd3] dark:border-[#26322d] text-[#6c7670]'
                        }`}
                      >
                        12-word phrase
                      </button>
                      <button
                        type="button"
                        onClick={() => setSetupRecoveryFormat('code24')}
                        className={`h-9 px-2.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                          setupRecoveryFormat === 'code24'
                            ? 'border-[#c88a2e] bg-[#c88a2e]/15 text-[#9c691c] dark:text-[#e3b05d]'
                            : 'border-[#dedcd3] dark:border-[#26322d] text-[#6c7670]'
                        }`}
                      >
                        24-char secret code
                      </button>
                    </div>
                  </div>

                  <label className="flex items-start gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={acknowledged}
                      onChange={(e) => setAcknowledged(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#c88a2e]"
                    />
                    <span className="text-[11px] leading-relaxed text-[#515a55] dark:text-[#a4aca7]">
                      I will save the {setupRecoveryFormat === 'phrase12' ? '12-word recovery phrase' : 'secret recovery code'} shown next so I can reset my password without losing my codes.
                    </span>
                  </label>

                  {error && (
                    <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-start gap-1.5" role="alert">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] disabled:opacity-50 text-[#0a0d0c] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    <span>{submitting ? 'Encrypting vault...' : 'Create Encrypted Vault'}</span>
                  </button>

                  <div className="pt-3 border-t border-[#eceae3] dark:border-[#1c2521] flex items-center justify-between gap-3">
                    <span className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
                      Already have a backup file?
                    </span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#141917] dark:text-[#f4f2ec] hover:text-[#b57b24] dark:hover:text-[#d99b38] cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Restore backup</span>
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleUnlockSubmit} className="space-y-4">
                  <div className="space-y-0.5">
                    <h2 className="text-base font-semibold">Unlock Vault</h2>
                    <p className="text-xs text-[#6c7670] dark:text-[#98a39d]">
                      Enter your master password to decrypt your codes locally.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="unlock-password"
                      className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]"
                    >
                      Master password
                    </label>
                    <div className="relative">
                      <input
                        id="unlock-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onFocus={() => setPasswordFocused(true)}
                        onBlur={() => setPasswordFocused(false)}
                        autoComplete="current-password"
                        autoFocus
                        disabled={isLockedOut}
                        spellCheck={false}
                        placeholder="Enter master password"
                        className="w-full h-11 pl-3.5 pr-11 text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88] disabled:opacity-50"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-[#6c7670] cursor-pointer"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {isLockedOut && (
                    <div
                      className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2"
                      role="alert"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-medium">Too many failed attempts</p>
                        <p className="tabular-nums">
                          Try again in {formatCountdown(lockoutRemainingMs)}.
                        </p>
                      </div>
                    </div>
                  )}

                  {error && !isLockedOut && (
                    <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-start gap-1.5" role="alert">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        {error}
                        {wipeThreshold > 0 && attemptsRemainingBeforeWipe > 0
                          ? ` (${attemptsRemainingBeforeWipe} attempts left before auto-wipe.)`
                          : ''}
                      </span>
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || isLockedOut || !password}
                    className="w-full h-11 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] disabled:opacity-50 text-[#0a0d0c] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{submitting ? 'Decrypting...' : 'Unlock Vault'}</span>
                  </button>

                  {hasRecoverySupport && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setViewMode('recover');
                      }}
                      className="w-full h-9 rounded-lg border border-[#dedcd3] dark:border-[#222d28] text-xs font-medium text-[#b57b24] dark:text-[#d99b38] hover:bg-[#c88a2e]/10 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <LifeBuoy className="w-3.5 h-3.5" />
                      <span>Forgot password? Use Phrase or Code</span>
                    </button>
                  )}

                  <div className="pt-3 border-t border-[#eceae3] dark:border-[#1c2521] flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 text-xs text-[#515a55] dark:text-[#a4aca7] hover:text-[#b57b24] dark:hover:text-[#d99b38] cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Restore backup</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setConfirmResetOpen(false);
                        setViewMode('resetOptions');
                      }}
                      className="text-xs font-medium text-[#b57b24] dark:text-[#d99b38] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Reset / Recover vault
                    </button>
                  </div>
                </form>
              )}

              {viewMode === 'default' && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center gap-3" aria-hidden="true">
                    <div className="h-px flex-1 bg-[#eceae3] dark:bg-[#1e2723]" />
                    <span className="text-[11px] uppercase tracking-wider text-[#848f88]">or</span>
                    <div className="h-px flex-1 bg-[#eceae3] dark:bg-[#1e2723]" />
                  </div>

                  {!user ? (
                    <GoogleSignInButton
                      onClick={() => void onSignInGoogle()}
                      loading={signingIn}
                      className="w-full h-10"
                      label="Continue with Google (Cloud Sync)"
                    />
                  ) : (
                    <div className="px-3 py-2 rounded-lg border border-[#dedcd3] dark:border-[#222d28] bg-[#f5f4f0]/70 dark:bg-[#0c100f] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Cloud className="w-4 h-4 text-[#b57b24] dark:text-[#d99b38] shrink-0" />
                        <span className="truncate text-[#515a55] dark:text-[#d0d6d2]">
                          {user.email}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {cloudChecking ? (
                          <span className="text-[11px] text-[#6c7670]">Checking...</span>
                        ) : cloudHasVault ? (
                          <button
                            type="button"
                            onClick={() => void onPullCloudVault()}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#b57b24] dark:text-[#d99b38] hover:underline cursor-pointer"
                          >
                            <CloudDownload className="w-3.5 h-3.5" />
                            <span>
                              Load cloud{cloudAccountCount !== null ? ` (${cloudAccountCount})` : ''}
                            </span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => void onSignOutGoogle()}
                          className="p-1 text-[#6c7670] hover:text-[#c94a4a] cursor-pointer"
                          aria-label="Sign out"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {authError && (
                    <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-center justify-center gap-1.5" role="alert">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{authError}</span>
                    </p>
                  )}
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept=".cvault,.json,application/json"
                onChange={handleRestoreFileChange}
                className="hidden"
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
