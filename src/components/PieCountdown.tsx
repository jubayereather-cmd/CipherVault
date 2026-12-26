interface PieCountdownProps {
  remainingSeconds: number;
  progress: number;
  size?: number;
}

export function PieCountdown({ remainingSeconds, progress, size = 28 }: PieCountdownProps) {
  const r = size / 2 - 2;
  const cx = size / 2;
  const cy = size / 2;
  const clamped = Math.max(0.001, Math.min(0.9999, progress));
  const angle = clamped * 2 * Math.PI;

  const endX = cx + r * Math.sin(angle);
  const endY = cy - r * Math.cos(angle);
  const largeArc = clamped > 0.5 ? 1 : 0;

  const pathData = `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${endX.toFixed(2)} ${endY.toFixed(2)} Z`;

  const isCritical = remainingSeconds <= 5;
  const fillClass = isCritical
    ? 'fill-[#c94a4a] dark:fill-red-400'
    : 'fill-[#c88a2e] dark:fill-[#d99b38]';

  return (
    <div
      className="inline-flex items-center gap-1.5 shrink-0"
      title={`${remainingSeconds}s remaining`}
      aria-label={`${remainingSeconds} seconds remaining`}
    >
      <span
        className={`text-[11px] font-mono tabular-nums ${
          isCritical ? 'text-[#c94a4a] dark:text-red-400 font-semibold' : 'text-[#6c7670] dark:text-[#98a39d]'
        }`}
      >
        {remainingSeconds}s
      </span>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={cx}
          cy={cy}
          r={r}
          className="fill-[#eceae3] dark:fill-[#1d2622]"
        />
        <path d={pathData} className={fillClass} />
      </svg>
    </div>
  );
}
