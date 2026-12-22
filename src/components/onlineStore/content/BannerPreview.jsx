import { useState } from 'react';
import { useI18n } from '@/lib/i18n.jsx';

function Toggle({ options, value, onChange, label }) {
  return (
    <div className="inline-flex rounded-full border border-secondary-200 p-0.5 dark:border-slate-700" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
            value === option.value ? 'bg-primary text-white' : 'text-secondary-600 hover:text-primary dark:text-secondary-300'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The slide as a shop website draws it: the picture, a dark gradient over
 * the left side and white text on it. Nepali falls back to English, like
 * the website does.
 */
export default function BannerPreview({ banner }) {
  const { t } = useI18n();
  const [device, setDevice] = useState('wide');
  const [language, setLanguage] = useState('en');
  const pick = (field) => {
    const english = String(banner?.[field] || '').trim();
    if (language !== 'ne') return english;
    return String(banner?.[`${field}Ne`] || '').trim() || english;
  };
  const phone = device === 'phone';
  const image = phone ? banner?.mobileImage || banner?.image : banner?.image;
  const eyebrow = pick('eyebrow');
  const title = pick('title');
  const subtitle = pick('subtitle');
  const button = pick('buttonLabel');

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-secondary-500">{t('storefrontContent.preview.title')}</p>
        <div className="flex flex-wrap gap-2">
          <Toggle
            label={t('storefrontContent.preview.title')}
            value={device}
            onChange={setDevice}
            options={[
              { value: 'wide', label: t('storefrontContent.preview.wide') },
              { value: 'phone', label: t('storefrontContent.preview.phone') },
            ]}
          />
          <Toggle
            label={t('storefrontContent.nepali')}
            value={language}
            onChange={setLanguage}
            options={[
              { value: 'en', label: t('storefrontContent.preview.english') },
              { value: 'ne', label: t('storefrontContent.preview.nepali') },
            ]}
          />
        </div>
      </div>
      <div className={phone ? 'flex justify-center' : ''}>
        <div
          className={`relative overflow-hidden rounded-2xl bg-secondary-800 ${phone ? 'aspect-[4/5] w-full max-w-[240px]' : 'aspect-[2/1] w-full'}`}
          lang={language}
        >
          {image?.url ? (
            <img src={image.url} alt="" className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-xs text-white/70">
              {t('storefrontContent.preview.noImage')}
            </p>
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/40 to-transparent" aria-hidden="true" />
          <div className={`absolute inset-y-0 left-0 flex flex-col justify-center text-white ${phone ? 'w-[85%] gap-1.5 p-4' : 'w-[60%] gap-2 p-5 sm:p-8'}`}>
            {eyebrow ? <p className={`font-semibold uppercase tracking-widest text-white/80 ${phone ? 'text-[9px]' : 'text-[10px] sm:text-xs'}`}>{eyebrow}</p> : null}
            {title ? <p className={`font-serif font-semibold leading-tight ${phone ? 'text-lg' : 'text-xl sm:text-3xl'}`}>{title}</p> : null}
            {subtitle ? <p className={`text-white/85 ${phone ? 'text-[11px]' : 'text-xs sm:text-sm'}`}>{subtitle}</p> : null}
            {button ? (
              <span className={`mt-1 inline-flex w-fit rounded-full bg-white font-semibold text-secondary-900 ${phone ? 'px-3 py-1 text-[10px]' : 'px-4 py-1.5 text-xs sm:text-sm'}`}>
                {button}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
