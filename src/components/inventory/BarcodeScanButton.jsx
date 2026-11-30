import { lazy, Suspense, useState } from 'react';
import { ScanBarcode } from 'lucide-react';
import { useI18n } from '@/lib/i18n.jsx';

// The camera scanner and its barcode reader load only when first opened.
const CameraScannerDialog = lazy(() => import('./CameraScannerDialog.jsx'));

/**
 * A button that opens the camera scanner.
 *
 * - `variant="icon"`: a square icon button that sits beside a field.
 * - `variant="button"`: an icon and a label, for toolbars.
 *
 * `onDetected(code)` gets each scanned code and may return
 * `{ tone, title, detail, close }` to show what happened in the scanner.
 */
export default function BarcodeScanButton({
  onDetected,
  continuous = false,
  title,
  hint,
  label,
  variant = 'icon',
  className = '',
  disabled = false,
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const text = label || t('barcode.scan');

  const baseClass =
    variant === 'icon'
      ? 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-secondary-200 bg-white text-primary-700 shadow-2xs transition hover:border-primary-300 hover:bg-primary-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-primary-200 dark:hover:bg-primary-900/30'
      : 'btn-secondary inline-flex items-center justify-center gap-1.5';

  return (
    <>
      <button
        type="button"
        className={`${baseClass} ${className}`}
        onClick={() => setOpen(true)}
        disabled={disabled}
        aria-label={text}
        title={text}
      >
        <ScanBarcode size={variant === 'icon' ? 20 : 16} />
        {variant === 'icon' ? null : <span>{text}</span>}
      </button>
      {open ? (
        <Suspense fallback={null}>
          <CameraScannerDialog
            isOpen={open}
            onClose={() => setOpen(false)}
            onDetected={onDetected}
            continuous={continuous}
            title={title}
            hint={hint}
          />
        </Suspense>
      ) : null}
    </>
  );
}
