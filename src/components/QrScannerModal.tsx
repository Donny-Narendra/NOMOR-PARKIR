import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { AlertTriangle, Camera, QrCode, RefreshCw, X } from 'lucide-react';

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (ticketNumber: string) => void;
}

type ScannerEngineMode = 'initializing' | 'native' | 'fallback' | 'error';

interface DetectedBarcodeLike {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<DetectedBarcodeLike[]>;
}

interface BarcodeDetectorConstructorLike {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

interface WindowWithBarcodeDetector {
  BarcodeDetector?: BarcodeDetectorConstructorLike;
}

const SCAN_THROTTLE_MS = 150;
const MAX_CANVAS_DIMENSION = 640;
const EXACT_SIX_DIGIT_REGEX = /^[1-9][1-9]\d{4}$/;
const WORD_SIX_DIGIT_REGEX = /\b([1-9][1-9]\d{4})\b/;

function extractSixDigitTicket(rawText: string): string | null {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return null;
  }
  if (EXACT_SIX_DIGIT_REGEX.test(cleaned)) {
    return cleaned;
  }
  const match = WORD_SIX_DIGIT_REGEX.exec(cleaned);
  return match?.[1] ?? null;
}

function resolveCameraErrorMessage(err: unknown): string {
  if (err instanceof DOMException) {
    switch (err.name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return 'Izin kamera ditolak. Aktifkan izin kamera pada browser lalu coba lagi.';
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return 'Kamera tidak ditemukan pada perangkat ini.';
      case 'NotReadableError':
      case 'TrackStartError':
        return 'Kamera sedang digunakan aplikasi lain. Tutup aplikasi lain lalu coba lagi.';
      case 'OverconstrainedError':
        return 'Resolusi atau kamera belakang tidak tersedia pada perangkat ini.';
      default:
        return err.message || 'Gagal mengaktifkan kamera pemindai QR.';
    }
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return 'Gagal mengaktifkan kamera pemindai QR.';
}

async function createNativeBarcodeDetector(): Promise<BarcodeDetectorLike | null> {
  if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
    return null;
  }
  const detectorCtor = (window as unknown as WindowWithBarcodeDetector).BarcodeDetector;
  if (typeof detectorCtor !== 'function') {
    return null;
  }

  try {
    if (typeof detectorCtor.getSupportedFormats === 'function') {
      const supported = await detectorCtor.getSupportedFormats();
      if (!supported.includes('qr_code')) {
        return null;
      }
    }
    return new detectorCtor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  isOpen,
  onClose,
  onDetected,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastScanAtRef = useRef<number>(0);
  const isDetectingRef = useRef<boolean>(false);
  const handledDetectionRef = useRef<boolean>(false);
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);

  const [engineMode, setEngineMode] = useState<ScannerEngineMode>('initializing');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [invalidQrNotice, setInvalidQrNotice] = useState<string | null>(null);
  const [retryCounter, setRetryCounter] = useState<number>(0);

  const stopResources = useCallback((): void => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Abaikan error saat menghentikan track kamera
        }
      }
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }

    detectorRef.current = null;
    isDetectingRef.current = false;
  }, []);

  const handleClose = useCallback((): void => {
    stopResources();
    onClose();
  }, [onClose, stopResources]);

  useEffect(() => {
    if (!isOpen) {
      stopResources();
      return;
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleClose, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let isDisposed = false;
    handledDetectionRef.current = false;
    lastScanAtRef.current = 0;
    setErrorMessage(null);
    setInvalidQrNotice(null);
    setEngineMode('initializing');

    const handleDecodedText = (rawText: string): void => {
      if (isDisposed || handledDetectionRef.current) {
        return;
      }
      const matched = extractSixDigitTicket(rawText);
      if (!matched) {
        const preview = rawText.trim().slice(0, 28);
        setInvalidQrNotice(
          preview
            ? `QR terbaca ("${preview}") bukan nomor karcis 6 digit.`
            : 'QR terbaca tidak memuat nomor karcis 6 digit.'
        );
        return;
      }

      handledDetectionRef.current = true;
      stopResources();
      onDetected(matched);
      onClose();
    };

    const decodeWithJsQr = (video: HTMLVideoElement): void => {
      const canvas = canvasRef.current;
      if (!canvas) {
        return;
      }
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (vw <= 0 || vh <= 0) {
        return;
      }

      const scale = Math.min(1, MAX_CANVAS_DIMENSION / Math.max(vw, vh));
      const targetWidth = Math.max(1, Math.round(vw * scale));
      const targetHeight = Math.max(1, Math.round(vh * scale));

      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        return;
      }

      ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
      const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
      const result = jsQR(imageData.data, targetWidth, targetHeight, {
        inversionAttempts: 'dontInvert',
      });
      if (result && result.data) {
        handleDecodedText(result.data);
      }
    };

    const scheduleNextFrame = (): void => {
      if (isDisposed || handledDetectionRef.current) {
        return;
      }

      rafIdRef.current = window.requestAnimationFrame((timestamp) => {
        if (isDisposed || handledDetectionRef.current) {
          return;
        }

        const video = videoRef.current;
        if (
          !video ||
          video.readyState < HTMLMediaElement.HAVE_ENOUGH_DATA ||
          video.videoWidth <= 0 ||
          video.videoHeight <= 0
        ) {
          scheduleNextFrame();
          return;
        }

        if (timestamp - lastScanAtRef.current < SCAN_THROTTLE_MS || isDetectingRef.current) {
          scheduleNextFrame();
          return;
        }

        lastScanAtRef.current = timestamp;
        const activeDetector = detectorRef.current;

        if (activeDetector) {
          isDetectingRef.current = true;
          void activeDetector
            .detect(video)
            .then((barcodes) => {
              if (isDisposed || handledDetectionRef.current) {
                return;
              }
              for (const barcode of barcodes) {
                if (typeof barcode.rawValue === 'string' && barcode.rawValue.trim().length > 0) {
                  handleDecodedText(barcode.rawValue);
                  if (handledDetectionRef.current) {
                    return;
                  }
                }
              }
            })
            .catch(() => {
              // Fallback otomatis ke jsQR lokal bila BarcodeDetector gagal saat runtime
              if (!isDisposed) {
                detectorRef.current = null;
                setEngineMode('fallback');
              }
            })
            .finally(() => {
              isDetectingRef.current = false;
              if (!isDisposed && !handledDetectionRef.current) {
                scheduleNextFrame();
              }
            });
          return;
        }

        decodeWithJsQr(video);
        scheduleNextFrame();
      });
    };

    const startCameraAndScanner = async (): Promise<void> => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (!isDisposed) {
          setEngineMode('error');
          setErrorMessage(
            'Browser atau konteks saat ini tidak mendukung akses kamera. Gunakan HTTPS atau input manual.'
          );
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });

        if (isDisposed) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }

        streamRef.current = stream;

        const video = videoRef.current;
        if (!video) {
          stopResources();
          return;
        }

        video.srcObject = stream;
        try {
          await video.play();
        } catch (playErr) {
          if (isDisposed) {
            return;
          }
          if (!(playErr instanceof DOMException && playErr.name === 'AbortError')) {
            throw playErr;
          }
        }

        const nativeDetector = await createNativeBarcodeDetector();
        if (isDisposed) {
          return;
        }

        detectorRef.current = nativeDetector;
        setEngineMode(nativeDetector ? 'native' : 'fallback');
        scheduleNextFrame();
      } catch (err) {
        if (!isDisposed) {
          stopResources();
          setEngineMode('error');
          setErrorMessage(resolveCameraErrorMessage(err));
        }
      }
    };

    void startCameraAndScanner();

    return () => {
      isDisposed = true;
      stopResources();
    };
  }, [isOpen, onClose, onDetected, retryCounter, stopResources]);

  if (!isOpen) {
    return null;
  }

  const modeBadge =
    engineMode === 'native'
      ? {
          label: 'Native Scanner',
          className: 'bg-[#F0FDF4] text-[#15803D] border-[#16A34A]/30',
        }
      : engineMode === 'fallback'
        ? {
            label: 'Local QR Fallback',
            className: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#2563EB]/30',
          }
        : engineMode === 'error'
          ? {
              label: 'Kamera Terkendala',
              className: 'bg-[#FEF2F2] text-[#DC2626] border-[#DC2626]/30',
            }
          : {
              label: 'Menyiapkan Kamera...',
              className: 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1]',
            };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-scanner-modal-title"
    >
      <div className="w-full sm:max-w-md bg-[#FFFFFF] border-t sm:border border-[#E2E8F0] rounded-t-2xl sm:rounded-xl shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between gap-2 bg-[#FFFFFF]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#EFF6FF] border border-[#2563EB]/20 flex items-center justify-center text-[#2563EB] shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="qr-scanner-modal-title"
                className="font-headline text-base font-bold text-[#0F172A] truncate"
              >
                Scan QR Karcis
              </h3>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border mt-0.5 ${modeBadge.className}`}
              >
                {modeBadge.label}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup kamera pemindai QR"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[#475569] hover:bg-[#F8FAFC]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Viewport Kamera */}
        <div className="p-4 space-y-3 overflow-y-auto">
          <div className="relative w-full aspect-[4/3] sm:aspect-square max-h-[52dvh] rounded-xl overflow-hidden bg-[#0F172A] border border-[#1E293B]">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover"
            />
            <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

            {/* Bingkai Bidik Kontras Tinggi */}
            {engineMode !== 'error' && (
              <div
                className="absolute inset-0 pointer-events-none flex items-center justify-center p-6"
                aria-hidden="true"
              >
                <div className="relative w-48 h-48 sm:w-56 sm:h-56 max-w-full max-h-full rounded-xl shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]">
                  <span className="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-[#22C55E] rounded-tl-lg" />
                  <span className="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-[#22C55E] rounded-tr-lg" />
                  <span className="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-[#22C55E] rounded-bl-lg" />
                  <span className="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-[#22C55E] rounded-br-lg" />
                  <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-[#22C55E]/80 shadow-[0_0_8px_#22C55E]" />
                </div>
              </div>
            )}

            {/* Overlay Error Kamera */}
            {engineMode === 'error' && errorMessage && (
              <div className="absolute inset-0 bg-[#0F172A]/95 flex flex-col items-center justify-center p-5 text-center space-y-3">
                <div className="w-12 h-12 rounded-full bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center">
                  <Camera className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-white leading-relaxed">
                  {errorMessage}
                </p>
                <button
                  type="button"
                  onClick={() => setRetryCounter((prev) => prev + 1)}
                  className="min-h-[44px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center gap-2"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Coba Buka Kamera</span>
                </button>
              </div>
            )}
          </div>

          {invalidQrNotice && (
            <div className="p-2.5 rounded-lg bg-[#FFFBEB] border border-[#D97706]/30 text-xs font-medium text-[#92400E] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#D97706]" />
              <span className="min-w-0 break-words">{invalidQrNotice}</span>
            </div>
          )}

          <p className="text-xs text-[#475569] text-center leading-relaxed">
            Arahkan kotak QR Code pada karcis ke dalam bingkai hijau. Pemindaian berjalan 100% lokal (offline) dan otomatis tertutup saat terbaca.
          </p>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] flex justify-end">
          <button
            type="button"
            onClick={handleClose}
            className="w-full sm:w-auto min-h-[44px] px-5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-sm font-semibold text-[#0F172A]"
          >
            Tutup Kamera
          </button>
        </div>
      </div>
    </div>
  );
};
