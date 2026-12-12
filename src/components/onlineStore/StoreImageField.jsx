import { useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { api, API_BASE } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { storeErrorText } from '@/lib/onlineStore/access.js';

/** The website loads pictures from another address, so links must be full. */
export function absoluteUrl(url) {
  const value = String(url || '').trim();
  if (!value || /^https?:\/\//i.test(value)) return value;
  return `${API_BASE}${value.startsWith('/') ? '' : '/'}${value}`;
}

/**
 * A picture for the website: upload one or paste a link. `upload` defaults
 * to the normal attachment upload and must resolve to the picture's link.
 */
export default function StoreImageField({ id, label, hint = '', value, onChange, disabled = false, upload = null, onError }) {
  const { t } = useI18n();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const url = upload
        ? await upload(file)
        : await api.uploadAttachment(file).then((result) => result?.url || result?.path || result?.filePath || '');
      if (url) onChange(absoluteUrl(url));
    } catch (err) {
      onError?.(storeErrorText(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="mt-1 flex items-center gap-2">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-secondary-200 bg-mist dark:border-slate-700 dark:bg-slate-900">
          {value ? <img src={value} alt="" className="h-full w-full object-contain" /> : <ImagePlus size={16} className="text-secondary-400" />}
        </div>
        <input
          id={id}
          className="input min-w-0 flex-1"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="https://"
          disabled={disabled}
        />
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleFile} />
        <button type="button" className="btn-secondary shrink-0" onClick={() => fileRef.current?.click()} disabled={disabled || busy}>
          {busy ? t('onlineOrders.store.uploading') : t('onlineOrders.store.upload')}
        </button>
        {value && !disabled ? (
          <button type="button" className="btn-ghost shrink-0 px-2" onClick={() => onChange('')} aria-label={t('onlineOrders.store.remove')}>
            <X size={16} />
          </button>
        ) : null}
      </div>
      {hint ? <p className="mt-1 text-xs text-secondary-500">{hint}</p> : null}
    </div>
  );
}
