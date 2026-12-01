import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, PackageX, Smartphone, WifiOff } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import { useI18n } from '@/lib/i18n.jsx';
import { api } from '@/lib/api';
import { qrSvg } from '@/lib/remoteScanner/qrCode';
import { relayAvailable } from '@/lib/remoteScanner/relay';

// The button is for PCs; phones scan with their own camera button.
function isWideScreen() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(min-width: 768px)').matches
    : false;
}

const TONE_ICON = {
  success: { Icon: CheckCircle2, className: 'text-emerald-600 dark:text-emerald-300' },
  warning: { Icon: AlertTriangle, className: 'text-amber-600 dark:text-amber-300' },
  error: { Icon: PackageX, className: 'text-rose-600 dark:text-rose-300' },
};

function formatCode(code) {
  return code ? `${code.slice(0, 3)} ${code.slice(3)}` : '';
}

/**
 * "Phone scanner" for a PC screen: shows a QR code a phone scans to pair,
 * then lists the paired phones and what they scanned. `remote` comes from
 * useRemoteScanner.
 */
export default function PhoneScannerButton({ remote, className = '' }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // Hidden until the server is known to carry scans (and while a pairing
  // from before is still on, so it can be stopped).
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!isWideScreen()) return undefined;
    let active = true;
    relayAvailable(api).then((yes) => {
      if (active) setAvailable(yes);
    });
    return () => {
      active = false;
    };
  }, []);
  const qr = useMemo(() => {
    if (!remote.link) return '';
    try {
      return qrSvg(remote.link);
    } catch {
      return '';
    }
  }, [remote.link]);

  const openDialog = () => {
    remote.start();
    setOpen(true);
  };

  if (!available && !remote.active) return null;

  const connected = remote.phones.length;
  const footer = (
    <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-between">
      <button type="button" className="btn-ghost text-rose-600 dark:text-rose-300" onClick={() => { remote.stop(); setOpen(false); }}>
        {t('remoteScan.stop')}
      </button>
      <button type="button" className="btn-primary" onClick={() => setOpen(false)}>
        {t('remoteScan.keepOn')}
      </button>
    </div>
  );

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        className={`btn-secondary relative inline-flex items-center justify-center gap-1.5 ${className}`}
        title={t('remoteScan.buttonHint')}
      >
        <Smartphone size={16} />
        <span>{t('remoteScan.button')}</span>
        {remote.active ? (
          <span
            className={`ml-0.5 inline-flex h-2.5 w-2.5 rounded-full ${connected ? 'bg-emerald-500' : 'bg-amber-400'}`}
            aria-label={connected ? t('remoteScan.connectedCount', { count: connected }) : t('remoteScan.waiting')}
          />
        ) : null}
      </button>

      <Dialog isOpen={open} onClose={() => setOpen(false)} title={t('remoteScan.title')} footer={footer}>
        <div className="space-y-4">
          {remote.relayStatus === 'unavailable' ? (
            <p className="flex items-start gap-2 rounded-2xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              {t('remoteScan.unavailable')}
            </p>
          ) : remote.relayStatus === 'offline' ? (
            <p className="flex items-start gap-2 rounded-2xl bg-secondary-100 px-3 py-2.5 text-sm text-secondary-700 dark:bg-slate-800 dark:text-slate-200">
              <WifiOff size={16} className="mt-0.5 shrink-0" />
              {t('remoteScan.offline')}
            </p>
          ) : null}

          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            {qr ? (
              <div
                className="h-48 w-48 shrink-0 rounded-2xl bg-white p-1 ring-1 ring-secondary-200 [&>svg]:h-full [&>svg]:w-full"
                role="img"
                aria-label={t('remoteScan.qrLabel')}
                // Built from our own pairing link only.
                dangerouslySetInnerHTML={{ __html: qr }}
              />
            ) : null}
            <div className="min-w-0 space-y-3 text-sm text-secondary-700 dark:text-slate-300">
              <ol className="list-decimal space-y-1.5 pl-5">
                <li>{t('remoteScan.step1')}</li>
                <li>{t('remoteScan.step2')}</li>
                <li>{t('remoteScan.step3')}</li>
              </ol>
              <div>
                <p className="text-xs text-secondary-500">{t('remoteScan.orType')}</p>
                <p className="mt-1 font-mono text-2xl font-bold tracking-[0.2em] text-ink dark:text-slate-100">{formatCode(remote.code)}</p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-secondary-200/80 p-3 dark:border-slate-800">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-secondary-500">{t('remoteScan.phones')}</p>
            {connected ? (
              <ul className="mt-2 space-y-1">
                {remote.phones.map((phone) => (
                  <li key={phone.id} className="flex items-center gap-2 text-sm font-semibold text-ink dark:text-slate-100">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    {phone.device}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-secondary-500">{t('remoteScan.waiting')}</p>
            )}
            {remote.recent.length ? (
              <ul className="mt-3 space-y-1.5 border-t border-secondary-100 pt-3 dark:border-slate-800">
                {remote.recent.map((scan) => {
                  const { Icon, className } = TONE_ICON[scan.tone] || TONE_ICON.success;
                  return (
                    <li key={scan.scanId} className="flex items-start gap-2 text-sm">
                      <Icon size={16} className={`mt-0.5 shrink-0 ${className}`} />
                      <span className="min-w-0">
                        <span className="font-semibold text-ink dark:text-slate-100">{scan.title}</span>
                        {scan.detail ? <span className="text-secondary-500"> · {scan.detail}</span> : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        </div>
      </Dialog>
    </>
  );
}
