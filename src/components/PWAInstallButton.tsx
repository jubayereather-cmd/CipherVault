import { useState } from 'react';
import { Download, MonitorSmartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          compact
            ? 'h-9 px-2.5 text-xs font-medium border-[#dedcd3] dark:border-[#222d28] bg-white dark:bg-[#111614] text-[#141917] dark:text-[#f4f2ec] hover:border-[#c88a2e]'
            : 'w-full px-3 py-2 text-xs font-medium border-[#c88a2e]/40 bg-[#c88a2e]/10 text-[#9c691c] dark:text-[#e3b05d] hover:bg-[#c88a2e]/15'
        }`}
      >
        {isInstallable ? (
          <Download className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <MonitorSmartphone className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>{compact ? 'Install App' : 'Install PC / Mobile App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/65 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowGuide(false);
          }}
        >
          <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#141917] dark:text-[#f4f2ec]">
                  Install as an App
                </h3>
                <p className="text-xs text-[#515a55] dark:text-[#a4aca7] mt-0.5">
                  Use CipherVault offline directly from your PC or phone home screen.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-2 rounded-lg text-[#6c7670] hover:bg-[#eceae3] dark:hover:bg-[#171e1b] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-xs leading-relaxed text-[#515a55] dark:text-[#a4aca7] space-y-2 list-decimal list-inside">
                <li>Tap the <strong>Share</strong> button in Safari.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong> to install CipherVault.</li>
              </ol>
            ) : (
              <ol className="text-xs leading-relaxed text-[#515a55] dark:text-[#a4aca7] space-y-2 list-decimal list-inside">
                <li>
                  <strong>Mobile (Chrome):</strong> Open the browser menu (⋮) and tap{' '}
                  <strong>Add to Home screen / Install app</strong>.
                </li>
                <li>
                  <strong>PC (Chrome / Edge):</strong> Click the <strong>Install</strong> icon on
                  the right side of the address bar.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full h-10 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] text-[#0a0d0c] text-xs font-semibold cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
