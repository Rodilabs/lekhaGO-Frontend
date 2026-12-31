import { Plus, Trash2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n.jsx';
import { formatMoney } from '@/lib/money/formatting';
import {
  PURITIES,
  formatTolaLal,
  itemRowValue,
  toNumber,
} from '@/lib/goldLoans/format';
import PhotosField from './PhotosField';

let draftCounter = 0;

export function emptyItem(defaults = {}) {
  draftCounter += 1;
  return {
    key: `draft-${draftCounter}`,
    description: '',
    kind: '',
    metal: 'gold',
    purity: '22K',
    pieces: '1',
    grossWeightGrams: '',
    netWeightGrams: '',
    ratePerTola: '',
    value: '',
    photos: [],
    serialNo: '',
    note: '',
    ...defaults,
  };
}

/** A saved piece as an editable row. */
export function itemToDraft(item) {
  const asText = (value) => (value === null || value === undefined ? '' : String(value));
  return {
    key: item.id,
    id: item.id,
    serialNo: item.serialNo || '',
    description: item.description || '',
    kind: item.kind || '',
    metal: item.metal || 'gold',
    purity: item.purity || '',
    pieces: asText(item.pieces || 1),
    grossWeightGrams: asText(item.grossWeightGrams),
    netWeightGrams: asText(item.netWeightGrams),
    ratePerTola: asText(item.ratePerTola),
    value: asText(item.value),
    photos: Array.isArray(item.photos) ? item.photos : [],
    note: item.note || '',
    returnedOn: item.returnedOn || null,
  };
}

const numberOrUndefined = (value) => (value === '' || value === null || value === undefined ? undefined : Number(value));

/** One row as the API wants it; empty fields are left out so the server fills them. */
export function draftToPayload(draft) {
  const payload = {
    description: draft.description.trim(),
    kind: draft.kind.trim() || undefined,
    metal: draft.metal || undefined,
    purity: draft.purity.trim() || undefined,
    pieces: numberOrUndefined(draft.pieces),
    grossWeightGrams: numberOrUndefined(draft.grossWeightGrams),
    netWeightGrams: numberOrUndefined(draft.netWeightGrams),
    ratePerTola: numberOrUndefined(draft.ratePerTola),
    value: numberOrUndefined(draft.value),
    photos: draft.photos?.length ? draft.photos : undefined,
    serialNo: draft.serialNo.trim() || undefined,
    note: draft.note.trim() || undefined,
  };
  return Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined));
}

/** A message when a row cannot be sent as it is, else ''. */
export function draftProblem(draft, t) {
  if (!draft.description.trim()) return t('goldLoans.items.descriptionRequired');
  const gross = toNumber(draft.grossWeightGrams);
  const net = draft.netWeightGrams === '' ? gross : toNumber(draft.netWeightGrams);
  if (net > gross && draft.grossWeightGrams !== '') return t('goldLoans.items.netAboveGross');
  return '';
}

function GramsHint({ grams }) {
  const { t } = useI18n();
  if (!(toNumber(grams) > 0)) return null;
  return <p className="mt-1 text-[11px] text-secondary-500">{formatTolaLal(grams, t)}</p>;
}

/**
 * The pledged pieces: one card per piece, with grams and tola/lal side by
 * side and each piece's value. A piece's value is net weight × rate per tola
 * unless one is typed in.
 */
export default function ItemsEditor({ items, onChange, disabled = false, allowRemove = true, allowAdd = true, showTotal = true }) {
  const { t } = useI18n();
  const money = (value) => formatMoney(t, value);
  const update = (key, patch) => onChange(items.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  const remove = (key) => onChange(items.filter((item) => item.key !== key));
  const total = items.reduce((sum, item) => sum + itemRowValue(item), 0);

  return (
    <div className="space-y-3">
      {items.map((item, index) => {
        const value = itemRowValue(item);
        const autoValue = item.value === '';
        const fieldId = (name) => `gl-item-${item.key}-${name}`;
        return (
          <div key={item.key} className="rounded-2xl border border-secondary-200/70 p-3 dark:border-slate-800/60">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-secondary-500">
                #{index + 1}
                {item.serialNo && item.id ? <span className="ml-2 font-mono normal-case text-ink">{item.serialNo}</span> : null}
              </p>
              {allowRemove && !item.id && items.length > 1 && !disabled ? (
                <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600" onClick={() => remove(item.key)}>
                  <Trash2 size={13} />
                  {t('goldLoans.items.remove')}
                </button>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-6">
              <div className="sm:col-span-3">
                <label className="label" htmlFor={fieldId('description')}>{t('goldLoans.items.description')}</label>
                <input id={fieldId('description')} className="input" value={item.description} onChange={(event) => update(item.key, { description: event.target.value })} disabled={disabled} />
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor={fieldId('purity')}>{t('goldLoans.items.purity')}</label>
                <input id={fieldId('purity')} className="input" list="gl-purities" maxLength={20} value={item.purity} onChange={(event) => update(item.key, { purity: event.target.value })} disabled={disabled} />
              </div>
              <div>
                <label className="label" htmlFor={fieldId('pieces')}>{t('goldLoans.items.pieces')}</label>
                <input id={fieldId('pieces')} className="input" type="number" min="1" step="1" inputMode="numeric" value={item.pieces} onChange={(event) => update(item.key, { pieces: event.target.value })} disabled={disabled} />
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor={fieldId('gross')}>{t('goldLoans.items.gross')}</label>
                <input id={fieldId('gross')} className="input" type="number" min="0" step="any" inputMode="decimal" value={item.grossWeightGrams} onChange={(event) => update(item.key, { grossWeightGrams: event.target.value })} disabled={disabled} />
                <GramsHint grams={item.grossWeightGrams} />
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor={fieldId('net')}>{t('goldLoans.items.net')}</label>
                <input id={fieldId('net')} className="input" type="number" min="0" step="any" inputMode="decimal" placeholder={item.grossWeightGrams || ''} value={item.netWeightGrams} onChange={(event) => update(item.key, { netWeightGrams: event.target.value })} disabled={disabled} />
                <GramsHint grams={item.netWeightGrams || item.grossWeightGrams} />
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor={fieldId('rate')}>{t('goldLoans.items.ratePerTola')}</label>
                <input id={fieldId('rate')} className="input" type="number" min="0" step="any" inputMode="decimal" value={item.ratePerTola} onChange={(event) => update(item.key, { ratePerTola: event.target.value })} disabled={disabled} />
              </div>
              <div className="sm:col-span-3">
                <label className="label" htmlFor={fieldId('value')}>{t('goldLoans.items.value')}</label>
                <input
                  id={fieldId('value')}
                  className="input"
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  placeholder={value > 0 ? String(value) : ''}
                  value={item.value}
                  onChange={(event) => update(item.key, { value: event.target.value })}
                  disabled={disabled}
                />
                <p className="mt-1 text-[11px] text-secondary-500">
                  {autoValue && value > 0 ? `${money(value)} · ${t('goldLoans.items.valueAuto')}` : t('goldLoans.items.valueAuto')}
                </p>
              </div>
              <div className="sm:col-span-3">
                <label className="label" htmlFor={fieldId('serial')}>{t('goldLoans.items.serial')}</label>
                <input id={fieldId('serial')} className="input font-mono" maxLength={80} placeholder={t('goldLoans.items.serialAuto')} value={item.serialNo} onChange={(event) => update(item.key, { serialNo: event.target.value })} disabled={disabled} />
              </div>
              <div className="sm:col-span-6">
                <label className="label" htmlFor={fieldId('note')}>{t('goldLoans.items.note')}</label>
                <input id={fieldId('note')} className="input" value={item.note} onChange={(event) => update(item.key, { note: event.target.value })} disabled={disabled} />
              </div>
              <div className="sm:col-span-6">
                <PhotosField id={fieldId('photos')} label={t('goldLoans.items.photos')} value={item.photos} onChange={(photos) => update(item.key, { photos })} disabled={disabled} />
              </div>
            </div>
          </div>
        );
      })}
      <datalist id="gl-purities">
        {PURITIES.map((purity) => <option key={purity} value={purity} />)}
      </datalist>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!disabled && allowAdd ? (
          <button type="button" className="btn-secondary" onClick={() => onChange([...items, emptyItem({ ratePerTola: items[items.length - 1]?.ratePerTola || '' })])}>
            <Plus size={15} />
            {t('goldLoans.items.add')}
          </button>
        ) : <span />}
        {showTotal ? (
          <p className="text-sm">
            <span className="text-secondary-500">{t('goldLoans.items.total')}: </span>
            <span className="font-bold tabular-nums text-ink" data-testid="gl-items-total">{money(total)}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
