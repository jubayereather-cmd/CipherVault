import { useState } from 'react';
import { Check, Copy, Eye, Pencil, Pin } from 'lucide-react';
import { formatTotpCode, type LiveTotpPair } from '../lib/totp';
import { CATEGORY_LABELS_BN, type TotpAccount } from '../types/vault';
import { CountdownRing } from './CountdownRing';
import { IssuerMonogram } from './IssuerMonogram';

interface AccountCardProps {
  account: TotpAccount;
  totp: LiveTotpPair | undefined;
  maskCodes: boolean;
  showNextCode: boolean;
  isCopied: boolean;
  onCopy: (account: TotpAccount, code: string) => void;
  onTogglePin: (accountId: string) => void;
  onEdit: (account: TotpAccount) => void;
}

export function AccountCard({
  account,
  totp,
  maskCodes,
  showNextCode,
  isCopied,
  onCopy,
  onTogglePin,
  onEdit,
}: AccountCardProps) {
  const [revealed, setRevealed] = useState(false);

  const isBlurred = maskCodes && !revealed;
  const currentCode = totp?.current ?? '';
  const nextCode = totp?.next ?? '';
  const remaining = totp?.remainingSeconds ?? account.period;
  const progress = totp?.progress ?? 1;
  const isExpiringSoon = remaining <= 6;
  const unusedRecovery = account.recoveryCodes.filter((c) => !c.used).length;

  return (
    <article
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse') return;
        const rect = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
      }}
      className="spotlight-surface bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] hover:border-[#c88a2e]/55 dark:hover:border-[#c88a2e]/50 rounded-xl p-4 flex flex-col justify-between gap-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-16px_rgba(200,138,46,0.28)]"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <IssuerMonogram issuer={account.issuer} />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#141917] dark:text-[#f4f2ec] truncate">
              {account.issuer}
            </h3>
            <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d] truncate">
              <span>{account.accountName}</span>
              <span aria-hidden="true"> · </span>
              <span>{CATEGORY_LABELS_BN[account.category]}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => onTogglePin(account.id)}
            className={`min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
              account.pinned
                ? 'text-[#b57b24] dark:text-[#d99b38] bg-[#c88a2e]/12'
                : 'text-[#6c7670] hover:text-[#141917] dark:hover:text-[#f4f2ec] hover:bg-[#eceae3] dark:hover:bg-[#171e1b]'
            }`}
            aria-label={account.pinned ? `Unpin ${account.issuer}` : `Pin ${account.issuer}`}
          >
            <Pin className="w-3.5 h-3.5" fill={account.pinned ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            onClick={() => onEdit(account)}
            className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-[#6c7670] hover:text-[#141917] dark:hover:text-[#f4f2ec] hover:bg-[#eceae3] dark:hover:bg-[#171e1b] transition-colors cursor-pointer"
            aria-label={`Edit ${account.issuer}`}
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => {
              if (currentCode) onCopy(account, currentCode);
            }}
            className="text-left group cursor-pointer rounded-md"
            aria-label={`Copy ${account.issuer} code`}
          >
            <span
              className={`block text-[26px] leading-none font-mono font-semibold tracking-[0.07em] tabular-nums transition-colors ${
                isExpiringSoon
                  ? 'text-[#c94a4a] dark:text-red-400'
                  : 'text-[#141917] dark:text-[#f4f2ec] group-hover:text-[#b57b24] dark:group-hover:text-[#d99b38]'
              } ${isBlurred ? 'code-blur' : ''}`}
            >
              {formatTotpCode(currentCode)}
            </span>
          </button>
          {showNextCode && isExpiringSoon && nextCode ? (
            <p className="mt-1 text-[11px] text-[#6c7670] dark:text-[#98a39d] font-mono tabular-nums">
              Next:{' '}
              <span className={isBlurred ? 'code-blur inline-block' : ''}>
                {formatTotpCode(nextCode)}
              </span>
            </p>
          ) : (
            <p className="mt-1 text-[11px] text-[#6c7670] dark:text-[#98a39d]">
              <span>{account.period}s</span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono">{account.algorithm}</span>
              {unusedRecovery > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{unusedRecovery} backup left</span>
                </>
              )}
            </p>
          )}
        </div>

        <CountdownRing remainingSeconds={remaining} period={account.period} progress={progress} size={36} />
      </div>

      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#eceae3] dark:border-[#1c2521]">
        {maskCodes ? (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[#515a55] dark:text-[#a4aca7] hover:bg-[#eceae3] dark:hover:bg-[#171e1b] cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{revealed ? 'Hide' : 'Reveal'}</span>
          </button>
        ) : (
          <span className="text-[11px] text-[#6c7670] dark:text-[#89948e] truncate">
            {isCopied ? 'Copied to clipboard' : 'Tap code to copy'}
          </span>
        )}

        <button
          type="button"
          onClick={() => {
            if (currentCode) onCopy(account, currentCode);
          }}
          className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            isCopied
              ? 'bg-[#1f9d6b]/15 text-[#146e4b] dark:text-[#66d9aa]'
              : 'bg-[#eceae3] text-[#141917] hover:bg-[#e1dfd6] dark:bg-[#171e1b] dark:text-[#f4f2ec] dark:hover:bg-[#202a25]'
          }`}
        >
          {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{isCopied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
    </article>
  );
}
