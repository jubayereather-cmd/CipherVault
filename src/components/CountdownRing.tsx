interface CountdownRingProps {
  remainingSeconds: number;
  period: number;
  progress: number;
  size?: number;
}

export function CountdownRing({
  remainingSeconds,
  progress,
  size = 36,
}: CountdownRingProps) {
  const strokeWidth = 2.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedProgress = Math.max(0, Math.min(1, progress));
  const strokeDashoffset = circumference * (1 - clampedProgress);

  const isCritical = remainingSeconds <= 4;
  const isWarning = !isCritical && remainingSeconds <= 7;

  const strokeColor = isCritical
    ? 'stroke-[#c94a4a]'
    : isWarning
      ? 'stroke-amber-500'
      : 'stroke-[#c88a2e] dark:stroke-[#d99b38]';

  const textColor = isCritical
    ? 'text-[#c94a4a] dark:text-red-400'
    : isWarning
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-[#515a55] dark:text-[#d0d6d2]';

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={`${remainingSeconds} seconds remaining`}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-[#dedcd3] dark:stroke-[#222d28]"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className={`${strokeColor} transition-[stroke-dashoffset] duration-200 ease-linear`}
        />
      </svg>
      <span className={`absolute text-[11px] font-mono font-semibold tabular-nums ${textColor}`}>
        {remainingSeconds}
      </span>
    </div>
  );
}
