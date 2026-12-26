import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera } from 'lucide-react';
import jsQR from 'jsqr';

interface CameraQrScannerProps {
  active: boolean;
  onDetected: (data: string) => void;
}

export function CameraQrScanner({ active, onDetected }: CameraQrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const detectedRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  useEffect(() => {
    if (!active) return;
    detectedRef.current = false;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let cancelled = false;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setErrorMessage('Camera is not available in this browser. Upload a QR screenshot instead.');
        return;
      }

      try {
        setStatus('starting');
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setStatus('scanning');

        const scanFrame = () => {
          if (cancelled || detectedRef.current) return;
          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (v && canvas && v.readyState === v.HAVE_ENOUGH_DATA) {
            const w = Math.min(640, v.videoWidth || 640);
            const h = Math.round((w / (v.videoWidth || 640)) * (v.videoHeight || 480));
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, w, h);
              const imgData = ctx.getImageData(0, 0, w, h);
              const result = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
              if (result?.data) {
                detectedRef.current = true;
                stream?.getTracks().forEach((t) => t.stop());
                onDetectedRef.current(result.data);
                return;
              }
            }
          }
          rafId = window.requestAnimationFrame(scanFrame);
        };

        rafId = window.requestAnimationFrame(scanFrame);
      } catch {
        if (!cancelled) {
          setStatus('error');
          setErrorMessage(
            'Camera access was denied or unavailable. Please allow camera permission or upload a QR image.'
          );
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [active]);

  if (status === 'error') {
    return (
      <div className="rounded-xl border border-[#dedcd3] dark:border-[#222d28] bg-[#f5f4f0] dark:bg-[#0a0d0c] p-6 text-center space-y-2">
        <AlertTriangle className="w-6 h-6 text-[#c88a2e] mx-auto" />
        <p className="text-xs text-[#515a55] dark:text-[#a4aca7] leading-relaxed">{errorMessage}</p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-black border border-[#222d28]">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="w-full h-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="w-44 h-44 rounded-2xl border-2 border-[#d99b38] shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
        </div>
        {status === 'starting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-[#f4f2ec] text-xs">
            <Camera className="w-5 h-5 text-[#d99b38]" />
            <span>Starting camera...</span>
          </div>
        )}
      </div>
      <canvas ref={canvasRef} className="hidden" />
      <p className="text-[11px] text-[#6c7670] dark:text-[#98a39d] text-center">
        Point your camera at a 2FA QR code or Google Authenticator transfer QR. Scanning runs locally on your device.
      </p>
    </div>
  );
}
