import { useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import FormSectionCard from '@/components/ui/FormSectionCard.jsx';
import Switch from '@/components/ui/Switch.jsx';
import StoreImageField from '@/components/onlineStore/StoreImageField.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import {
  CATALOG_KINDS,
  COLOR_MODES,
  CONTACT_FIELDS,
  NE_TEXT_FIELDS,
  SOCIAL_FIELDS,
  TRACKING_FIELDS,
} from '@/lib/onlineStore/access.js';

const IMAGE_FIELDS = ['logoUrl', 'logoDarkUrl', 'iconUrl', 'heroImageUrl'];
const COLOR_FIELDS = ['primaryColor', 'accentColor', 'accentColorDark'];
const HERO_FIELDS = ['heroEyebrow', 'heroTitle', 'heroSubtitle'];
const HEX = /^#[0-9a-f]{6}$/i;

function TextField({ id, label, value, onChange, disabled, placeholder = '', type = 'text', multiline = false }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea id={id} className="input mt-1 min-h-[72px]" value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} placeholder={placeholder} />
      ) : (
        <input id={id} type={type} className="input mt-1" value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} placeholder={placeholder} />
      )}
    </div>
  );
}

/** Address, look, contact, social, tracking, sign-in, delivery and Nepali text of the website. */
export default function StoreWebsitePanel({ form, saved = null, setField, setSectionField, disabled = false, onError }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const live = saved?.exists ? saved : null;
  const link = String(live?.siteUrl || '').trim();

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-4">
      <FormSectionCard title={t('onlineOrders.store.sections.website')}>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-mist px-3 py-2.5 text-sm dark:bg-slate-900">
            <div className="min-w-0">
              <p className="text-xs text-secondary-500">{t('onlineOrders.store.publicLink')}</p>
              {link ? (
                <a href={link} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 truncate font-medium text-primary hover:underline">
                  {link}
                  <ExternalLink size={12} className="shrink-0" />
                </a>
              ) : (
                <p className="text-secondary-600">{live ? live.slug : t('onlineOrders.store.notSaved')}</p>
              )}
            </div>
            {link ? (
              <button type="button" className="btn-secondary gap-2" onClick={copyLink}>
                <Copy size={14} />
                {copied ? t('onlineOrders.store.copied') : t('onlineOrders.store.copy')}
              </button>
            ) : null}
          </div>

          <Switch
            id="store-is-active"
            checked={form.isActive}
            onChange={(value) => setField('isActive', value)}
            label={t('onlineOrders.store.isActive')}
            hint={t('onlineOrders.store.isActiveHint')}
            disabled={disabled}
          />

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label" htmlFor="store-slug">{t('onlineOrders.store.slug')}</label>
              <input
                id="store-slug"
                className="input mt-1 font-mono"
                value={form.slug}
                onChange={(event) => setField('slug', event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                maxLength={60}
                disabled={disabled}
              />
              <p className="mt-1 text-xs text-secondary-500">{t('onlineOrders.store.slugHint')}</p>
            </div>
            <div>
              <label className="label" htmlFor="store-catalog-kind">{t('onlineOrders.store.catalogKind')}</label>
              <select id="store-catalog-kind" className="input mt-1" value={form.catalogKind} onChange={(event) => setField('catalogKind', event.target.value)} disabled={disabled}>
                {CATALOG_KINDS.map((kind) => (
                  <option key={kind} value={kind}>{t(`onlineOrders.store.catalogKinds.${kind}`)}</option>
                ))}
              </select>
            </div>
            <TextField
              id="store-site-url"
              label={t('onlineOrders.store.siteUrl')}
              value={form.siteUrl}
              onChange={(value) => setField('siteUrl', value)}
              disabled={disabled}
              placeholder={t('onlineOrders.store.siteUrlPlaceholder')}
              type="url"
            />
            <div>
              <label className="label" htmlFor="store-domains">{t('onlineOrders.store.domains')}</label>
              <textarea
                id="store-domains"
                className="input mt-1 min-h-[72px] font-mono text-sm"
                value={form.domains}
                onChange={(event) => setField('domains', event.target.value)}
                disabled={disabled}
                placeholder="yourshop.com"
              />
              <p className="mt-1 text-xs text-secondary-500">{t('onlineOrders.store.domainsHint')}</p>
            </div>
          </div>
        </div>
      </FormSectionCard>

      <FormSectionCard title={t('onlineOrders.store.sections.look')}>
        <div className="grid gap-4 md:grid-cols-2">
          {IMAGE_FIELDS.map((field) => (
            <StoreImageField
              key={field}
              id={`store-theme-${field}`}
              label={t(`onlineOrders.store.look.${field}`)}
              value={form.theme[field]}
              onChange={(value) => setSectionField('theme', field, value)}
              disabled={disabled}
              onError={onError}
            />
          ))}
          {COLOR_FIELDS.map((field) => (
            <div key={field}>
              <label className="label" htmlFor={`store-theme-${field}`}>{t(`onlineOrders.store.look.${field}`)}</label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="color"
                  aria-label={t(`onlineOrders.store.look.${field}`)}
                  className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-secondary-200 bg-transparent p-1 dark:border-slate-700"
                  value={HEX.test(form.theme[field]) ? form.theme[field] : '#9b6835'}
                  onChange={(event) => setSectionField('theme', field, event.target.value)}
                  disabled={disabled}
                />
                <input
                  id={`store-theme-${field}`}
                  className="input min-w-0 flex-1 font-mono"
                  value={form.theme[field]}
                  onChange={(event) => setSectionField('theme', field, event.target.value)}
                  placeholder="#9b6835"
                  maxLength={7}
                  disabled={disabled}
                />
                {form.theme[field] && !disabled ? (
                  <button type="button" className="btn-ghost shrink-0 px-2 text-xs" onClick={() => setSectionField('theme', field, '')}>
                    {t('onlineOrders.store.remove')}
                  </button>
                ) : null}
              </div>
            </div>
          ))}
          <div>
            <label className="label" htmlFor="store-theme-colorMode">{t('onlineOrders.store.look.colorMode')}</label>
            <select id="store-theme-colorMode" className="input mt-1" value={form.theme.colorMode} onChange={(event) => setSectionField('theme', 'colorMode', event.target.value)} disabled={disabled}>
              {COLOR_MODES.map((mode) => (
                <option key={mode || 'default'} value={mode}>{t(`onlineOrders.store.look.colorModes.${mode || 'default'}`)}</option>
              ))}
            </select>
          </div>
          <div>
            <TextField
              id="store-theme-preset"
              label={t('onlineOrders.store.look.preset')}
              value={form.theme.preset}
              onChange={(value) => setSectionField('theme', 'preset', value)}
              disabled={disabled}
            />
            <p className="mt-1 text-xs text-secondary-500">{t('onlineOrders.store.look.presetHint')}</p>
          </div>
          {HERO_FIELDS.map((field) => (
            <div key={field} className={field === 'heroSubtitle' ? 'md:col-span-2' : ''}>
              <TextField
                id={`store-theme-${field}`}
                label={t(`onlineOrders.store.look.${field}`)}
                value={form.theme[field]}
                onChange={(value) => setSectionField('theme', field, value)}
                disabled={disabled}
                multiline={field === 'heroSubtitle'}
              />
            </div>
          ))}
        </div>
      </FormSectionCard>

      <FormSectionCard title={t('onlineOrders.store.sections.contact')} hint={t('onlineOrders.store.contactHint')}>
        <div className="grid gap-4 md:grid-cols-2">
          {CONTACT_FIELDS.map((field) => (
            <TextField
              key={field}
              id={`store-contact-${field}`}
              label={t(`onlineOrders.store.contact.${field}`)}
              value={form.contact[field]}
              onChange={(value) => setSectionField('contact', field, value)}
              disabled={disabled}
              type={field === 'email' ? 'email' : field === 'mapUrl' ? 'url' : 'text'}
            />
          ))}
        </div>
      </FormSectionCard>

      <FormSectionCard title={t('onlineOrders.store.sections.social')}>
        <div className="grid gap-4 md:grid-cols-2">
          {SOCIAL_FIELDS.map((field) => (
            <TextField
              key={field}
              id={`store-social-${field}`}
              label={t(`onlineOrders.store.social.${field}`)}
              value={form.social[field]}
              onChange={(value) => setSectionField('social', field, value)}
              disabled={disabled}
              placeholder={field === 'viber' ? '98XXXXXXXX' : 'https://'}
            />
          ))}
        </div>
      </FormSectionCard>

      <FormSectionCard title={t('onlineOrders.store.sections.delivery')}>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            id="store-flat-fee"
            label={t('onlineOrders.store.flatFee')}
            value={form.flatFee}
            onChange={(value) => setField('flatFee', value)}
            disabled={disabled}
            type="number"
            placeholder="0"
          />
          <div>
            <TextField
              id="store-free-above"
              label={t('onlineOrders.store.freeAbove')}
              value={form.freeAbove}
              onChange={(value) => setField('freeAbove', value)}
              disabled={disabled}
              type="number"
            />
            <p className="mt-1 text-xs text-secondary-500">{t('onlineOrders.store.freeAboveHint')}</p>
          </div>
        </div>
      </FormSectionCard>

      <FormSectionCard title={t('onlineOrders.store.sections.nepali')} hint={t('onlineOrders.store.nepaliHint')}>
        <div className="grid gap-4 md:grid-cols-2">
          {NE_TEXT_FIELDS.map((field) => (
            <div key={field} className={field === 'heroSubtitle' ? 'md:col-span-2' : ''}>
              <TextField
                id={`store-ne-${field}`}
                label={t(`onlineOrders.store.look.${field}`)}
                value={form.ne[field]}
                onChange={(value) => setSectionField('ne', field, value)}
                disabled={disabled}
                multiline={field === 'heroSubtitle'}
              />
            </div>
          ))}
        </div>
      </FormSectionCard>

      <FormSectionCard title={t('onlineOrders.store.sections.tracking')} hint={t('onlineOrders.store.trackingHint')}>
        <div className="grid gap-4 md:grid-cols-2">
          {TRACKING_FIELDS.map((field) => (
            <TextField
              key={field}
              id={`store-tracking-${field}`}
              label={t(`onlineOrders.store.tracking.${field}`)}
              value={form.tracking[field]}
              onChange={(value) => setSectionField('tracking', field, value)}
              disabled={disabled}
            />
          ))}
        </div>
      </FormSectionCard>

      <FormSectionCard title={t('onlineOrders.store.sections.signIn')}>
        <TextField
          id="store-google-client-id"
          label={t('onlineOrders.store.googleClientId')}
          value={form.googleClientId}
          onChange={(value) => setField('googleClientId', value)}
          disabled={disabled}
          placeholder="1234567890-abc.apps.googleusercontent.com"
        />
        <p className="mt-1 text-xs text-secondary-500">{t('onlineOrders.store.googleClientIdHint')}</p>
      </FormSectionCard>
    </div>
  );
}
