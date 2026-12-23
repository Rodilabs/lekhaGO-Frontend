import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import Notice from '@/components/ui/Notice';
import { useI18n } from '@/lib/i18n';
import {
  canUseReceiptPrinter,
  connectReceiptPrinter,
  forgetReceiptPrinter,
  printTestSlip,
  readReceiptPaper,
  saveReceiptPaper,
  savedReceiptPrinter,
} from '@/lib/print/receiptPrinter';

const CHANGE_EVENT = 'mms-receipt-printer-change';

function announceChange() {
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** The receipt printer remembered on this device, kept up to date. */
export function useSavedReceiptPrinter() {
  const [saved, setSaved] = useState(() => savedReceiptPrinter());
  useEffect(() => {
    const refresh = () => setSaved(savedReceiptPrinter());
    window.addEventListener(CHANGE_EVENT, refresh);
    return () => window.removeEventListener(CHANGE_EVENT, refresh);
  }, []);
  return saved;
}

/**
 * A small button that opens the receipt printer panel: connect over USB or
 * a COM port, pick the paper width, print a test slip, or forget it.
 */
export default function ReceiptPrinterButton({ className = 'btn-ghost', compact = false }) {
  const { t } = useI18n();
  const saved = useSavedReceiptPrinter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [paper, setPaper] = useState(() => readReceiptPaper());
  const supported = canUseReceiptPrinter();
  const hasSerial = typeof navigator !== 'undefined' && Boolean(navigator.serial?.requestPort);
  const hasUsb = typeof navigator !== 'undefined' && Boolean(navigator.usb?.requestDevice);

  const errorText = (err) => {
    const key = `receiptPrinter.errors.${err?.code || 'connectFailed'}`;
    const text = t(key);
    return text === key ? t('receiptPrinter.errors.connectFailed') : text;
  };

  const connect = async (type) => {
    setBusy(type);
    setError('');
    setMessage('');
    try {
      const connection = await connectReceiptPrinter(type);
      if (connection) announceChange();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy('');
    }
  };

  const test = async () => {
    setBusy('test');
    setError('');
    setMessage('');
    try {
      await printTestSlip(['PasalManager', t('receiptPrinter.testLine1'), t('receiptPrinter.testLine2')]);
      setMessage(t('receiptPrinter.testSent'));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy('');
    }
  };

  const forget = async () => {
    setBusy('forget');
    setError('');
    setMessage('');
    await forgetReceiptPrinter();
    announceChange();
    setBusy('');
  };

  const choosePaper = (value) => {
    setPaper(value);
    saveReceiptPaper(value);
  };

  const label = saved ? t('receiptPrinter.buttonConnected', { name: saved.name || 'USB' }) : t('receiptPrinter.button');

  return (
    <>
      <button
        type="button"
        className={`${className} inline-flex items-center gap-2`}
        onClick={() => setOpen(true)}
        title={label}
      >
        <Printer size={16} className={saved ? 'text-emerald-600' : ''} />
        {compact ? null : <span className="max-w-[12rem] truncate">{label}</span>}
      </button>
      <Dialog
        isOpen={open}
        onClose={() => setOpen(false)}
        title={t('receiptPrinter.title')}
        size="md"
        footer={
          <div className="flex w-full justify-end">
            <button type="button" className="btn-primary" onClick={() => setOpen(false)}>
              {t('receiptPrinter.done')}
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-sm">
          <p className="text-ink-light dark:text-slate-300">{t('receiptPrinter.intro')}</p>

          {!supported ? <Notice tone="error" title={t('receiptPrinter.unsupported')} /> : null}
          {error ? <Notice tone="error" title={error} /> : null}
          {message ? <Notice tone="success" title={message} /> : null}

          <div className="rounded-2xl border border-secondary-200 p-3 dark:border-slate-700">
            <p className={saved ? 'font-semibold text-emerald-700 dark:text-emerald-300' : 'text-ink-light dark:text-slate-300'}>
              {saved ? t('receiptPrinter.connected', { name: saved.name || 'USB' }) : t('receiptPrinter.notConnected')}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {hasUsb ? (
                <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => connect('usb')}>
                  {t('receiptPrinter.connectUsb')}
                </button>
              ) : null}
              {hasSerial ? (
                <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => connect('serial')}>
                  {t('receiptPrinter.connectSerial')}
                </button>
              ) : null}
              {saved ? (
                <>
                  <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={test}>
                    {busy === 'test' ? t('receiptPrinter.printing') : t('receiptPrinter.test')}
                  </button>
                  <button type="button" className="btn-ghost text-rose-600" disabled={Boolean(busy)} onClick={forget}>
                    {t('receiptPrinter.forget')}
                  </button>
                </>
              ) : null}
            </div>
          </div>

          <div>
            <p className="label">{t('receiptPrinter.paper')}</p>
            <div className="mt-1 flex gap-2">
              {[80, 58].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={paper === value ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => choosePaper(value)}
                >
                  {t(`receiptPrinter.paper${value}`)}
                </button>
              ))}
            </div>
          </div>

          <details className="rounded-2xl bg-secondary-50 p-3 dark:bg-slate-800/60">
            <summary className="cursor-pointer font-semibold">{t('receiptPrinter.helpTitle')}</summary>
            <ul className="mt-2 list-disc space-y-2 pl-5 text-ink-light dark:text-slate-300">
              <li>{t('receiptPrinter.helpWindows')}</li>
              <li>{t('receiptPrinter.helpAndroid')}</li>
              <li>{t('receiptPrinter.helpMac')}</li>
            </ul>
          </details>
        </div>
      </Dialog>
    </>
  );
}
