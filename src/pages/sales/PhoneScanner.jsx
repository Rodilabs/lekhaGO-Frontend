import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Monitor,
  PackageX,
  QrCode,
  ScanBarcode,
  Send,
  Unplug,
  WifiOff,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n.jsx';
import { findWorkspace } from '@/lib/business/workspaces';
import { cleanBarcode } from '@/lib/inventory/barcode';
import { deviceName, openRelayChannel, parsePairInput } from '@/lib/remoteScanner/relay';

const CameraScannerDialog = lazy(() => import('@/components/inventory/CameraScannerDialog.jsx'));

// How long to wait for the PC to say it added the item.
const ANSWER_TIMEOUT_MS = 8000;
const RECENT_LIMIT = 20;
const DEVICE_ID_KEY = 'mms_device_id';

const TONES = {
  success: { Icon: CheckCircle2, className: 'text-emerald-600 dark:text-emerald-300' },
  warning: { Icon: AlertTriangle, className: 'text-amber-600 dark:text-amber-300' },
  error: { Icon: PackageX, className: 'text-rose-600 dark:text-rose-300' },
  info: { Icon: Loader2, className: 'animate-spin text-secondary-500' },
};

function deviceId() {
  try {
    let id = window.localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, '0')).join('');
      window.localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

function newScanId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * The phone side of "phone as a scanner": pair with a PC's sale screen, then
 * every code scanned here lands on the bill open on that PC, and the PC's
 * answer (added, not found, out of stock) shows here.
 */
export default function PhoneScanner() {
  const { t } = useI18n();
  const { businessId, workspaces, switchWorkspace } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const pairCode = parsePairInput(searchParams.get('s') || '')?.code || '';
  const pairShop = searchParams.get('b') || '';
  const wrongShop = Boolean(pairCode && pairShop && businessId && String(pairShop) !== String(businessId));
  const targetShop = wrongShop ? findWorkspace(workspaces, pairShop) : null;

  const [typedPair, setTypedPair] = useState('');
  const [pairError, setPairError] = useState('');
  const [pairScannerOpen, setPairScannerOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [pcReady, setPcReady] = useState(false);
  const [pcClosed, setPcClosed] = useState(false);
  const [relayStatus, setRelayStatus] = useState('');
  const [recent, setRecent] = useState([]);
  const [manualCode, setManualCode] = useState('');
  const [switching, setSwitching] = useState(false);
  const channelRef = useRef(null);
  const pendingRef = useRef(new Map());
  const device = useRef({ device: deviceName(), deviceId: deviceId() }).current;

  const setPair = useCallback((code, shop = '') => {
    const next = new URLSearchParams();
    if (code) next.set('s', code);
    if (code && shop) next.set('b', shop);
    setSearchParams(next, { replace: true });
  }, [setSearchParams]);

  useEffect(() => {
    if (!pairCode || wrongShop) return undefined;
    setPcReady(false);
    setPcClosed(false);
    setRelayStatus('');
    const pending = pendingRef.current;
    const channel = openRelayChannel({
      api,
      code: pairCode,
      role: 'phone',
      onStatus: setRelayStatus,
      onMessage: (message) => {
        if (message.type === 'ready') {
          setPcReady(true);
          setPcClosed(false);
        } else if (message.type === 'closed') {
          setPcReady(false);
          setPcClosed(true);
        } else if (message.type === 'result') {
          setPcReady(true);
          const { scanId, tone, title, detail } = message.payload || {};
          const resolve = pending.get(scanId);
          if (resolve) {
            pending.delete(scanId);
            resolve({ tone: tone || 'success', title: title || '', detail: detail || '' });
          }
          setRecent((previous) => previous.map((item) => (
            item.scanId === scanId ? { ...item, tone: tone || 'success', title: title || item.code, detail: detail || '' } : item
          )));
        }
      },
    });
    channelRef.current = channel;
    channel.send('join', device).catch(() => {});

    return () => {
      channel.send('leave', device).catch(() => {});
      channel.close();
      channelRef.current = null;
      pending.forEach((resolve) => resolve(null));
      pending.clear();
    };
  }, [pairCode, wrongShop, device]);

  /** Sends a code to the PC and waits for its answer (shown in the scanner). */
  const sendCode = useCallback(async (rawCode) => {
    const code = cleanBarcode(rawCode);
    const channel = channelRef.current;
    if (!code || !channel) return null;
    const scanId = newScanId();
    setRecent((previous) => [{ scanId, code, tone: 'info', title: code, detail: t('remoteScan.phone.sending') }, ...previous].slice(0, RECENT_LIMIT));

    const answer = new Promise((resolve) => {
      pendingRef.current.set(scanId, resolve);
      window.setTimeout(() => {
        if (!pendingRef.current.has(scanId)) return;
        pendingRef.current.delete(scanId);
        resolve({ tone: 'warning', title: t('remoteScan.phone.noAnswer'), detail: t('remoteScan.phone.noAnswerHint') });
      }, ANSWER_TIMEOUT_MS);
    });
    try {
      await channel.send('scan', { scanId, code, ...device });
    } catch {
      pendingRef.current.delete(scanId);
      const failed = { tone: 'error', title: t('remoteScan.phone.sendFailed'), detail: code };
      setRecent((previous) => previous.map((item) => (item.scanId === scanId ? { ...item, ...failed } : item)));
      return failed;
    }
    const outcome = (await answer) || { tone: 'warning', title: t('remoteScan.phone.noAnswer'), detail: '' };
    if (outcome.title === t('remoteScan.phone.noAnswer')) {
      setRecent((previous) => previous.map((item) => (item.scanId === scanId ? { ...item, ...outcome } : item)));
    }
    return outcome;
  }, [device, t]);

  const pairFrom = (text) => {
    const parsed = parsePairInput(text);
    if (!parsed) {
      setPairError(t('remoteScan.phone.badCode'));
      return null;
    }
    setPairError('');
    setPair(parsed.code, parsed.businessId);
    return parsed;
  };

  const unpair = () => {
    setPair('');
    setRecent([]);
    setScannerOpen(false);
  };

  const switchShop = async () => {
    setSwitching(true);
    try {
      await switchWorkspace(pairShop);
    } catch {
      setPairError(t('remoteScan.phone.switchFailed'));
    } finally {
      setSwitching(false);
    }
  };

  const submitManual = async (event) => {
    event.preventDefault();
    const code = cleanBarcode(manualCode);
    if (!code) return;
    setManualCode('');
    await sendCode(code);
  };

  // ── Not paired yet ──────────────────────────────────────────────
  if (!pairCode) {
    return (
      <div className="mx-auto max-w-md space-y-5 px-1 py-2">
        <div className="card space-y-4 p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-200">
              <Monitor size={22} />
            </span>
            <div>
              <h1 className="text-lg font-semibold text-ink dark:text-slate-100">{t('remoteScan.phone.title')}</h1>
              <p className="text-sm text-secondary-500">{t('remoteScan.phone.intro')}</p>
            </div>
          </div>
          <button type="button" className="btn-primary w-full gap-2" onClick={() => setPairScannerOpen(true)}>
            <QrCode size={18} />
            {t('remoteScan.phone.scanPcCode')}
          </button>
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              pairFrom(typedPair);
            }}
          >
            <label className="label" htmlFor="pair-code">{t('remoteScan.phone.orTypeCode')}</label>
            <div className="flex gap-2">
              <input
                id="pair-code"
                className="input h-12 flex-1 font-mono text-lg uppercase tracking-[0.2em]"
                value={typedPair}
                onChange={(event) => setTypedPair(event.target.value)}
                placeholder="ABC 234"
                autoCapitalize="characters"
                autoComplete="off"
                maxLength={9}
              />
              <button type="submit" className="btn-secondary h-12 px-4">{t('remoteScan.phone.connect')}</button>
            </div>
            {pairError ? <p className="text-sm text-rose-600 dark:text-rose-300">{pairError}</p> : null}
          </form>
          <p className="text-xs text-secondary-500">{t('remoteScan.phone.where')}</p>
        </div>
        {pairScannerOpen ? (
          <Suspense fallback={null}>
            <CameraScannerDialog
              isOpen
              onClose={() => setPairScannerOpen(false)}
              title={t('remoteScan.phone.scanPcCode')}
              hint={t('remoteScan.phone.scanPcCodeHint')}
              onDetected={(text) => (
                pairFrom(text)
                  ? { tone: 'success', title: t('remoteScan.phone.paired'), close: true }
                  : { tone: 'error', title: t('remoteScan.phone.badCode'), detail: t('remoteScan.phone.scanPcCodeHint') }
              )}
            />
          </Suspense>
        ) : null}
      </div>
    );
  }

  // ── Paired to a different shop than this phone is on ────────────
  if (wrongShop) {
    return (
      <div className="mx-auto max-w-md px-1 py-2">
        <div className="card space-y-4 p-5">
          <p className="flex items-start gap-2 text-sm text-amber-800 dark:text-amber-200">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            {targetShop
              ? t('remoteScan.phone.otherShop', { shop: targetShop.name || targetShop.businessName || '' })
              : t('remoteScan.phone.otherShopUnknown')}
          </p>
          {targetShop ? (
            <button type="button" className="btn-primary w-full" onClick={switchShop} disabled={switching}>
              {switching ? <Loader2 size={16} className="mr-2 animate-spin" /> : null}
              {t('remoteScan.phone.switchShop')}
            </button>
          ) : null}
          {pairError ? <p className="text-sm text-rose-600 dark:text-rose-300">{pairError}</p> : null}
          <button type="button" className="btn-ghost w-full" onClick={unpair}>{t('remoteScan.phone.disconnect')}</button>
        </div>
      </div>
    );
  }

  // ── Paired ──────────────────────────────────────────────────────
  let statusLine;
  if (relayStatus === 'unavailable') {
    statusLine = { tone: 'warning', Icon: AlertTriangle, text: t('remoteScan.unavailable') };
  } else if (relayStatus === 'offline') {
    statusLine = { tone: 'muted', Icon: WifiOff, text: t('remoteScan.offline') };
  } else if (pcClosed) {
    statusLine = { tone: 'warning', Icon: Unplug, text: t('remoteScan.phone.pcStopped') };
  } else if (pcReady) {
    statusLine = { tone: 'ok', Icon: CheckCircle2, text: t('remoteScan.phone.connected') };
  } else {
    statusLine = { tone: 'muted', Icon: Loader2, text: t('remoteScan.phone.waitingForPc'), spin: true };
  }
  const statusClass = {
    ok: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200',
    warning: 'bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200',
    muted: 'bg-secondary-100 text-secondary-700 dark:bg-slate-800 dark:text-slate-200',
  }[statusLine.tone];

  return (
    <div className="mx-auto max-w-md space-y-4 px-1 py-2">
      <div className="card space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-ink dark:text-slate-100">{t('remoteScan.phone.title')}</h1>
            <p className="font-mono text-sm tracking-[0.15em] text-secondary-500">{`${pairCode.slice(0, 3)} ${pairCode.slice(3)}`}</p>
          </div>
          <button type="button" className="btn-ghost gap-1.5 text-sm" onClick={unpair}>
            <Unplug size={16} />
            {t('remoteScan.phone.disconnect')}
          </button>
        </div>
        <p className={`flex items-start gap-2 rounded-2xl px-3 py-2.5 text-sm ${statusClass}`}>
          <statusLine.Icon size={16} className={`mt-0.5 shrink-0 ${statusLine.spin ? 'animate-spin' : ''}`} />
          {statusLine.text}
        </p>
        <button
          type="button"
          className="btn-primary h-14 w-full gap-2 text-base"
          onClick={() => setScannerOpen(true)}
          disabled={relayStatus === 'unavailable'}
        >
          <ScanBarcode size={20} />
          {t('remoteScan.phone.startScanning')}
        </button>
        <form className="flex gap-2" onSubmit={submitManual}>
          <input
            className="input h-11 flex-1"
            value={manualCode}
            onChange={(event) => setManualCode(event.target.value)}
            placeholder={t('remoteScan.phone.typeItemCode')}
            aria-label={t('remoteScan.phone.typeItemCode')}
            autoComplete="off"
          />
          <button type="submit" className="btn-secondary h-11 px-3" disabled={!cleanBarcode(manualCode) || relayStatus === 'unavailable'} aria-label={t('remoteScan.phone.send')}>
            <Send size={16} />
          </button>
        </form>
      </div>

      {recent.length ? (
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-secondary-500">{t('remoteScan.phone.sent')}</p>
          <ul className="mt-2 divide-y divide-secondary-100 dark:divide-slate-800">
            {recent.map((item) => {
              const { Icon, className } = TONES[item.tone] || TONES.success;
              return (
                <li key={item.scanId} className="flex items-start gap-2 py-2 text-sm">
                  <Icon size={16} className={`mt-0.5 shrink-0 ${className}`} />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink dark:text-slate-100">{item.title}</span>
                    {item.detail ? <span className="block truncate text-xs text-secondary-500">{item.detail}</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {scannerOpen ? (
        <Suspense fallback={null}>
          <CameraScannerDialog
            isOpen
            continuous
            onClose={() => setScannerOpen(false)}
            title={t('remoteScan.phone.scannerTitle')}
            hint={t('remoteScan.phone.scannerHint')}
            onDetected={sendCode}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
