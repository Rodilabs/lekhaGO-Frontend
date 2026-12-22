import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import FlexibleDateInput from '@/components/form/FlexibleDateInput.jsx';
import Switch from '@/components/ui/Switch.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import { SERVICE_CONTACTS, TEXT_LIMITS, moveItem, newKey } from '@/lib/onlineStore/content.js';
import BannerPreview from './BannerPreview.jsx';
import { ContentImageField, ContentLinkField, ContentTextField, FieldError } from './fields.jsx';
import { IconPicker } from './StoreIcon.jsx';

/** Props every editor gets: item, index, update(patch), disabled, err(field), warn(field), idFor(field). */
const editorIds = (list, index) => (field) => `sc-${list}-${index}-${field}`;

/** Text with its Nepali twin, wired to an item. */
function TextPair({ item, update, field, list, index, err, disabled, ...rest }) {
  const id = editorIds(list, index)(field);
  return (
    <ContentTextField
      id={id}
      value={item[field] || ''}
      valueNe={item[`${field}Ne`] || ''}
      onChange={(value) => update({ [field]: value })}
      onChangeNe={(value) => update({ [`${field}Ne`]: value })}
      max={TEXT_LIMITS[list][field]}
      error={err(field)}
      errorNe={err(`${field}Ne`)}
      disabled={disabled}
      {...rest}
    />
  );
}

export function AnnouncementEditor({ item, index, update, disabled, err }) {
  const { t } = useI18n();
  const idFor = editorIds('announcements', index);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <TextPair
        item={item} update={update} field="text" list="announcements" index={index} err={err} disabled={disabled}
        label={t('storefrontContent.fields.text')}
        required
        placeholder={index % 2 ? t('storefrontContent.placeholders.announcementAlt') : t('storefrontContent.placeholders.announcement')}
      />
      <ContentLinkField id={idFor('link')} value={item.link} onChange={(link) => update({ link })} error={err('link')} disabled={disabled} />
    </div>
  );
}

export function HighlightEditor({ item, index, update, disabled, err, icons }) {
  const { t } = useI18n();
  const idFor = editorIds('highlights', index);
  return (
    <div className="space-y-4">
      <IconPicker id={idFor('icon')} icons={icons} value={item.icon} onChange={(icon) => update({ icon })} disabled={disabled} error={err('icon')} />
      <div className="grid gap-4 md:grid-cols-2">
        <TextPair
          item={item} update={update} field="title" list="highlights" index={index} err={err} disabled={disabled}
          label={t('storefrontContent.fields.title')}
          required
          placeholder={t('storefrontContent.placeholders.highlightTitle')}
          hint={t('storefrontContent.placeholders.highlightTitleHint')}
        />
        <TextPair
          item={item} update={update} field="text" list="highlights" index={index} err={err} disabled={disabled}
          label={t('storefrontContent.fields.text')}
          required
          multiline
          placeholder={t('storefrontContent.placeholders.highlightText')}
        />
      </div>
    </div>
  );
}

function DateTimeField({ id, label, date, time, onDate, onTime, disabled, error }) {
  const { t } = useI18n();
  return (
    <div className="min-w-0">
      <label className="label" htmlFor={id}>{label}</label>
      <div className="mt-1 grid grid-cols-[minmax(0,1fr)_7.5rem] gap-2">
        <FlexibleDateInput id={id} value={date} onChange={onDate} disabled={disabled} showConvertedHint={false} />
        <input
          id={`${id}-time`}
          type="time"
          className="input"
          value={time}
          onChange={(event) => onTime(event.target.value)}
          disabled={disabled || !date}
          aria-label={`${label}: ${t('storefrontContent.fields.time')}`}
          title={t('storefrontContent.fields.time')}
        />
      </div>
      <FieldError message={error} />
    </div>
  );
}

export function BannerEditor({ item, index, update, disabled, err, warn, recommendedSizes, timeZone }) {
  const { t } = useI18n();
  const idFor = editorIds('banners', index);
  const wide = recommendedSizes?.bannerImage;
  const tall = recommendedSizes?.bannerMobileImage;
  const pairProps = { item, update, list: 'banners', index, err, disabled };
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <ContentImageField
            id={idFor('image')}
            label={t('storefrontContent.fields.image')}
            value={item.image}
            onChange={(image) => update({ image })}
            hint={wide ? t('storefrontContent.images.wideHint', wide) : ''}
            recommended={wide}
            required
            error={err('image')}
            warning={warn('image')}
            disabled={disabled}
          />
          <ContentImageField
            id={idFor('mobileImage')}
            label={t('storefrontContent.fields.mobileImage')}
            value={item.mobileImage}
            onChange={(mobileImage) => update({ mobileImage })}
            hint={tall ? t('storefrontContent.images.tallHint', tall) : ''}
            recommended={tall}
            tall
            error={err('mobileImage')}
            warning={warn('mobileImage')}
            disabled={disabled}
          />
        </div>
        <TextPair {...pairProps} field="eyebrow" label={t('storefrontContent.fields.eyebrow')} placeholder={t('storefrontContent.placeholders.bannerEyebrow')} />
        <TextPair {...pairProps} field="title" label={t('storefrontContent.fields.title')} required placeholder={t('storefrontContent.placeholders.bannerTitle')} />
        <TextPair {...pairProps} field="subtitle" label={t('storefrontContent.fields.subtitle')} multiline placeholder={t('storefrontContent.placeholders.bannerSubtitle')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <ContentLinkField id={idFor('link')} value={item.link} onChange={(link) => update({ link })} error={err('link')} disabled={disabled} />
          <TextPair {...pairProps} field="buttonLabel" label={t('storefrontContent.fields.buttonLabel')} placeholder={t('storefrontContent.placeholders.bannerButton')} />
        </div>
        <div className="space-y-2">
          <div className="grid gap-4 sm:grid-cols-2">
            <DateTimeField
              id={idFor('startsAt')}
              label={t('storefrontContent.fields.startDate')}
              date={item.startDate}
              time={item.startTime}
              onDate={(startDate) => update({ startDate, ...(startDate ? {} : { startTime: '' }) })}
              onTime={(startTime) => update({ startTime })}
              disabled={disabled}
              error={err('startsAt')}
            />
            <DateTimeField
              id={idFor('endsAt')}
              label={t('storefrontContent.fields.endDate')}
              date={item.endDate}
              time={item.endTime}
              onDate={(endDate) => update({ endDate, ...(endDate ? {} : { endTime: '' }) })}
              onTime={(endTime) => update({ endTime })}
              disabled={disabled}
              error={err('endsAt')}
            />
          </div>
          <p className="text-[11px] text-secondary-500">{t('storefrontContent.dates.help', { timeZone: timeZone || 'Asia/Kathmandu' })}</p>
        </div>
        <Switch
          id={idFor('active')}
          checked={item.active !== false}
          onChange={(active) => update({ active })}
          label={t('storefrontContent.fields.active')}
          disabled={disabled}
        />
      </div>
      <BannerPreview banner={item} />
    </div>
  );
}

function ServiceLines({ item, index, update, disabled, err, maxLines }) {
  const { t } = useI18n();
  const lines = item.lines || [];
  const setLine = (position, patch) => update({
    lines: lines.map((line, at) => (at === position ? { ...line, ...patch } : line)),
  });
  const atLimit = maxLines > 0 && lines.length >= maxLines;
  return (
    <div className="min-w-0">
      <div className="flex items-end justify-between gap-2">
        <p className="label">{t('storefrontContent.fields.items')}</p>
        <span className="text-[11px] text-secondary-500">{t('storefrontContent.count', { count: lines.length, max: maxLines })}</span>
      </div>
      <ol className="mt-1 space-y-2">
        {lines.map((line, position) => {
          const id = `sc-services-${index}-items-${position}`;
          return (
            <li key={line.key} className="flex items-start gap-1.5">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                <ContentTextField
                  id={id}
                  label={`${position + 1}.`}
                  value={line.text}
                  onChange={(value) => setLine(position, { text: value })}
                  max={TEXT_LIMITS.services.item}
                  placeholder={t('storefrontContent.fields.itemPlaceholder')}
                  error={err(`items[${position}]`)}
                  disabled={disabled}
                  withNepali={false}
                />
                <ContentTextField
                  id={`sc-services-${index}-itemsNe-${position}`}
                  label={t('storefrontContent.nepali')}
                  value={line.textNe}
                  onChange={(value) => setLine(position, { textNe: value })}
                  max={TEXT_LIMITS.services.item}
                  error={err(`itemsNe[${position}]`)}
                  disabled={disabled}
                  withNepali={false}
                />
              </div>
              {!disabled ? (
                <div className="mt-6 flex shrink-0 items-center">
                  <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary-500 transition hover:bg-secondary-100 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800" onClick={() => update({ lines: moveItem(lines, position, position - 1) })} disabled={position === 0} aria-label={t('storefrontContent.moveUp')} title={t('storefrontContent.moveUp')}>
                    <ArrowUp size={14} />
                  </button>
                  <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary-500 transition hover:bg-secondary-100 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800" onClick={() => update({ lines: moveItem(lines, position, position + 1) })} disabled={position === lines.length - 1} aria-label={t('storefrontContent.moveDown')} title={t('storefrontContent.moveDown')}>
                    <ArrowDown size={14} />
                  </button>
                  <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary-500 transition hover:bg-secondary-100 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800 !text-rose-600" onClick={() => update({ lines: lines.filter((_, at) => at !== position) })} aria-label={t('storefrontContent.fields.removeItem')} title={t('storefrontContent.fields.removeItem')}>
                    <X size={14} />
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      <FieldError message={err('items')} />
      {!disabled ? (
        <button
          type="button"
          className="btn-ghost mt-2 inline-flex items-center gap-1.5 text-sm"
          onClick={() => update({ lines: [...lines, { key: newKey('line'), text: '', textNe: '' }] })}
          disabled={atLimit}
        >
          <Plus size={14} />
          {t('storefrontContent.fields.addItem')}
        </button>
      ) : null}
    </div>
  );
}

export function ServiceEditor({ item, index, update, disabled, err, warn, maxLines, contact, onOpenContact }) {
  const { t } = useI18n();
  const idFor = editorIds('services', index);
  const pairProps = { item, update, list: 'services', index, err, disabled };
  const missing = item.contact === 'whatsapp' && !contact?.whatsapp
    ? 'noWhatsapp'
    : item.contact === 'call' && !contact?.phone
      ? 'noPhone'
      : '';
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <TextPair {...pairProps} field="title" label={t('storefrontContent.fields.title')} required placeholder={t('storefrontContent.placeholders.serviceTitle')} hint={t('storefrontContent.placeholders.serviceTitleHint')} />
        <TextPair {...pairProps} field="text" label={t('storefrontContent.fields.text')} required multiline placeholder={t('storefrontContent.placeholders.serviceText')} />
      </div>
      <ServiceLines item={item} index={index} update={update} disabled={disabled} err={err} maxLines={maxLines} />
      <ContentImageField
        id={idFor('image')}
        label={t('storefrontContent.fields.serviceImage')}
        value={item.image}
        onChange={(image) => update({ image })}
        error={err('image')}
        warning={warn('image')}
        disabled={disabled}
      />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="min-w-0">
          <p className="label" id={`${idFor('contact')}-label`}>
            {t('storefrontContent.fields.contact')}
            <span className="ml-1 text-rose-500" aria-hidden="true">*</span>
          </p>
          <div id={idFor('contact')} role="radiogroup" aria-labelledby={`${idFor('contact')}-label`} tabIndex={-1} className="mt-1 inline-flex flex-wrap gap-1.5">
            {SERVICE_CONTACTS.map((choice) => (
              <button
                key={choice}
                type="button"
                role="radio"
                aria-checked={item.contact === choice}
                disabled={disabled}
                onClick={() => update({ contact: choice })}
                className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold transition ${
                  item.contact === choice
                    ? 'border-primary bg-primary text-white'
                    : 'border-secondary-200 text-secondary-600 hover:border-primary/60 dark:border-slate-700 dark:text-secondary-300'
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                {t(`storefrontContent.contact.${choice}`)}
              </button>
            ))}
          </div>
          {item.contact !== 'link' ? (
            missing ? (
              <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
                {t(`storefrontContent.contact.${missing}`)}{' '}
                {onOpenContact ? (
                  <button type="button" className="font-semibold underline" onClick={onOpenContact}>
                    {t('storefrontContent.contact.openContact')}
                  </button>
                ) : null}
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-secondary-500">{t('storefrontContent.contact.usesContact')}</p>
            )
          ) : null}
          <FieldError message={err('contact')} />
        </div>
        <TextPair {...pairProps} field="buttonLabel" label={t('storefrontContent.fields.buttonLabel')} placeholder={t('storefrontContent.placeholders.serviceButton')} />
      </div>
      {item.contact === 'link' ? (
        <ContentLinkField
          id={idFor('link')}
          label={t('storefrontContent.contact.link')}
          value={item.link}
          onChange={(link) => update({ link })}
          error={err('link') || (!String(item.link || '').trim() ? t('storefrontContent.contact.linkRequired') : '')}
          disabled={disabled}
          required
        />
      ) : null}
    </div>
  );
}
