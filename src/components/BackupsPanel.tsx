import { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  Eye,
  EyeOff,
  LifeBuoy,
  LogOut,
  RefreshCw,
  Upload,
} from 'lucide-react';
import {
  createEncryptedBackupEnvelope,
  evaluatePasswordStrength,
  KDF_ITERATIONS,
  parseBackupFileText,
  unlockEncryptedEnvelope,
  type RecoveryFormat,
} from '../lib/crypto';
import type { EncryptedVaultEnvelope, TotpAccount, VaultPayload } from '../types/vault';
import { GoogleSignInButton } from './GoogleSignInButton';

export type CloudSyncState = 'idle' | 'checking' | 'syncing' | 'synced' | 'error';

interface BackupsPanelProps {
  payload: VaultPayload;
  user: User | null;
  signingIn: boolean;
  authError: string | null;
  cloudSyncState: CloudSyncState;
  cloudLastSyncAt: string | null;
  cloudAccountCount: number | null;
  cloudError: string | null;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onPushCloud: () => Promise<void>;
  onPullCloud: () => Promise<void>;
  onRecordBackup: () => Promise<void>;
  onMergeAccounts: (incoming: TotpAccount[]) => Promise<{ added: number; skipped: number }>;
  onReplaceVault: (envelope: EncryptedVaultEnvelope, password: string) => Promise<void>;
  onRegenerateRecoveryKey: (currentPassword: string, format: RecoveryFormat) => Promise<void>;
}

export function BackupsPanel({
  payload,
  user,
  signingIn,
  authError,
  cloudSyncState,
  cloudLastSyncAt,
  cloudAccountCount,
  cloudError,
  onSignInGoogle,
  onSignOutGoogle,
  onPushCloud,
  onPullCloud,
  onRecordBackup,
  onMergeAccounts,
  onReplaceVault,
  onRegenerateRecoveryKey,
}: BackupsPanelProps) {
  const [backupPassword, setBackupPassword] = useState('');
  const [backupConfirm, setBackupConfirm] = useState('');
  const [showBackupPassword, setShowBackupPassword] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [regenPw, setRegenPw] = useState('');
  const [regenFormat, setRegenFormat] = useState<RecoveryFormat>('phrase12');
  const [regenerating, setRegenerating] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);

  const [pendingImport, setPendingImport] = useState<EncryptedVaultEnvelope | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [importPassword, setImportPassword] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const strength = evaluatePasswordStrength(backupPassword);

  async function handleExport(e: React.FormEvent) {
    e.preventDefault();
    setExportError(null);
    setExportMessage(null);
    if (!strength.meetsMinimum) {
      setExportError('Choose a backup password of at least 10 characters with Fair strength or better.');
      return;
    }
    if (backupPassword !== backupConfirm) {
      setExportError('Backup passwords do not match.');
      return;
    }
    setExporting(true);
    try {
      const envelope = await createEncryptedBackupEnvelope(payload, backupPassword, KDF_ITERATIONS);
      const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ciphervault-backup-${stamp}.cvault`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setBackupPassword('');
      setBackupConfirm('');
      await onRecordBackup();
      setExportMessage('Encrypted backup downloaded. Store it somewhere safe offline.');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Unable to create backup.');
    } finally {
      setExporting(false);
    }
  }

  async function handleRegenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!regenPw) return;
    setRegenError(null);
    setRegenerating(true);
    try {
      await onRegenerateRecoveryKey(regenPw, regenFormat);
      setRegenPw('');
    } catch {
      setRegenError('Current master password is incorrect.');
    } finally {
      setRegenerating(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    setImportError(null);
    setImportMessage(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackupFileText(text);
      setPendingImport(parsed);
      setImportFileName(file.name);
      setImportPassword('');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not read backup file.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleImportSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingImport || !importPassword) return;
    setImportError(null);
    setImportMessage(null);
    setImporting(true);
    try {
      if (importMode === 'replace') {
        await onReplaceVault(pendingImport, importPassword);
        setImportMessage('Vault replaced with the decrypted backup.');
      } else {
        const { payload: decoded } = await unlockEncryptedEnvelope(pendingImport, importPassword);
        const result = await onMergeAccounts(decoded.accounts);
        setImportMessage(
          `Merged ${result.added} new account${result.added === 1 ? '' : 's'}${
            result.skipped > 0 ? ` (${result.skipped} duplicate${result.skipped === 1 ? '' : 's'} skipped)` : ''
          }.`
        );
      }
      setPendingImport(null);
      setImportPassword('');
    } catch {
      setImportError('Wrong password or tampered backup file.');
    } finally {
      setImporting(false);
    }
  }

  const lastBackupText = payload.lastBackupAt
    ? new Date(payload.lastBackupAt).toLocaleString()
    : 'Never backed up yet';

  const recoveryCreatedText = payload.recoveryKeyCreatedAt
    ? new Date(payload.recoveryKeyCreatedAt).toLocaleDateString()
    : 'Active';

  return (
    <div className="max-w-3xl space-y-5">
      <div className="space-y-1">
        <h2 className="text-lg sm:text-xl font-semibold tracking-tight">
          Backup & Emergency Recovery
        </h2>
        <p className="text-xs sm:text-sm text-[#515a55] dark:text-[#a4aca7]">
          Stay protected if you ever forget your master password, lose your device, or switch phones.
        </p>
      </div>

      <div className="bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] rounded-xl p-5 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#c88a2e]/15 text-[#b57b24] dark:text-[#d99b38] flex items-center justify-center shrink-0">
              <Cloud className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold">Cloud Sync (Google Account)</h3>
              <p className="text-xs text-[#515a55] dark:text-[#a4aca7] mt-0.5">
                {user
                  ? `Signed in as ${user.email ?? 'Google user'}. Only your AES-256-GCM encrypted vault is uploaded — never plaintext keys.`
                  : 'Sign in with Google to sync your encrypted vault across PC and mobile. Google and our database can never read your 2FA codes.'}
              </p>
            </div>
          </div>

          {user && (
            <button
              type="button"
              onClick={() => void onSignOutGoogle()}
              className="h-8 px-2.5 rounded-lg border border-[#dedcd3] dark:border-[#26322d] text-xs font-medium text-[#515a55] dark:text-[#a4aca7] hover:text-[#c94a4a] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          )}
        </div>

        {!user ? (
          <GoogleSignInButton onClick={() => void onSignInGoogle()} loading={signingIn} />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#6c7670] dark:text-[#98a39d] tabular-nums">
              <span>
                Status:{' '}
                <strong className="font-medium text-[#141917] dark:text-[#f4f2ec]">
                  {cloudSyncState === 'syncing'
                    ? 'Syncing...'
                    : cloudSyncState === 'checking'
                      ? 'Checking cloud...'
                      : cloudSyncState === 'synced'
                        ? 'Synced'
                        : cloudSyncState === 'error'
                          ? 'Sync error'
                          : 'Connected'}
                </strong>
              </span>
              {cloudLastSyncAt && (
                <span>Last cloud update: {new Date(cloudLastSyncAt).toLocaleString()}</span>
              )}
              {cloudAccountCount !== null && (
                <span>Cloud accounts: {cloudAccountCount}</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={cloudSyncState === 'syncing' || cloudSyncState === 'checking'}
                onClick={() => void onPushCloud()}
                className="h-9 px-3.5 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] disabled:opacity-50 text-[#0a0d0c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                <span>Sync to Cloud</span>
              </button>
              <button
                type="button"
                disabled={cloudSyncState === 'syncing' || cloudSyncState === 'checking' || cloudAccountCount === null}
                onClick={() => void onPullCloud()}
                className="h-9 px-3.5 rounded-lg border border-[#dedcd3] dark:border-[#26322d] hover:border-[#c88a2e] disabled:opacity-45 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CloudDownload className="w-3.5 h-3.5" />
                <span>Pull Cloud Vault</span>
              </button>
            </div>
          </div>
        )}

        {(authError || cloudError) && (
          <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-center gap-1.5" role="alert">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{authError || cloudError}</span>
          </p>
        )}
      </div>

      <form
        onSubmit={handleRegenerate}
        className="bg-white dark:bg-[#111614] border border-[#c88a2e]/40 rounded-xl p-5 space-y-3.5"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#c88a2e]/15 text-[#b57b24] dark:text-[#d99b38] flex items-center justify-center shrink-0">
              <LifeBuoy className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold">Emergency Recovery Phrase / Code</h3>
              <p className="text-xs text-[#515a55] dark:text-[#a4aca7] mt-0.5">
                Lost your old phrase or secret code? Enter your current password to create a new 12-word phrase or 24-character code.
              </p>
            </div>
          </div>
          <span className="text-[11px] text-[#6c7670] dark:text-[#98a39d] tabular-nums">
            Created: {recoveryCreatedText}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 max-w-xs">
          <button
            type="button"
            onClick={() => setRegenFormat('phrase12')}
            className={`h-8 rounded-lg text-xs font-medium border cursor-pointer ${
              regenFormat === 'phrase12'
                ? 'border-[#c88a2e] bg-[#c88a2e]/15 text-[#9c691c] dark:text-[#e3b05d]'
                : 'border-[#dedcd3] dark:border-[#26322d] text-[#6c7670]'
            }`}
          >
            12-word phrase
          </button>
          <button
            type="button"
            onClick={() => setRegenFormat('code24')}
            className={`h-8 rounded-lg text-xs font-medium border cursor-pointer ${
              regenFormat === 'code24'
                ? 'border-[#c88a2e] bg-[#c88a2e]/15 text-[#9c691c] dark:text-[#e3b05d]'
                : 'border-[#dedcd3] dark:border-[#26322d] text-[#6c7670]'
            }`}
          >
            24-char secret code
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="password"
            value={regenPw}
            onChange={(e) => setRegenPw(e.target.value)}
            autoComplete="current-password"
            spellCheck={false}
            placeholder="Enter current master password"
            className="flex-1 h-10 px-3 text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
          />
          <button
            type="submit"
            disabled={regenerating || !regenPw}
            className="h-10 px-4 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] disabled:opacity-45 text-[#0a0d0c] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{regenerating ? 'Generating...' : 'Generate New Kit'}</span>
          </button>
        </div>

        {regenError && (
          <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-center gap-1.5" role="alert">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{regenError}</span>
          </p>
        )}
      </form>

      <div className="bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[#eceae3] dark:border-[#1c2521]">
          <div>
            <h3 className="text-sm font-semibold">Download Encrypted Backup</h3>
            <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d] mt-0.5">
              {payload.accounts.length} account{payload.accounts.length === 1 ? '' : 's'} · AES-256-GCM (<span className="font-mono">.cvault</span>)
            </p>
          </div>
          <span className="text-[11px] text-[#6c7670] dark:text-[#98a39d] tabular-nums">
            Last backup: {lastBackupText}
          </span>
        </div>

        <form onSubmit={handleExport} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="backup-pw" className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]">
                Backup encryption password
              </label>
              <div className="relative">
                <input
                  id="backup-pw"
                  type={showBackupPassword ? 'text' : 'password'}
                  value={backupPassword}
                  onChange={(e) => setBackupPassword(e.target.value)}
                  autoComplete="new-password"
                  spellCheck={false}
                  placeholder="At least 10 characters"
                  className="w-full h-10 pl-3 pr-10 text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
                />
                <button
                  type="button"
                  onClick={() => setShowBackupPassword((v) => !v)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-[#6c7670] cursor-pointer"
                  aria-label={showBackupPassword ? 'Hide password' : 'Show password'}
                >
                  {showBackupPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {backupPassword && (
                <p className="text-[11px] text-[#6c7670] tabular-nums">
                  {strength.label} · {strength.entropyBits} bits
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label htmlFor="backup-pw-confirm" className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]">
                Confirm backup password
              </label>
              <input
                id="backup-pw-confirm"
                type={showBackupPassword ? 'text' : 'password'}
                value={backupConfirm}
                onChange={(e) => setBackupConfirm(e.target.value)}
                autoComplete="new-password"
                spellCheck={false}
                placeholder="Re-enter password"
                className="w-full h-10 px-3 text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
              />
            </div>
          </div>

          {exportError && (
            <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-center gap-1.5" role="alert">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{exportError}</span>
            </p>
          )}
          {exportMessage && (
            <p className="text-xs text-[#1f9d6b] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{exportMessage}</span>
            </p>
          )}

          <button
            type="submit"
            disabled={exporting}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#141917] dark:bg-[#f4f2ec] text-white dark:text-[#0a0d0c] hover:opacity-90 disabled:opacity-50 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>{exporting ? 'Encrypting...' : 'Download Backup File'}</span>
          </button>
        </form>
      </div>

      <div className="bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] rounded-xl p-5 space-y-3.5">
        <div className="pb-3 border-b border-[#eceae3] dark:border-[#1c2521]">
          <h3 className="text-sm font-semibold">Restore / Import Backup File</h3>
          <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d] mt-0.5">
            Restore a saved <span className="font-mono">.cvault</span> file locally inside your browser.
          </p>
        </div>

        {!pendingImport ? (
          <div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-[#dedcd3] dark:border-[#26322d] hover:border-[#c88a2e] text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              <span>Choose Backup File</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".cvault,.json,application/json"
              onChange={handleFileSelect}
              className="hidden"
            />
          </div>
        ) : (
          <form onSubmit={handleImportSubmit} className="space-y-3">
            <p className="text-xs text-[#515a55] dark:text-[#a4aca7]">
              File: <span className="font-mono text-[#141917] dark:text-[#f4f2ec]">{importFileName}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setImportMode('merge')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                  importMode === 'merge'
                    ? 'border-[#c88a2e] bg-[#c88a2e]/12 text-[#9c691c] dark:text-[#e3b05d]'
                    : 'border-[#dedcd3] dark:border-[#26322d] text-[#6c7670]'
                }`}
              >
                Merge missing accounts
              </button>
              <button
                type="button"
                onClick={() => setImportMode('replace')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                  importMode === 'replace'
                    ? 'border-amber-600 bg-amber-500/12 text-amber-800 dark:text-amber-300'
                    : 'border-[#dedcd3] dark:border-[#26322d] text-[#6c7670]'
                }`}
              >
                Replace entire vault
              </button>
            </div>
            <input
              type="password"
              value={importPassword}
              onChange={(e) => setImportPassword(e.target.value)}
              autoComplete="current-password"
              spellCheck={false}
              placeholder="Enter backup password"
              className="w-full max-w-sm h-10 px-3 text-sm font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={importing || !importPassword}
                className="h-9 px-4 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] disabled:opacity-50 text-[#0a0d0c] text-xs font-semibold cursor-pointer"
              >
                {importing ? 'Decrypting...' : 'Decrypt & Restore'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingImport(null);
                  setImportPassword('');
                  setImportError(null);
                }}
                className="h-9 px-3.5 rounded-lg border border-[#dedcd3] dark:border-[#26322d] text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {importError && (
          <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-center gap-1.5" role="alert">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{importError}</span>
          </p>
        )}
        {importMessage && (
          <p className="text-xs text-[#1f9d6b] flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{importMessage}</span>
          </p>
        )}
      </div>
    </div>
  );
}
