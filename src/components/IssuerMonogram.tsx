interface IssuerMonogramProps {
  issuer: string;
  size?: 'sm' | 'md';
}

const MONOGRAM_STYLES = [
  'bg-[#c88a2e]/12 text-[#8f5f18] border-[#c88a2e]/25 dark:bg-[#c88a2e]/15 dark:text-[#e5b35d] dark:border-[#c88a2e]/30',
  'bg-[#1f9d6b]/10 text-[#166d4a] border-[#1f9d6b]/25 dark:bg-[#1f9d6b]/15 dark:text-[#5ed09f] dark:border-[#1f9d6b]/30',
  'bg-[#eceae3] text-[#2c3631] border-[#d6d3c9] dark:bg-[#1a2420] dark:text-[#d8dfd9] dark:border-[#2a3832]',
  'bg-stone-200/70 text-stone-800 border-stone-300 dark:bg-stone-800/70 dark:text-stone-200 dark:border-stone-700',
  'bg-teal-900/10 text-teal-900 border-teal-800/20 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800/50',
];

function getInitials(issuer: string): string {
  const cleaned = issuer.trim();
  if (!cleaned) return '2F';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function getStyleIndex(issuer: string): number {
  let hash = 0;
  const str = issuer.toLowerCase();
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % MONOGRAM_STYLES.length;
}

export function IssuerMonogram({ issuer, size = 'md' }: IssuerMonogramProps) {
  const styleClass = MONOGRAM_STYLES[getStyleIndex(issuer)];
  const sizeClass =
    size === 'sm' ? 'w-8 h-8 text-[11px] rounded-lg' : 'w-9 h-9 text-xs rounded-lg';

  return (
    <div
      className={`${sizeClass} ${styleClass} border inline-flex items-center justify-center font-mono font-semibold tracking-tight shrink-0 select-none`}
      aria-hidden="true"
    >
      {getInitials(issuer)}
    </div>
  );
}
