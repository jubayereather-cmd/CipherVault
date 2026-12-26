import { useState } from 'react';
import { Check, Copy, Download, Printer, ShieldAlert } from 'lucide-react';
import { buildRecoveryKitText, isRecoveryPhraseString } from '../lib/crypto';

interface RecoveryKitModalProps {
  open: boolean;
  ownerLabel: string;
  recoveryKey: string;
  createdAt: string;
  reason: 'created' | 'upgraded' | 'regenerated';
  onConfirmSaved: () => void;
}

export function RecoveryKitModal({
  open,
  ownerLabel,
  recoveryKey,
  createdAt,
  reason,
  onConfirmSaved,
}: RecoveryKitModalProps) {
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  if (!open || !recoveryKey) return null;

  const isPhrase = isRecoveryPhraseString(recoveryKey);
  const phraseWords = isPhrase ? recoveryKey.trim().split(/\s+/) : [];

  const heading =
    reason === 'created'
      ? isPhrase
        ? 'Save Your 12-Word Recovery Phrase'
        : 'Save Your Secret Recovery Code'
      : reason === 'upgraded'
        ? 'Vault Upgraded — Save Recovery Kit'
        : isPhrase
          ? 'New 12-Word Recovery Phrase Ready'
          : 'New Secret Recovery Code Ready';

  const subtitle =
    reason === 'created'
      ? isPhrase
        ? 'If you ever forget your master password, enter these 12 words in order to unlock your vault and reset your password without losing any codes.'
        : 'If you ever forget your master password, this 24-character secret code unlocks your vault and lets you reset your password without losing any codes.'
      : reason === 'upgraded'
        ? 'Password recovery has been added to your vault. Save this offline to stay protected.'
        : 'Your previous recovery phrase/code no longer works. Save this new one somewhere safe offline.';

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be restricted
    }
  }

  function handleDownloadTxt() {
    const content = buildRecoveryKitText(ownerLabel, recoveryKey, createdAt);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CipherVault-Recovery-Kit-${stamp}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setDownloaded(true);
  }

  function handlePrint() {
    window.print();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6 bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] p-6 space-y-5">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#b57b24] dark:text-[#d99b38]">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>Shown once — keep this offline</span>
          </div>
          <h2 className="text-lg font-semibold tracking-tight text-[#141917] dark:text-[#f4f2ec]">
            {heading}
          </h2>
          <p className="text-xs leading-relaxed text-[#515a55] dark:text-[#a4aca7]">
            {subtitle}
          </p>
        </div>

        <div
          id="printable-recovery-kit"
          className="rounded-xl border border-[#c88a2e]/50 bg-[#f5f4f0] dark:bg-[#0a0d0c] p-5 space-y-3"
        >
          <div className="flex items-center justify-between text-[11px] text-[#515a55] dark:text-[#a4aca7]">
            <span>{isPhrase ? '12-Word Recovery Phrase' : 'Secret Recovery Code'}</span>
            <span className="truncate max-w-[160px]">{ownerLabel}</span>
          </div>

          {isPhrase ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 select-all">
              {phraseWords.map((word, index) => (
                <div
                  key={`${index}-${word}`}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-white dark:bg-[#141b18] border border-[#dedcd3] dark:border-[#222d28]"
                >
                  <span className="text-[10px] font-mono text-[#848f88] w-4 shrink-0 tabular-nums">
                    {index + 1}.
                  </span>
                  <span className="text-xs sm:text-sm font-mono font-semibold text-[#141917] dark:text-[#f4f2ec]">
                    {word}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="font-mono text-base sm:text-lg font-semibold tracking-[0.08em] text-[#141917] dark:text-[#f4f2ec] text-center py-2.5 px-2 rounded-lg bg-white dark:bg-[#141b18] border border-[#dedcd3] dark:border-[#222d28] select-all break-all">
              {recoveryKey}
            </p>
          )}

          <p className="text-[11px] text-[#6c7670] dark:text-[#89948e] leading-relaxed">
            Never share this. If you forget your master password, click{' '}
            <strong>Reset / Recover Vault</strong> on the lock screen to recover all your codes safely.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="h-10 px-2.5 rounded-lg border border-[#dedcd3] dark:border-[#222d28] bg-[#f5f4f0] dark:bg-[#171e1b] hover:border-[#c88a2e] text-xs font-medium text-[#141917] dark:text-[#f4f2ec] inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadTxt}
            className="h-10 px-2.5 rounded-lg border border-[#c88a2e]/50 bg-[#c88a2e]/10 hover:bg-[#c88a2e]/20 text-xs font-medium text-[#9c691c] dark:text-[#e3b05d] inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloaded ? 'Saved' : 'Download'}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="h-10 px-2.5 rounded-lg border border-[#dedcd3] dark:border-[#222d28] bg-[#f5f4f0] dark:bg-[#171e1b] hover:border-[#c88a2e] text-xs font-medium text-[#141917] dark:text-[#f4f2ec] inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#c88a2e] rounded"
          />
          <span className="text-xs leading-relaxed text-[#515a55] dark:text-[#a4aca7]">
            I have written down or downloaded this {isPhrase ? '12-word recovery phrase' : 'secret recovery code'} in a safe offline location.
          </span>
        </label>

        <button
          type="button"
          disabled={!confirmed}
          onClick={() => {
            setConfirmed(false);
            setDownloaded(false);
            setCopied(false);
            onConfirmSaved();
          }}
          className="w-full h-11 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] disabled:opacity-40 text-[#0a0d0c] text-sm font-semibold transition-colors cursor-pointer"
        >
          Continue to Vault
        </button>
      </div>
    </div>
  );
}
