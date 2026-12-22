import { useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { storeErrorText } from '@/lib/onlineStore/access.js';
import { imageIsSmall, isValidLink } from '@/lib/onlineStore/content.js';
import { absoluteUrl } from '@/components/onlineStore/StoreImageField.jsx';

const charCount = (value) => [...String(value || '')].length;

/** "12/80", red when over the limit. */
export function CharCounter({ value, max, id }) {
  const { t } = useI18n();
  if (!max) return null;
  const count = charCount(value);
  const over = count > max;
  return (
    <span
      id={id}
      className={`shrink-0 text-[11px] tabular-nums ${over ? 'font-semibold text-rose-600' : 'text-secondary-400'}`}
      title={over ? t('storefrontContent.overLimit', { count: count - max }) : undefined}
    >
      {count}/{max}
    </span>
  );
}

export function FieldError({ message, id }) {
  if (!message) return null;
  return <p id={id} className="mt-1 text-xs font-medium text-rose-600" role="alert">{message}</p>;
}

/**
 * A text box with a live character counter and, when `withNepali`, its
 * optional Nepali twin underneath. `id` is the box's id (sc-banners-0-title);
 * the Nepali box gets `${id}Ne`.
 */
export function ContentTextField({
  id,
  label,
  value,
  valueNe = '',
  onChange,
  onChangeNe,
  max,
  required = false,
  multiline = false,
  placeholder = '',
  placeholderNe = '',
  hint = '',
  error = '',
  errorNe = '',
  disabled = false,
  withNepali = true,
}) {
  const { t } = useI18n();
  const Box = multiline ? 'textarea' : 'input';
  const over = max && charCount(value) > max;
  const overNe = max && charCount(valueNe) > max;
  const boxClass = (bad) => `input mt-1 w-full ${multiline ? 'min-h-[72px]' : ''} ${bad ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200' : ''}`;
  return (
    <div className="min-w-0">
      <div className="flex items-end justify-between gap-2">
        <label className="label" htmlFor={id}>
          {label}
          {required ? <span className="ml-1 text-rose-500" aria-hidden="true">*</span> : null}
        </label>
        <CharCounter value={value} max={max} id={`${id}-count`} />
      </div>
      <Box
        id={id}
        className={boxClass(over || error)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={Boolean(over || error) || undefined}
        aria-describedby={`${id}-count${error ? ` ${id}-error` : ''}`}
        aria-required={required || undefined}
      />
      {hint ? <p className="mt-1 text-[11px] text-secondary-500">{hint}</p> : null}
      <FieldError message={error} id={`${id}-error`} />
      {withNepali ? (
        <div className="mt-2">
          <div className="flex items-end justify-between gap-2">
            <label className="text-[11px] font-medium text-secondary-500" htmlFor={`${id}Ne`}>{t('storefrontContent.nepali')}</label>
            <CharCounter value={valueNe} max={max} id={`${id}Ne-count`} />
          </div>
          <Box
            id={`${id}Ne`}
            lang="ne"
            className={boxClass(overNe || errorNe)}
            value={valueNe}
            onChange={(event) => onChangeNe(event.target.value)}
            placeholder={placeholderNe}
            disabled={disabled}
            aria-invalid={Boolean(overNe || errorNe) || undefined}
          />
          <FieldError message={errorNe} id={`${id}Ne-error`} />
        </div>
      ) : null}
    </div>
  );
}

/** A link to a page on the shop's site or a full https:// address. */
export function ContentLinkField({ id, label, value, onChange, error = '', disabled = false, required = false }) {
  const { t } = useI18n();
  const invalid = !isValidLink(value);
  const message = error || (invalid ? t('storefrontContent.linkInvalid') : '');
  return (
    <div className="min-w-0">
      <label className="label" htmlFor={id}>
        {label || t('storefrontContent.linkLabel')}
        {required ? <span className="ml-1 text-rose-500" aria-hidden="true">*</span> : null}
      </label>
      <input
        id={id}
        className={`input mt-1 w-full ${message ? 'border-rose-400' : ''}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="/category/shoes"
        disabled={disabled}
        inputMode="url"
        autoComplete="off"
        aria-invalid={Boolean(message) || undefined}
      />
      <p className="mt-1 text-[11px] text-secondary-500">{t('storefrontContent.linkHelp')}</p>
      <FieldError message={message} />
    </div>
  );
}

/**
 * A picture uploaded with POST /api/uploads/media. Keeps { url, width, height };
 * a friendly note shows when the picture is much smaller than recommended.
 * Never blocks.
 */
export function ContentImageField({
  id,
  label,
  value,
  onChange,
  hint = '',
  recommended = null,
  tall = false,
  required = false,
  error = '',
  warning = '',
  disabled = false,
}) {
  const { t } = useI18n();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setUploadError('');
    try {
      const result = await api.uploadMedia(file);
      const url = result?.url || result?.path || '';
      if (!url) throw new Error('');
      const width = Number(result?.width);
      const height = Number(result?.height);
      onChange({
        url: absoluteUrl(url),
        ...(width > 0 ? { width } : {}),
        ...(height > 0 ? { height } : {}),
      });
    } catch (err) {
      setUploadError(storeErrorText(err, t) || t('inventory.media.errors.uploadFailed'));
    } finally {
      setBusy(false);
    }
  };

  const small = imageIsSmall(value, recommended)
    ? t('storefrontContent.images.small', {
      width: value.width,
      height: value.height,
      recWidth: recommended.width,
      recHeight: recommended.height,
    })
    : '';
  const note = warning || small;

  return (
    <div className="min-w-0">
      <p className="label" id={`${id}-label`}>
        {label}
        {required ? <span className="ml-1 text-rose-500" aria-hidden="true">*</span> : null}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <div
          className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-mist dark:bg-slate-900 ${
            tall ? 'h-24 w-20' : 'h-20 w-40'
          } ${error ? 'border-rose-400' : 'border-secondary-200 dark:border-slate-700'}`}
        >
          {value?.url ? <img src={value.url} alt="" className="h-full w-full object-cover" /> : <ImagePlus size={20} className="text-secondary-400" />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleFile} />
          <button
            id={id}
            type="button"
            className="btn-secondary"
            onClick={() => fileRef.current?.click()}
            disabled={disabled || busy}
            aria-describedby={`${id}-label`}
          >
            {busy
              ? t('storefrontContent.images.uploading')
              : value?.url ? t('storefrontContent.images.replace') : t('storefrontContent.images.upload')}
          </button>
          {value?.url && !disabled ? (
            <button type="button" className="btn-ghost px-2" onClick={() => onChange(null)} aria-label={t('storefrontContent.images.remove')} title={t('storefrontContent.images.remove')}>
              <X size={16} />
            </button>
          ) : null}
          {value?.width && value?.height ? (
            <span className="text-[11px] tabular-nums text-secondary-500">
              {t('storefrontContent.images.size', { width: value.width, height: value.height })}
            </span>
          ) : null}
        </div>
      </div>
      {hint ? <p className="mt-1 text-[11px] text-secondary-500">{hint}</p> : null}
      {note ? <p className="mt-1 rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">{note}</p> : null}
      <FieldError message={error || uploadError} />
    </div>
  );
}
