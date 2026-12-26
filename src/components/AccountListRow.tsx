import { useState } from 'react';
import { Check, Copy, Eye, Pencil, Pin } from 'lucide-react';
import { formatTotpCode, type LiveTotpPair } from '../lib/totp';
import type { TotpAccount } from '../types/vault';
import { IssuerMonogram } from './IssuerMonogram';
import { PieCountdown } from './PieCountdown';

interface AccountListRowProps {
  account: TotpAccount;
  totp: LiveTotpPair | undefined;
  maskCodes: boolean;
  showNextCode: boolean;
  isCopied: boolean;
  onCopy: (account: TotpAccount, code: string) => void;
  onTogglePin: (accountId: string) => void;
  onEdit: (account: TotpAccount) => void;
}

export function AccountListRow({
  account,
  totp,
  maskCodes,
  showNextCode,
  isCopied,
  onCopy,
  onTogglePin,
  onEdit,
}: AccountListRowProps) {
  const [revealed, setRevealed] = useState(false);

  const isBlurred = maskCodes && !revealed;
  const currentCode = totp?.current ?? '';
  const nextCode = totp?.next ?? '';
  const remaining = totp?.remainingSeconds ?? account.period;
  const progress = totp?.progress ?? 1;
  const isExpiringSoon = remaining <= 5;

  return (
    <div
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse') return;
        const rect = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
      }}
      className="spotlight-surface px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[#f5f4f0]/75 dark:hover:bg-[#151c19] transition-colors duration-150"
    >
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        <IssuerMonogram issuer={account.issuer} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <h3 className="text-sm font-semibold text-[#141917] dark:text-[#f4f2ec] truncate">
              {account.issuer}
            </h3>
            <span className="text-xs text-[#6c7670] dark:text-[#98a39d] truncate hidden sm:inline">
              ({account.accountName})
            </span>
          </div>
          <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d] truncate sm:hidden">
            {account.accountName}
          </p>

          <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <button
              type="button"
              onClick={() => {
                if (currentCode) onCopy(account, currentCode);
              }}
              className="text-left group cursor-pointer rounded"
              aria-label={`Copy ${account.issuer} code`}
            >
              <span
                className={`text-[28px] sm:text-[32px] leading-none font-mono font-semibold tracking-[0.06em] tabular-nums transition-colors ${
                  isExpiringSoon
                    ? 'text-[#c94a4a] dark:text-red-400'
                    : 'text-[#b57b24] dark:text-[#d99b38] group-hover:text-[#8f5f18] dark:group-hover:text-[#f0b95e]'
                } ${isBlurred ? 'code-blur' : ''}`}
              >
                {formatTotpCode(currentCode)}
              </span>
            </button>

            {isCopied ? (
              <span className="text-[11px] font-medium text-[#1f9d6b] inline-flex items-center gap-1">
                <Check className="w-3 h-3" />
                Copied
              </span>
            ) : showNextCode && isExpiringSoon && nextCode ? (
              <span className="text-[11px] font-mono text-[#6c7670] dark:text-[#98a39d] tabular-nums">
                Next: {formatTotpCode(nextCode)}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <PieCountdown remainingSeconds={remaining} progress={progress} size={26} />

        {maskCodes && (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-[#6c7670] hover:bg-[#eceae3] dark:hover:bg-[#1d2622] cursor-pointer"
            aria-label={revealed ? 'Hide code' : 'Reveal code'}
          >
            <Eye className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            if (currentCode) onCopy(account, currentCode);
          }}
          className="hidden sm:inline-flex min-w-[36px] min-h-[36px] items-center justify-center rounded-lg text-[#6c7670] hover:text-[#141917] dark:hover:text-[#f4f2ec] hover:bg-[#eceae3] dark:hover:bg-[#1d2622] cursor-pointer"
          aria-label={`Copy ${account.issuer} code`}
        >
          {isCopied ? <Check className="w-4 h-4 text-[#1f9d6b]" /> : <Copy className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => onTogglePin(account.id)}
          className={`min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg cursor-pointer ${
            account.pinned
              ? 'text-[#b57b24] dark:text-[#d99b38] bg-[#c88a2e]/12'
              : 'text-[#6c7670] hover:bg-[#eceae3] dark:hover:bg-[#1d2622]'
          }`}
          aria-label={account.pinned ? `Unpin ${account.issuer}` : `Pin ${account.issuer}`}
        >
          <Pin className="w-3.5 h-3.5" fill={account.pinned ? 'currentColor' : 'none'} />
        </button>

        <button
          type="button"
          onClick={() => onEdit(account)}
          className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-[#6c7670] hover:text-[#141917] dark:hover:text-[#f4f2ec] hover:bg-[#eceae3] dark:hover:bg-[#1d2622] cursor-pointer"
          aria-label={`Edit ${account.issuer}`}
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
