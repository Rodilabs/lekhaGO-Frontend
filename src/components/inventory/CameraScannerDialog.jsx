import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ImageUp,
  Keyboard,
  Loader2,
  PackageX,
  RefreshCw,
  SwitchCamera,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n.jsx';
import { cleanBarcode } from '@/lib/inventory/barcode';
import { readBarcodes, readBarcodesFromFile, getBarcodeDetector } from '@/lib/inventory/barcodeReader';

// How often a video frame is checked. An item held in front of the camera is
// added once: the same code counts again only after it has left the view for
// a moment (the next unit being shown). Any two hits are at least a short
// pause apart.
const FRAME_INTERVAL_MS = 120;
const SAME_CODE_GONE_MS = 450;
const ANY_CODE_PAUSE_MS = 700;

const TONE_STYLES = {
  success: {
    Icon: CheckCircle2,
    ring: 'border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/40',
    icon: 'text-emerald-600 dark:text-emerald-300',
  },
  warning: {
    Icon: AlertTriangle,
    ring: 'border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/40',
    icon: 'text-amber-600 dark:text-amber-300',
  },
  error: {
    Icon: PackageX,
    ring: 'border-rose-200 bg-rose-50 dark:border-rose-900/50 dark:bg-rose-950/40',
    icon: 'text-rose-600 dark:text-rose-300',
  },
  info: {
    Icon: Loader2,
    ring: 'border-secondary-200 bg-white dark:border-slate-700 dark:bg-slate-900',
    icon: 'text-secondary-500 animate-spin',
  },
};

let audioContext = null;
function playBeep(tone) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    audioContext = audioContext || new AudioCtx();
    if (audioContext.state === 'suspended') audioContext.resume();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = 'square';
    oscillator.frequency.value = tone === 'success' ? 1760 : 320;
    gain.gain.value = 0.06;
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    const now = audioContext.currentTime;
    oscillator.start(now);
    oscillator.stop(now + (tone === 'success' ? 0.09 : 0.22));
  } catch {
    // Sound is a nice-to-have.
  }
  try {
    navigator.vibrate?.(tone === 'success' ? 60 : [80, 60, 80]);
  } catch {
    // iPhone has no vibration API.
  }
}

function cameraErrorKey(error) {
  const name = error?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'barcode.cameraBlocked';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'barcode.noCamera';
  if (name === 'NotReadableError' || name === 'AbortError') return 'barcode.cameraBusy';
  return 'barcode.cameraFailed';
}

function canUseLiveCamera() {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext !== false &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

/**
 * Full-screen camera scanner.
 *
 * `onDetected(code)` is called for every barcode read (camera, photo or typed)
 * and may return `{ tone, title, detail, close }` to show what happened:
 * tone is success | warning | error. With `continuous`, the camera stays open
 * for the next item; otherwise it closes after the first success.
 */
export default function CameraScannerDialog({
  isOpen,
  onClose,
  onDetected,
  title,
  hint,
  continuous = false,
}) {
  const { t } = useI18n();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const loopRef = useRef(null);
  const busyRef = useRef(false);
  const lastHitRef = useRef({ code: '', at: 0, seenAt: 0 });
  const fileInputRef = useRef(null);
  const manualInputRef = useRef(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [phase, setPhase] = useState('starting'); // starting | live | unavailable
  const [errorKey, setErrorKey] = useState('');
  const [results, setResults] = useState([]);
  const [successCount, setSuccessCount] = useState(0);
  const [flash, setFlash] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [cameraCount, setCameraCount] = useState(0);
  const [facingMode, setFacingMode] = useState('environment');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [readingPhoto, setReadingPhoto] = useState(false);

  const stopCamera = useCallback(() => {
    if (loopRef.current) {
      window.clearTimeout(loopRef.current);
      loopRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const handleClose = useCallback(() => {
    stopCamera();
    onClose?.();
  }, [onClose, stopCamera]);

  const handleCode = useCallback(
    async (rawCode, source = 'camera') => {
      const code = cleanBarcode(rawCode);
      if (!code || busyRef.current) return;
      busyRef.current = true;
      const pendingId = `${Date.now()}-${code}`;
      setResults((previous) => [
        { id: pendingId, tone: 'info', title: code, detail: t('barcode.lookingUp') },
        ...previous,
      ].slice(0, 4));

      let outcome;
      try {
        outcome = (await onDetectedRef.current?.(code, { source })) || {
          tone: 'success',
          title: code,
        };
      } catch (error) {
        outcome = { tone: 'error', title: code, detail: error?.message || t('barcode.lookupFailed') };
      }

      const tone = outcome.tone || 'success';
      setResults((previous) =>
        previous.map((entry) =>
          entry.id === pendingId
            ? { id: pendingId, tone, title: outcome.title || code, detail: outcome.detail || '', code }
            : entry,
        ),
      );
      setFlash(tone === 'success' ? 'success' : 'error');
      window.setTimeout(() => setFlash(''), 450);
      playBeep(tone);
      if (tone === 'success') setSuccessCount((count) => count + 1);
      lastHitRef.current = { code, at: Date.now(), seenAt: Date.now() };
      busyRef.current = false;

      if (outcome.close || (!continuous && tone === 'success')) {
        window.setTimeout(handleClose, tone === 'success' ? 350 : 0);
      }
    },
    [continuous, handleClose, t],
  );

  const scanFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !streamRef.current) return;
    if (!busyRef.current && video.readyState >= 2 && video.videoWidth > 0) {
      try {
        const found = await readBarcodes(video);
        const now = Date.now();
        const last = lastHitRef.current;
        const codes = found.map((entry) => cleanBarcode(entry.rawValue)).filter(Boolean);
        // Whether the last item was out of view long enough before this frame.
        const lastWasGone = now - last.seenAt > SAME_CODE_GONE_MS;
        if (codes.includes(last.code)) last.seenAt = now;
        const next = codes.find((code) => {
          if (now - last.at < ANY_CODE_PAUSE_MS) return false;
          return code !== last.code || lastWasGone;
        });
        if (next) await handleCode(next, 'camera');
      } catch {
        // A frame that can't be read is skipped; the next one usually works.
      }
    }
    if (streamRef.current) {
      loopRef.current = window.setTimeout(scanFrame, FRAME_INTERVAL_MS);
    }
  }, [handleCode]);

  const startCamera = useCallback(async () => {
    stopCamera();
    setErrorKey('');
    if (!canUseLiveCamera()) {
      setPhase('unavailable');
      setErrorKey(window.isSecureContext === false ? 'barcode.needsHttps' : 'barcode.noCameraSupport');
      return;
    }
    setPhase('starting');
    try {
      // Load the reader while the camera warms up.
      const detectorReady = getBarcodeDetector();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        await video.play().catch(() => {});
      }
      const [track] = stream.getVideoTracks();
      const capabilities = track?.getCapabilities?.() || {};
      setTorchSupported(Boolean(capabilities.torch));
      try {
        // Ask for continuous focus where the phone supports it: small labels
        // on parts are unreadable without it.
        if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes('continuous')) {
          await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
        }
      } catch {
        // Focus mode is optional.
      }
      navigator.mediaDevices
        .enumerateDevices?.()
        .then((devices) => setCameraCount(devices.filter((device) => device.kind === 'videoinput').length))
        .catch(() => {});
      await detectorReady;
      setPhase('live');
      loopRef.current = window.setTimeout(scanFrame, FRAME_INTERVAL_MS);
    } catch (error) {
      stopCamera();
      setPhase('unavailable');
      setErrorKey(cameraErrorKey(error));
    }
  }, [facingMode, scanFrame, stopCamera]);

  useEffect(() => {
    if (!isOpen) return undefined;
    setResults([]);
    setSuccessCount(0);
    setManualOpen(false);
    setManualCode('');
    lastHitRef.current = { code: '', at: 0, seenAt: 0 };
    startCamera();
    return () => stopCamera();
    // Restart only when opened or the camera is switched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, facingMode]);

  const handleCloseRef = useRef(handleClose);
  handleCloseRef.current = handleClose;

  // Keep the page behind from scrolling, like the app's other dialogs.
  useEffect(() => {
    if (!isOpen) return undefined;
    const body = document.body;
    const count = Number(body.dataset.dialogOpenCount || '0');
    body.dataset.dialogOpenCount = String(count + 1);
    if (count === 0) body.style.overflow = 'hidden';
    const handleEscape = (event) => {
      if (event.key === 'Escape') handleCloseRef.current();
    };
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('keydown', handleEscape);
      const next = Math.max(Number(body.dataset.dialogOpenCount || '1') - 1, 0);
      if (next === 0) {
        delete body.dataset.dialogOpenCount;
        body.style.overflow = 'unset';
      } else {
        body.dataset.dialogOpenCount = String(next);
      }
    };
  }, [isOpen]);

  // The camera stops when the app goes to the background and restarts on return.
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleVisibility = () => {
      if (document.hidden) stopCamera();
      else if (!streamRef.current) startCamera();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [isOpen, startCamera, stopCamera]);

  useEffect(() => {
    if (manualOpen) window.setTimeout(() => manualInputRef.current?.focus(), 50);
  }, [manualOpen]);

  const toggleTorch = async () => {
    const [track] = streamRef.current?.getVideoTracks() || [];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torchOn }] });
      setTorchOn((value) => !value);
    } catch {
      setTorchSupported(false);
    }
  };

  const handlePhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setReadingPhoto(true);
    try {
      const found = await readBarcodesFromFile(file);
      if (!found.length) {
        playBeep('error');
        setResults((previous) => [
          { id: `photo-${Date.now()}`, tone: 'warning', title: t('barcode.noCodeInPhoto'), detail: t('barcode.noCodeInPhotoHint') },
          ...previous,
        ].slice(0, 4));
        return;
      }
      await handleCode(found[0].rawValue, 'photo');
    } catch {
      setResults((previous) => [
        { id: `photo-${Date.now()}`, tone: 'error', title: t('barcode.photoFailed'), detail: '' },
        ...previous,
      ].slice(0, 4));
    } finally {
      setReadingPhoto(false);
    }
  };

  const submitManual = async (event) => {
    event.preventDefault();
    const code = cleanBarcode(manualCode);
    if (!code) return;
    setManualCode('');
    await handleCode(code, 'typed');
    manualInputRef.current?.focus();
  };

  if (!isOpen) return null;

  const latest = results[0];

  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex flex-col bg-black text-white"
      role="dialog"
      aria-modal="true"
      aria-label={title || t('barcode.scanTitle')}
    >
      {/* Camera */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <video
          ref={videoRef}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
            phase === 'live' ? 'opacity-100' : 'opacity-0'
          }`}
          muted
          playsInline
          autoPlay
        />

        {/* Top bar */}
        <div className="absolute inset-x-0 top-0 z-10 flex items-center gap-2 bg-gradient-to-b from-black/70 to-transparent px-4 pb-8 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-serif text-lg">{title || t('barcode.scanTitle')}</h2>
            <p className="truncate text-xs text-white/70">{hint || t('barcode.scanHint')}</p>
          </div>
          {torchSupported ? (
            <button
              type="button"
              onClick={toggleTorch}
              className={`flex h-11 w-11 items-center justify-center rounded-2xl backdrop-blur transition ${
                torchOn ? 'bg-amber-400 text-black' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
              aria-label={torchOn ? t('barcode.torchOff') : t('barcode.torchOn')}
              aria-pressed={torchOn}
            >
              {torchOn ? <Zap size={20} /> : <ZapOff size={20} />}
            </button>
          ) : null}
          {phase === 'live' && cameraCount > 1 ? (
            <button
              type="button"
              onClick={() => setFacingMode((mode) => (mode === 'environment' ? 'user' : 'environment'))}
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 text-white backdrop-blur transition hover:bg-white/25"
              aria-label={t('barcode.switchCamera')}
            >
              <SwitchCamera size={20} />
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleClose}
            className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 text-white backdrop-blur transition hover:bg-white/25"
            aria-label={t('common.close')}
          >
            <X size={22} />
          </button>
        </div>

        {/* Viewfinder */}
        {phase === 'live' ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className={`relative h-[38%] max-h-64 w-[82%] max-w-md rounded-3xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] transition-colors duration-200 ${
                flash === 'success'
                  ? 'bg-emerald-400/25'
                  : flash === 'error'
                    ? 'bg-rose-500/25'
                    : 'bg-transparent'
              }`}
            >
              {['left-0 top-0 border-l-4 border-t-4 rounded-tl-3xl', 'right-0 top-0 border-r-4 border-t-4 rounded-tr-3xl', 'bottom-0 left-0 border-b-4 border-l-4 rounded-bl-3xl', 'bottom-0 right-0 border-b-4 border-r-4 rounded-br-3xl'].map((corner) => (
                <span
                  key={corner}
                  className={`absolute h-10 w-10 ${corner} ${
                    flash === 'success' ? 'border-emerald-400' : flash === 'error' ? 'border-rose-400' : 'border-white'
                  }`}
                />
              ))}
              <span className="barcode-scan-line absolute inset-x-6 h-0.5 rounded-full bg-primary-300 shadow-[0_0_12px_2px_rgba(214,168,118,0.8)]" />
            </div>
          </div>
        ) : null}

        {/* Starting / unavailable */}
        {phase === 'starting' ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white/80">
            <Loader2 size={32} className="animate-spin" />
            <p className="text-sm">{t('barcode.startingCamera')}</p>
          </div>
        ) : null}
        {phase === 'unavailable' ? (
          <div className="absolute inset-0 flex items-center justify-center px-6">
            <div className="w-full max-w-sm rounded-3xl bg-white p-5 text-ink shadow-2xl dark:bg-slate-900 dark:text-slate-100">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-200">
                <Camera size={22} />
              </div>
              <h3 className="mt-3 font-serif text-lg">{t('barcode.cameraUnavailableTitle')}</h3>
              <p className="mt-1 text-sm text-secondary-600 dark:text-slate-300">{t(errorKey || 'barcode.cameraFailed')}</p>
              <div className="mt-4 grid gap-2">
                <button type="button" className="btn-primary w-full justify-center" onClick={() => fileInputRef.current?.click()}>
                  <ImageUp size={16} className="mr-2 inline" />
                  {t('barcode.scanFromPhoto')}
                </button>
                {errorKey !== 'barcode.needsHttps' && errorKey !== 'barcode.noCameraSupport' ? (
                  <button type="button" className="btn-ghost w-full justify-center" onClick={startCamera}>
                    <RefreshCw size={16} className="mr-2 inline" />
                    {t('barcode.tryAgain')}
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Bottom sheet */}
      <div className="relative z-10 -mt-6 rounded-t-3xl bg-white px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-4 text-ink shadow-[0_-12px_32px_rgba(0,0,0,0.25)] dark:bg-slate-900 dark:text-slate-100">
        <div className="mx-auto w-full max-w-md space-y-3">
          {latest ? (
            <div className="space-y-2" aria-live="polite">
              {results.slice(0, continuous ? 3 : 1).map((entry, index) => {
                const style = TONE_STYLES[entry.tone] || TONE_STYLES.success;
                const { Icon } = style;
                return (
                  <div
                    key={entry.id}
                    className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 transition ${style.ring} ${
                      index > 0 ? 'opacity-60' : ''
                    }`}
                  >
                    <Icon size={20} className={`shrink-0 ${style.icon}`} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{entry.title}</p>
                      {entry.detail ? (
                        <p className="truncate text-xs text-secondary-600 dark:text-slate-400">{entry.detail}</p>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rounded-2xl bg-mist px-3 py-3 text-center text-sm text-secondary-600 dark:bg-slate-800/60 dark:text-slate-300">
              {phase === 'live' ? t('barcode.pointCamera') : t('barcode.otherWays')}
            </p>
          )}

          {manualOpen ? (
            <form onSubmit={submitManual} className="flex gap-2">
              <input
                ref={manualInputRef}
                className="input h-11 flex-1 rounded-2xl font-mono"
                value={manualCode}
                onChange={(event) => setManualCode(event.target.value)}
                placeholder={t('barcode.typeCodePlaceholder')}
                inputMode="text"
                autoComplete="off"
                autoCapitalize="characters"
                enterKeyHint="search"
              />
              <button type="submit" className="btn-primary h-11 rounded-2xl px-4" disabled={!cleanBarcode(manualCode)}>
                {t('barcode.find')}
              </button>
            </form>
          ) : null}

          <div className="flex items-center gap-2">
            {!manualOpen ? (
              <button
                type="button"
                className="btn-secondary h-11 min-w-0 flex-1 justify-center whitespace-nowrap rounded-2xl px-2 text-sm"
                onClick={() => setManualOpen(true)}
              >
                <Keyboard size={16} className="mr-1.5 inline shrink-0" />
                {t('barcode.typeCode')}
              </button>
            ) : null}
            <button
              type="button"
              className="btn-secondary h-11 min-w-0 flex-1 justify-center whitespace-nowrap rounded-2xl px-2 text-sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={readingPhoto}
            >
              {readingPhoto ? (
                <Loader2 size={16} className="mr-1.5 inline shrink-0 animate-spin" />
              ) : (
                <ImageUp size={16} className="mr-1.5 inline shrink-0" />
              )}
              {t('barcode.photo')}
            </button>
            {continuous ? (
              <button type="button" className="btn-primary h-11 min-w-0 flex-1 justify-center whitespace-nowrap rounded-2xl px-2 text-sm" onClick={handleClose}>
                {successCount > 0 ? t('barcode.doneCount', { count: successCount }) : t('barcode.done')}
              </button>
            ) : null}
          </div>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={handlePhoto}
        />
      </div>
    </div>,
    document.body,
  );
}
