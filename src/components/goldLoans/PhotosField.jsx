import { useRef, useState } from 'react';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { absoluteUrl } from '@/components/onlineStore/StoreImageField.jsx';
import { goldLoanErrorText } from '@/lib/goldLoans/access';

const MAX_PHOTOS = 10;

/** Photo thumbnails, each opening full size. */
export function PhotoStrip({ photos = [], size = 'h-14 w-14' }) {
  const list = Array.isArray(photos) ? photos.filter(Boolean) : [];
  if (!list.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {list.map((url) => (
        <a key={url} href={url} target="_blank" rel="noreferrer" className={`${size} overflow-hidden rounded-lg border border-secondary-200 bg-mist`}>
          <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
        </a>
      ))}
    </div>
  );
}

/**
 * Photos for a piece of gold or an ID. Each is uploaded first with the shop's
 * media upload; the field keeps the full http(s) links the server wants.
 */
export default function PhotosField({ id, label, value = [], onChange, disabled = false }) {
  const { t } = useI18n();
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const photos = Array.isArray(value) ? value : [];

  const handleFile = async (event) => {
    const files = [...(event.target.files || [])];
    event.target.value = '';
    if (!files.length) return;
    setBusy(true);
    setError('');
    const added = [];
    try {
      for (const file of files.slice(0, MAX_PHOTOS - photos.length)) {
        const result = await api.uploadMedia(file);
        const url = absoluteUrl(result?.url || result?.path || '');
        if (url) added.push(url);
      }
    } catch (err) {
      setError(goldLoanErrorText(err, t('inventory.media.errors.uploadFailed')));
    } finally {
      if (added.length) onChange?.([...photos, ...added].slice(0, MAX_PHOTOS));
      setBusy(false);
    }
  };

  return (
    <div>
      {label ? <p className="label">{label}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {photos.map((url) => (
          <div key={url} className="relative h-20 w-20 overflow-hidden rounded-xl border border-secondary-200 bg-mist">
            <img src={url} alt="" className="h-full w-full object-cover" />
            {!disabled ? (
              <button
                type="button"
                className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white"
                aria-label={t('goldLoans.items.photoRemove')}
                onClick={() => onChange?.(photos.filter((entry) => entry !== url))}
              >
                <X size={12} />
              </button>
            ) : null}
          </div>
        ))}
        {!disabled && photos.length < MAX_PHOTOS ? (
          <button
            type="button"
            className="flex h-20 min-w-20 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-secondary-300 px-3 text-xs font-semibold text-secondary-600 transition hover:border-primary hover:bg-primary/5 hover:text-primary"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
          >
            {busy ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <ImagePlus size={20} aria-hidden />}
            {busy ? t('goldLoans.items.photoUploading') : t('goldLoans.items.photoUpload')}
          </button>
        ) : null}
        <input
          id={id}
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleFile}
        />
      </div>
      {error ? <p className="mt-1 text-xs text-rose-600">{error}</p> : null}
    </div>
  );
}
