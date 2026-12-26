import { useEffect, useRef, useState } from 'react';

export type GuardianMood = 'idle' | 'typing' | 'peeking' | 'error' | 'success';

interface VaultGuardianProps {
  mood: GuardianMood;
}

export function VaultGuardian({ mood }: VaultGuardianProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [pupilOffset, setPupilOffset] = useState({ x: 0, y: 0 });
  const [isBlinking, setIsBlinking] = useState(false);

  // Smooth mouse-tracking pupils (clamped inside visor sockets)
  useEffect(() => {
    if (mood === 'typing') {
      setPupilOffset({ x: 0, y: 2 });
      return;
    }

    let rafId = 0;
    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !svgRef.current) return;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const rect = svgRef.current?.getBoundingClientRect();
        if (!rect) return;
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = e.clientX - cx;
        const dy = e.clientY - cy;
        const dist = Math.hypot(dx, dy) || 1;
        const maxShift = 4.2;
        const strength = Math.min(1, dist / 240);
        setPupilOffset({
          x: (dx / dist) * maxShift * strength,
          y: (dy / dist) * maxShift * strength,
        });
      });
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [mood]);

  // Occasional subtle natural blink while idle
  useEffect(() => {
    if (mood !== 'idle') {
      setIsBlinking(false);
      return;
    }
    const interval = window.setInterval(() => {
      setIsBlinking(true);
      window.setTimeout(() => setIsBlinking(false), 160);
    }, 4400);
    return () => window.clearInterval(interval);
  }, [mood]);

  const leftEyeClosed = mood === 'typing' || isBlinking;
  const rightEyeClosed = mood === 'typing' || isBlinking;
  const leftShutterCovered = mood === 'typing';
  const rightShutterCovered = mood === 'typing' || mood === 'peeking';

  const haloColor =
    mood === 'error'
      ? 'rgba(201, 74, 74, 0.35)'
      : mood === 'success'
        ? 'rgba(31, 157, 107, 0.4)'
        : 'rgba(200, 138, 46, 0.28)';

  const ringStroke =
    mood === 'error'
      ? '#c94a4a'
      : mood === 'success'
        ? '#1f9d6b'
        : '#d99b38';

  const pupilX = mood === 'peeking' ? 0 : pupilOffset.x;
  const pupilY = mood === 'peeking' ? 3.5 : pupilOffset.y;

  return (
    <div
      className={`relative mx-auto w-[96px] h-[96px] select-none flex items-center justify-center ${
        mood === 'error' ? 'guardian-shake' : ''
      }`}
      onClick={() => {
        if (mood === 'idle') {
          setIsBlinking(true);
          window.setTimeout(() => setIsBlinking(false), 180);
        }
      }}
      title="CipherVault Guardian"
      aria-hidden="true"
    >
      {/* Breathing halo */}
      <div
        className="absolute inset-1 rounded-full guardian-breathe transition-colors duration-300"
        style={{ background: `radial-gradient(circle, ${haloColor} 0%, transparent 72%)` }}
      />

      <svg
        ref={svgRef}
        viewBox="0 0 120 120"
        className="relative w-full h-full overflow-visible"
      >
        <defs>
          <linearGradient id="gv-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f0b95e" />
            <stop offset="100%" stopColor="#a66f1f" />
          </linearGradient>
          <linearGradient id="gv-shell" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1e2723" />
            <stop offset="100%" stopColor="#0d1210" />
          </linearGradient>
          <clipPath id="gv-visor-clip">
            <rect x="24" y="42" width="72" height="32" rx="16" />
          </clipPath>
        </defs>

        {/* Outer rotating precision ring */}
        <circle
          cx="60"
          cy="60"
          r="50"
          fill="none"
          stroke={ringStroke}
          strokeOpacity="0.26"
          strokeWidth="1.5"
          strokeDasharray="6 8"
          className="transition-colors duration-300 guardian-ring-spin"
        />

        {/* Head shell (shielded geometric owl/vault sentinel) */}
        <path
          d="M36 27 L46 19 L74 19 L84 27 L96 42 C99 47 100 54 100 62 C100 84 82 100 60 100 C38 100 20 84 20 62 C20 54 21 47 24 42 Z"
          fill="url(#gv-shell)"
          stroke={ringStroke}
          strokeOpacity="0.65"
          strokeWidth="2"
          className="transition-colors duration-300"
        />

        {/* Subtle crest notch */}
        <path d="M53 26 L60 32 L67 26" fill="none" stroke="url(#gv-gold)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />

        {/* Recessed dark visor */}
        <rect
          x="24"
          y="42"
          width="72"
          height="32"
          rx="16"
          fill="#060807"
          stroke="#2a3832"
          strokeWidth="1.2"
        />

        {/* Eyes clipped inside visor */}
        <g clipPath="url(#gv-visor-clip)">
          {/* Left eye */}
          <g transform={`translate(${pupilX}, ${pupilY})`} className="transition-transform duration-100 ease-out">
            <ellipse
              cx="44"
              cy="58"
              rx="8.5"
              ry={leftEyeClosed ? 1.2 : 8.5}
              fill={mood === 'error' ? '#e06060' : mood === 'success' ? '#36c98e' : '#e3a544'}
              className="transition-all duration-150 ease-out"
            />
            {!leftEyeClosed && (
              <>
                <circle cx="44" cy="58" r="3.4" fill="#0a0d0c" />
                <circle cx="46.2" cy="55.6" r="1.4" fill="#fff7e6" />
              </>
            )}
          </g>

          {/* Right eye */}
          <g transform={`translate(${pupilX}, ${pupilY})`} className="transition-transform duration-100 ease-out">
            <ellipse
              cx="76"
              cy="58"
              rx="8.5"
              ry={rightEyeClosed ? 1.2 : 8.5}
              fill={mood === 'error' ? '#e06060' : mood === 'success' ? '#36c98e' : '#e3a544'}
              className="transition-all duration-150 ease-out"
            />
            {!rightEyeClosed && (
              <>
                <circle cx="76" cy="58" r="3.4" fill="#0a0d0c" />
                <circle cx="78.2" cy="55.6" r="1.4" fill="#fff7e6" />
              </>
            )}
          </g>
        </g>

        {/* Left articulated privacy shutter (covers eye when typing hidden password) */}
        <g
          style={{
            transform: leftShutterCovered
              ? 'translate(0px, 0px) rotate(0deg)'
              : mood === 'peeking'
                ? 'translate(-12px, 28px) rotate(-14deg)'
                : 'translate(-20px, 34px) rotate(-22deg)',
            opacity: leftShutterCovered || mood === 'peeking' ? 1 : 0.9,
          }}
          className="transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        >
          <rect
            x="22"
            y="41"
            width="36"
            height="34"
            rx="12"
            fill="#151d1a"
            stroke="url(#gv-gold)"
            strokeWidth="1.6"
          />
          <line x1="30" y1="53" x2="50" y2="53" stroke="#d99b38" strokeOpacity="0.4" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="30" y1="61" x2="50" y2="61" stroke="#d99b38" strokeOpacity="0.4" strokeWidth="1.5" strokeLinecap="round" />
        </g>

        {/* Right articulated privacy shutter */}
        <g
          style={{
            transform: rightShutterCovered
              ? 'translate(0px, 0px) rotate(0deg)'
              : 'translate(20px, 34px) rotate(22deg)',
            opacity: rightShutterCovered ? 1 : 0.9,
          }}
          className="transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        >
          <rect
            x="62"
            y="41"
            width="36"
            height="34"
            rx="12"
            fill="#151d1a"
            stroke="url(#gv-gold)"
            strokeWidth="1.6"
          />
          <line x1="70" y1="53" x2="90" y2="53" stroke="#d99b38" strokeOpacity="0.4" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="70" y1="61" x2="90" y2="61" stroke="#d99b38" strokeOpacity="0.4" strokeWidth="1.5" strokeLinecap="round" />
        </g>

        {/* Small keyhole emblem below visor */}
        <g>
          <circle cx="60" cy="84" r="3" fill={ringStroke} className="transition-colors duration-300" />
          <path d="M58.8 85.5 L61.2 85.5 L62 91 L58 91 Z" fill={ringStroke} className="transition-colors duration-300" />
        </g>
      </svg>
    </div>
  );
}
