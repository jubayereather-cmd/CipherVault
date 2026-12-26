import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Copy,
  Eye,
  EyeOff,
  ImageUp,
  KeyRound,
  Link2,
  Plus,
  QrCode,
  Trash2,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { generateRandomId } from '../lib/crypto';
import {
  buildOtpAuthUri,
  isGoogleMigrationUri,
  parseGoogleMigrationUri,
} from '../lib/googleMigration';
import { decodeQrFromImageFile } from '../lib/qr';
import {
  formatTotpCode,
  generateLiveTotp,
  isValidBase32Secret,
  normalizeBase32Secret,
  parseOtpAuthUri,
} from '../lib/totp';
import {
  ACCOUNT_CATEGORIES,
  CATEGORY_LABELS_BN,
  type AccountCategory,
  type RecoveryCodeEntry,
  type TotpAccount,
  type TotpAlgorithm,
} from '../types/vault';
import { CameraQrScanner } from './CameraQrScanner';

interface AccountModalProps {
  open: boolean;
  editingAccount: TotpAccount | null;
  onClose: () => void;
  onSave: (account: TotpAccount) => Promise<void>;
  onBatchImport?: (accounts: TotpAccount[]) => Promise<{ added: number; skipped: number }>;
  onDelete: (accountId: string) => Promise<void>;
  onCopyText: (label: string, text: string) => void;
}

type EntryMode = 'manual' | 'scan' | 'qr' | 'uri';

export function AccountModal({
  open,
  editingAccount,
  onClose,
  onSave,
  onBatchImport,
  onDelete,
  onCopyText,
}: AccountModalProps) {
  const isEditing = Boolean(editingAccount);
  const [entryMode, setEntryMode] = useState<EntryMode>('manual');

  const [issuer, setIssuer] = useState('');
  const [accountName, setAccountName] = useState('');
  const [secret, setSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [algorithm, setAlgorithm] = useState<TotpAlgorithm>('SHA1');
  const [digits, setDigits] = useState<6 | 7 | 8>(6);
  const [period, setPeriod] = useState<number>(30);
  const [category, setCategory] = useState<AccountCategory>('Personal');
  const [notes, setNotes] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<RecoveryCodeEntry[]>([]);
  const [newRecoveryInput, setNewRecoveryInput] = useState('');
  const [showRecoveryCodes, setShowRecoveryCodes] = useState(false);
  const [copiedRecoveryId, setCopiedRecoveryId] = useState<string | null>(null);

  const [showTransferQr, setShowTransferQr] = useState(false);
  const [transferQrUrl, setTransferQrUrl] = useState<string | null>(null);
  const [transferQrError, setTransferQrError] = useState<string | null>(null);

  const [uriInput, setUriInput] = useState('');
  const [qrStatus, setQrStatus] = useState<string | null>(null);
  const [migrationSummary, setMigrationSummary] = useState<{ added: number; skipped: number } | null>(null);
  const [previewCode, setPreviewCode] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const qrInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setQrStatus(null);
    setMigrationSummary(null);
    setUriInput('');
    setConfirmDelete(false);
    setNewRecoveryInput('');
    setShowRecoveryCodes(false);
    setShowSecret(false);
    setShowTransferQr(false);
    setTransferQrUrl(null);
    setTransferQrError(null);

    if (editingAccount) {
      setEntryMode('manual');
      setIssuer(editingAccount.issuer);
      setAccountName(editingAccount.accountName);
      setSecret(editingAccount.secret);
      setAlgorithm(editingAccount.algorithm);
      setDigits(editingAccount.digits);
      setPeriod(editingAccount.period);
      setCategory(editingAccount.category);
      setNotes(editingAccount.notes);
      setRecoveryCodes(editingAccount.recoveryCodes ?? []);
    } else {
      setEntryMode('manual');
      setIssuer('');
      setAccountName('');
      setSecret('');
      setAlgorithm('SHA1');
      setDigits(6);
      setPeriod(30);
      setCategory('Personal');
      setNotes('');
      setRecoveryCodes([]);
    }
  }, [open, editingAccount]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const normalized = normalizeBase32Secret(secret);
    if (!isValidBase32Secret(normalized)) {
      setPreviewCode('');
      return;
    }
    let cancelled = false;
    const refresh = async () => {
      try {
        const result = await generateLiveTotp({ secret: normalized, algorithm, digits, period });
        if (!cancelled) setPreviewCode(result.current);
      } catch {
        if (!cancelled) setPreviewCode('');
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, secret, algorithm, digits, period]);

  useEffect(() => {
    if (!open || !showTransferQr || !isEditing) {
      setTransferQrUrl(null);
      setTransferQrError(null);
      return;
    }
    const normalized = normalizeBase32Secret(secret);
    if (!isValidBase32Secret(normalized)) {
      setTransferQrUrl(null);
      setTransferQrError('Enter a valid Base32 secret key first.');
      return;
    }
    let cancelled = false;
    const uri = buildOtpAuthUri({
      issuer: issuer.trim() || 'Account',
      accountName: accountName.trim() || 'Default',
      secret: normalized,
      algorithm,
      digits,
      period,
    });
    void QRCode.toDataURL(uri, {
      width: 220,
      margin: 2,
      color: { dark: '#141917', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (!cancelled) {
          setTransferQrUrl(dataUrl);
          setTransferQrError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTransferQrUrl(null);
          setTransferQrError('Could not generate QR code for this account.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, showTransferQr, isEditing, issuer, accountName, secret, algorithm, digits, period]);

  const applyParsedUri = useCallback((rawUri: string) => {
    const parsed = parseOtpAuthUri(rawUri);
    setIssuer(parsed.issuer);
    setAccountName(parsed.accountName);
    setSecret(parsed.secret);
    setAlgorithm(parsed.algorithm);
    setDigits(parsed.digits);
    setPeriod(parsed.period);
    setCategory(parsed.suggestedCategory);
    setEntryMode('manual');
    setMigrationSummary(null);
    setError(null);
  }, []);

  const handleDecodedPayload = useCallback(
    async (raw: string) => {
      setError(null);
      setMigrationSummary(null);

      if (isGoogleMigrationUri(raw)) {
        if (!onBatchImport) {
          setError('Bulk import is not available right now.');
          return;
        }
        try {
          const migrated = parseGoogleMigrationUri(raw);
          const now = new Date().toISOString();
          const accounts: TotpAccount[] = migrated.map((entry) => ({
            id: generateRandomId(),
            issuer: entry.issuer,
            accountName: entry.accountName,
            secret: entry.secret,
            algorithm: entry.algorithm,
            digits: entry.digits,
            period: entry.period,
            category: entry.category,
            pinned: false,
            notes: '',
            recoveryCodes: [],
            createdAt: now,
            updatedAt: now,
          }));
          setSaving(true);
          const result = await onBatchImport(accounts);
          setMigrationSummary(result);
          setQrStatus(null);
          setUriInput('');
        } catch (err) {
          setQrStatus(null);
          setError(
            err instanceof Error ? err.message : 'Could not import Google Authenticator transfer QR.'
          );
        } finally {
          setSaving(false);
        }
        return;
      }

      try {
        applyParsedUri(raw);
        setQrStatus('QR code imported successfully.');
      } catch (err) {
        setQrStatus(null);
        setError(err instanceof Error ? err.message : 'Invalid otpauth URI or QR payload.');
      }
    },
    [applyParsedUri, onBatchImport]
  );

  if (!open) return null;

  function handleParseUriClick() {
    void handleDecodedPayload(uriInput);
  }

  async function handleQrUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setMigrationSummary(null);
    setQrStatus('Scanning QR image offline...');
    try {
      const decodedText = await decodeQrFromImageFile(file);
      await handleDecodedPayload(decodedText);
    } catch (err) {
      setQrStatus(null);
      setError(err instanceof Error ? err.message : 'Could not decode QR image.');
    } finally {
      e.target.value = '';
    }
  }

  function handleAddRecoveryCodes() {
    const lines = newRecoveryInput
      .split(/[\n,;]+/)
      .map((line) => line.trim())
      .filter((line) => line.length >= 3);
    if (lines.length === 0) return;

    const added: RecoveryCodeEntry[] = lines.map((code) => ({
      id: generateRandomId(),
      code: code.slice(0, 64),
      used: false,
    }));
    setRecoveryCodes((prev) => [...prev, ...added]);
    setNewRecoveryInput('');
    setShowRecoveryCodes(true);
  }

  function handleToggleRecoveryUsed(id: string) {
    setRecoveryCodes((prev) =>
      prev.map((entry) => (entry.id === id ? { ...entry, used: !entry.used } : entry))
    );
  }

  function handleRemoveRecovery(id: string) {
    setRecoveryCodes((prev) => prev.filter((entry) => entry.id !== id));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedIssuer = issuer.trim();
    const trimmedAccount = accountName.trim() || 'Default';
    const normalizedSecret = normalizeBase32Secret(secret);

    if (!trimmedIssuer) {
      setError('Enter a service name (for example: GitHub, Google, Facebook).');
      return;
    }
    if (!isValidBase32Secret(normalizedSecret)) {
      setError('Enter a valid Base32 secret key (A–Z and 2–7, at least 8 characters).');
      return;
    }

    const now = new Date().toISOString();
    const account: TotpAccount = {
      id: editingAccount?.id ?? generateRandomId(),
      issuer: trimmedIssuer.slice(0, 64),
      accountName: trimmedAccount.slice(0, 120),
      secret: normalizedSecret,
      algorithm,
      digits,
      period: Math.max(15, Math.min(120, Math.round(period || 30))),
      category,
      pinned: editingAccount?.pinned ?? false,
      notes: notes.trim().slice(0, 600),
      recoveryCodes,
      createdAt: editingAccount?.createdAt ?? now,
      updatedAt: now,
    };

    setSaving(true);
    try {
      await onSave(account);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save account.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!editingAccount) return;
    setSaving(true);
    try {
      await onDelete(editingAccount.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete account.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[92vh] flex flex-col bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] rounded-t-2xl sm:rounded-2xl overflow-hidden">
        <div className="sm:hidden pt-2 pb-1 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-[#d6d3c9] dark:bg-[#2a3832]" />
        </div>

        <div className="px-5 py-3.5 border-b border-[#eceae3] dark:border-[#1c2521] flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 id="account-modal-title" className="text-sm sm:text-base font-semibold">
              {isEditing ? 'Manage 2FA Account' : 'Add 2FA Account'}
            </h2>
            <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
              Encrypted locally with AES-256-GCM before saving.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-[#6c7670] hover:bg-[#eceae3] dark:hover:bg-[#171e1b] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {!isEditing && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-[#f5f4f0] dark:bg-[#0a0d0c] rounded-lg border border-[#dedcd3] dark:border-[#222d28]">
              <button
                type="button"
                onClick={() => {
                  setEntryMode('manual');
                  setError(null);
                  setMigrationSummary(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  entryMode === 'manual'
                    ? 'bg-white dark:bg-[#171e1b] text-[#141917] dark:text-[#f4f2ec] shadow-xs'
                    : 'text-[#6c7670] dark:text-[#98a39d]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Manual key</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryMode('scan');
                  setError(null);
                  setQrStatus(null);
                  setMigrationSummary(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  entryMode === 'scan'
                    ? 'bg-white dark:bg-[#171e1b] text-[#141917] dark:text-[#f4f2ec] shadow-xs'
                    : 'text-[#6c7670] dark:text-[#98a39d]'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Scan QR</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryMode('qr');
                  setError(null);
                  setMigrationSummary(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  entryMode === 'qr'
                    ? 'bg-white dark:bg-[#171e1b] text-[#141917] dark:text-[#f4f2ec] shadow-xs'
                    : 'text-[#6c7670] dark:text-[#98a39d]'
                }`}
              >
                <ImageUp className="w-3.5 h-3.5" />
                <span>QR image</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryMode('uri');
                  setError(null);
                  setMigrationSummary(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  entryMode === 'uri'
                    ? 'bg-white dark:bg-[#171e1b] text-[#141917] dark:text-[#f4f2ec] shadow-xs'
                    : 'text-[#6c7670] dark:text-[#98a39d]'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Paste URI</span>
              </button>
            </div>
          )}

          {migrationSummary && !isEditing ? (
            <div className="rounded-xl border border-[#1f9d6b]/40 bg-[#1f9d6b]/10 p-6 text-center space-y-3">
              <div className="w-10 h-10 rounded-full bg-[#1f9d6b]/20 text-[#1f9d6b] flex items-center justify-center mx-auto">
                <Check className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold">Transfer complete</p>
                <p className="text-xs text-[#515a55] dark:text-[#a4aca7]">
                  Imported {migrationSummary.added} account{migrationSummary.added === 1 ? '' : 's'}
                  {migrationSummary.skipped > 0
                    ? `, skipped ${migrationSummary.skipped} duplicate${migrationSummary.skipped === 1 ? '' : 's'}`
                    : ''}
                  .
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMigrationSummary(null);
                    setEntryMode('scan');
                  }}
                  className="h-9 px-3 rounded-lg border border-[#dedcd3] dark:border-[#26322d] text-xs font-medium cursor-pointer"
                >
                  Scan another
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] text-[#0a0d0c] text-xs font-semibold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : entryMode === 'scan' && !isEditing ? (
            <div className="space-y-3">
              <CameraQrScanner
                active={open && !isEditing && entryMode === 'scan' && !migrationSummary}
                onDetected={(raw) => void handleDecodedPayload(raw)}
              />
              {error && (
                <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-start gap-1.5" role="alert">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </p>
              )}
            </div>
          ) : entryMode === 'qr' && !isEditing ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => qrInputRef.current?.click()}
                className="w-full py-10 px-5 rounded-xl border border-dashed border-[#c88a2e]/50 bg-[#f5f4f0] dark:bg-[#0a0d0c] flex flex-col items-center justify-center gap-2.5 text-center hover:bg-[#eceae3] dark:hover:bg-[#141b18] transition-colors cursor-pointer"
              >
                <div className="w-10 h-10 rounded-lg bg-[#c88a2e]/15 text-[#b57b24] dark:text-[#d99b38] flex items-center justify-center">
                  <ImageUp className="w-5 h-5" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">Choose a QR code screenshot</p>
                  <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
                    Supports standard 2FA QR codes and Google Authenticator export QRs. Decoded offline.
                  </p>
                </div>
              </button>
              <input
                ref={qrInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleQrUpload}
                className="hidden"
              />
              {qrStatus && (
                <p className="text-xs text-[#1f9d6b] text-center">{qrStatus}</p>
              )}
              {error && (
                <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-start gap-1.5" role="alert">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </p>
              )}
            </div>
          ) : entryMode === 'uri' && !isEditing ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label htmlFor="otpauth-uri" className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]">
                  otpauth:// or Google Authenticator migration URI
                </label>
                <textarea
                  id="otpauth-uri"
                  value={uriInput}
                  onChange={(e) => setUriInput(e.target.value)}
                  rows={3}
                  spellCheck={false}
                  placeholder="otpauth://totp/... or otpauth-migration://offline?data=..."
                  className="w-full p-3 text-xs font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c]"
                />
              </div>

              {error && (
                <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-start gap-1.5" role="alert">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </p>
              )}

              <button
                type="button"
                onClick={handleParseUriClick}
                disabled={!uriInput.trim() || saving}
                className="w-full h-10 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] disabled:opacity-50 text-[#0a0d0c] text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Importing...' : 'Import & Review Details'}
              </button>
            </div>
          ) : (
            <form id="account-form" onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="acc-issuer" className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]">
                    Service / Issuer
                  </label>
                  <input
                    id="acc-issuer"
                    type="text"
                    value={issuer}
                    onChange={(e) => setIssuer(e.target.value)}
                    maxLength={64}
                    placeholder="GitHub / Google"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="acc-name" className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]">
                    Account / Email
                  </label>
                  <input
                    id="acc-name"
                    type="text"
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    maxLength={120}
                    placeholder="you@example.com"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="acc-secret" className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]">
                    Secret key (Base32)
                  </label>
                  {previewCode && (
                    <span className="text-xs font-mono text-[#b57b24] dark:text-[#d99b38] tabular-nums">
                      Live check: {formatTotpCode(previewCode)}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="acc-secret"
                    type={showSecret ? 'text' : 'password'}
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="JBSW Y3DP EHPK 3PXP"
                    className="w-full h-10 pl-3 pr-10 text-sm font-mono uppercase rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:normal-case placeholder:font-sans placeholder:text-[#848f88]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((v) => !v)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-[#6c7670] cursor-pointer"
                    aria-label={showSecret ? 'Hide secret key' : 'Show secret key'}
                  >
                    {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="space-y-1 col-span-2 sm:col-span-1">
                  <label htmlFor="acc-category" className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]">
                    Category
                  </label>
                  <select
                    id="acc-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as AccountCategory)}
                    className="w-full h-9 px-2 text-xs rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c]"
                  >
                    {ACCOUNT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_LABELS_BN[cat]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="acc-alg" className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]">
                    Algorithm
                  </label>
                  <select
                    id="acc-alg"
                    value={algorithm}
                    onChange={(e) => setAlgorithm(e.target.value as TotpAlgorithm)}
                    className="w-full h-9 px-2 text-xs font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c]"
                  >
                    <option value="SHA1">SHA1</option>
                    <option value="SHA256">SHA256</option>
                    <option value="SHA512">SHA512</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="acc-digits" className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]">
                    Digits
                  </label>
                  <select
                    id="acc-digits"
                    value={digits}
                    onChange={(e) => setDigits(Number(e.target.value) as 6 | 7 | 8)}
                    className="w-full h-9 px-2 text-xs font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c]"
                  >
                    <option value={6}>6</option>
                    <option value={7}>7</option>
                    <option value={8}>8</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="acc-period" className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]">
                    Period
                  </label>
                  <select
                    id="acc-period"
                    value={period}
                    onChange={(e) => setPeriod(Number(e.target.value))}
                    className="w-full h-9 px-2 text-xs font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c]"
                  >
                    <option value={15}>15s</option>
                    <option value={30}>30s</option>
                    <option value={60}>60s</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="acc-notes" className="block text-xs font-medium text-[#515a55] dark:text-[#d0d6d2]">
                  Private notes (optional)
                </label>
                <textarea
                  id="acc-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  maxLength={600}
                  placeholder="Account reminder or notes"
                  className="w-full p-2.5 text-xs rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c]"
                />
              </div>

              <div className="pt-3 border-t border-[#eceae3] dark:border-[#1c2521] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold">One-time backup codes</p>
                    <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
                      Unused: {recoveryCodes.filter((c) => !c.used).length}
                    </p>
                  </div>
                  {recoveryCodes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowRecoveryCodes((v) => !v)}
                      className="text-xs font-medium text-[#b57b24] dark:text-[#d99b38] hover:underline cursor-pointer"
                    >
                      {showRecoveryCodes ? 'Hide' : 'Show'}
                    </button>
                  )}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newRecoveryInput}
                    onChange={(e) => setNewRecoveryInput(e.target.value)}
                    spellCheck={false}
                    placeholder="Paste backup code(s) separated by commas"
                    className="flex-1 h-9 px-3 text-xs font-mono rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-[#f5f4f0] dark:bg-[#0a0d0c] placeholder:font-sans placeholder:text-[#848f88]"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddRecoveryCodes();
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleAddRecoveryCodes}
                    disabled={!newRecoveryInput.trim()}
                    className="inline-flex items-center gap-1 px-3 h-9 rounded-lg border border-[#dedcd3] dark:border-[#26322d] text-xs font-medium hover:bg-[#eceae3] dark:hover:bg-[#171e1b] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>

                {recoveryCodes.length > 0 && showRecoveryCodes && (
                  <ul className="divide-y divide-[#eceae3] dark:divide-[#1c2521] border border-[#dedcd3] dark:border-[#222d28] rounded-lg overflow-hidden">
                    {recoveryCodes.map((entry) => (
                      <li
                        key={entry.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 bg-[#f5f4f0]/80 dark:bg-[#0a0d0c]/80"
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleRecoveryUsed(entry.id)}
                          className={`text-xs font-mono tabular-nums text-left truncate cursor-pointer ${
                            entry.used
                              ? 'line-through text-[#8a948e] dark:text-[#55605a]'
                              : 'text-[#141917] dark:text-[#f4f2ec]'
                          }`}
                        >
                          {entry.code}
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[10px] text-[#6c7670] mr-1">
                            {entry.used ? 'Used' : 'Ready'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onCopyText('backup code', entry.code);
                              setCopiedRecoveryId(entry.id);
                              window.setTimeout(() => setCopiedRecoveryId(null), 1500);
                            }}
                            className="p-1.5 text-[#6c7670] hover:text-[#141917] dark:hover:text-[#f4f2ec] cursor-pointer"
                            aria-label="Copy backup code"
                          >
                            {copiedRecoveryId === entry.id ? (
                              <Check className="w-3.5 h-3.5 text-[#1f9d6b]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveRecovery(entry.id)}
                            className="p-1.5 text-[#6c7670] hover:text-[#c94a4a] cursor-pointer"
                            aria-label="Delete backup code"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {isEditing && (
                <div className="pt-3 border-t border-[#eceae3] dark:border-[#1c2521] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold">Transfer QR code</p>
                      <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">
                        Move this account to Google Authenticator or another device.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowTransferQr((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-[#dedcd3] dark:border-[#26322d] text-xs font-medium hover:bg-[#eceae3] dark:hover:bg-[#171e1b] cursor-pointer whitespace-nowrap"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>{showTransferQr ? 'Hide QR' : 'Show QR'}</span>
                    </button>
                  </div>

                  {showTransferQr && (
                    <div className="rounded-xl border border-[#dedcd3] dark:border-[#222d28] bg-[#f5f4f0] dark:bg-[#0a0d0c] p-4 flex flex-col items-center gap-3 text-center">
                      {transferQrUrl ? (
                        <div className="bg-white p-2 rounded-lg border border-[#dedcd3]">
                          <img
                            src={transferQrUrl}
                            alt={`Transfer QR code for ${issuer || 'account'}`}
                            className="w-44 h-44 block"
                          />
                        </div>
                      ) : transferQrError ? (
                        <p className="text-xs text-[#c94a4a] dark:text-red-400">{transferQrError}</p>
                      ) : (
                        <p className="text-xs text-[#6c7670]">Generating QR code...</p>
                      )}
                      <p className="text-[11px] text-[#9c691c] dark:text-[#e3b05d] max-w-xs">
                        Keep this private. Anyone who scans this QR code can generate your 2FA codes.
                      </p>
                      {transferQrUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            const normalized = normalizeBase32Secret(secret);
                            if (!isValidBase32Secret(normalized)) return;
                            const uri = buildOtpAuthUri({
                              issuer: issuer.trim() || 'Account',
                              accountName: accountName.trim() || 'Default',
                              secret: normalized,
                              algorithm,
                              digits,
                              period,
                            });
                            onCopyText('otpauth:// URI', uri);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg border border-[#dedcd3] dark:border-[#26322d] bg-white dark:bg-[#111614] text-xs font-medium cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy otpauth:// URI</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {error && (
                <p className="text-xs text-[#c94a4a] dark:text-red-400 flex items-start gap-1.5" role="alert">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </p>
              )}
            </form>
          )}
        </div>

        {(entryMode === 'manual' || isEditing) && !migrationSummary && (
          <div className="px-5 py-3.5 border-t border-[#eceae3] dark:border-[#1c2521] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[#f5f4f0]/60 dark:bg-[#0d1110] pb-safe">
            {isEditing ? (
              !confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium text-[#c94a4a] dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[#c94a4a] dark:text-red-400 font-medium">Delete permanently?</span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleConfirmDelete}
                    className="px-2.5 py-1 rounded bg-[#c94a4a] text-white text-xs font-medium cursor-pointer"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="text-xs text-[#6c7670] cursor-pointer"
                  >
                    No
                  </button>
                </div>
              )
            ) : (
              <span className="text-[11px] text-[#6c7670] dark:text-[#98a39d]">RFC 6238 TOTP</span>
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-3.5 rounded-lg border border-[#dedcd3] dark:border-[#26322d] text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="account-form"
                disabled={saving}
                className="h-9 px-4 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] disabled:opacity-50 text-[#0a0d0c] text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Save Account'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
