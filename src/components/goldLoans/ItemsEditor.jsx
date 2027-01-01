import { ChevronDown, Plus, Trash2 } from 'lucide-react';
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
  return <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">= {formatTolaLal(grams, t)}</p>;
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
          <div key={item.key} className="rounded-2xl border border-secondary-200/80 bg-white p-4 dark:border-slate-700 dark:bg-slate-900/40">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-100 text-xs text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">{index + 1}</span>
                {item.description || t('goldLoans.items.pieceN', { n: index + 1 })}
                {item.serialNo && item.id ? <span className="font-mono text-xs font-normal text-secondary-500">{item.serialNo}</span> : null}
              </p>
              {allowRemove && !item.id && items.length > 1 && !disabled ? (
                <button type="button" className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50" onClick={() => remove(item.key)}>
                  <Trash2 size={14} aria-hidden />
                  {t('goldLoans.items.remove')}
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
              <div className="col-span-2 sm:col-span-4">
                <label className="label" htmlFor={fieldId('description')}>{t('goldLoans.items.description')}</label>
                <input id={fieldId('description')} className="input" placeholder={t('goldLoans.items.descriptionExample')} value={item.description} onChange={(event) => update(item.key, { description: event.target.value })} disabled={disabled} />
              </div>
              <div className="col-span-2 sm:col-span-2">
                <label className="label" htmlFor={fieldId('purity')}>{t('goldLoans.items.purity')}</label>
                <input id={fieldId('purity')} className="input" list="gl-purities" maxLength={20} value={item.purity} onChange={(event) => update(item.key, { purity: event.target.value })} disabled={disabled} />
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor={fieldId('gross')}>{t('goldLoans.items.gross')}</label>
                <input id={fieldId('gross')} className="input tabular-nums" type="number" min="0" step="any" inputMode="decimal" value={item.grossWeightGrams} onChange={(event) => update(item.key, { grossWeightGrams: event.target.value })} disabled={disabled} />
                <GramsHint grams={item.grossWeightGrams} />
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor={fieldId('net')}>{t('goldLoans.items.net')}</label>
                <input id={fieldId('net')} className="input tabular-nums" type="number" min="0" step="any" inputMode="decimal" placeholder={item.grossWeightGrams || ''} value={item.netWeightGrams} onChange={(event) => update(item.key, { netWeightGrams: event.target.value })} disabled={disabled} />
                <GramsHint grams={item.netWeightGrams || item.grossWeightGrams} />
              </div>
              <div className="col-span-2 sm:col-span-2">
                <label className="label" htmlFor={fieldId('rate')}>{t('goldLoans.items.ratePerTola')}</label>
                <input id={fieldId('rate')} className="input tabular-nums" type="number" min="0" step="any" inputMode="decimal" value={item.ratePerTola} onChange={(event) => update(item.key, { ratePerTola: event.target.value })} disabled={disabled} />
              </div>
              <div className="col-span-2 sm:col-span-6">
                <label className="label" htmlFor={fieldId('value')}>{t('goldLoans.items.value')}</label>
                <input
                  id={fieldId('value')}
                  className="input tabular-nums"
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  placeholder={value > 0 ? String(value) : ''}
                  value={item.value}
                  onChange={(event) => update(item.key, { value: event.target.value })}
                  disabled={disabled}
                />
                <p className="mt-1 text-xs text-secondary-500">
                  {autoValue && value > 0 ? <><span className="font-semibold text-ink">{money(value)}</span> · {t('goldLoans.items.valueAuto')}</> : t('goldLoans.items.valueAuto')}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-6">
                <PhotosField id={fieldId('photos')} label={t('goldLoans.items.photos')} value={item.photos} onChange={(photos) => update(item.key, { photos })} disabled={disabled} />
              </div>
              <details className="group col-span-2 sm:col-span-6" open={Boolean(item.serialNo && !item.id) || Boolean(item.note) || toNumber(item.pieces) > 1}>
                <summary className="inline-flex min-h-[36px] cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-primary [&::-webkit-details-marker]:hidden">
                  <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden />
                  {t('goldLoans.items.morePieceDetails')}
                </summary>
                <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-6">
                  <div className="sm:col-span-1">
                    <label className="label" htmlFor={fieldId('pieces')}>{t('goldLoans.items.pieces')}</label>
                    <input id={fieldId('pieces')} className="input" type="number" min="1" step="1" inputMode="numeric" value={item.pieces} onChange={(event) => update(item.key, { pieces: event.target.value })} disabled={disabled} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor={fieldId('serial')}>{t('goldLoans.items.serial')}</label>
                    <input id={fieldId('serial')} className="input font-mono" maxLength={80} placeholder={t('goldLoans.items.serialAuto')} value={item.serialNo} onChange={(event) => update(item.key, { serialNo: event.target.value })} disabled={disabled} />
                  </div>
                  <div className="col-span-2 sm:col-span-3">
                    <label className="label" htmlFor={fieldId('note')}>{t('goldLoans.items.note')}</label>
                    <input id={fieldId('note')} className="input" value={item.note} onChange={(event) => update(item.key, { note: event.target.value })} disabled={disabled} />
                  </div>
                </div>
              </details>
            </div>
          </div>
        );
      })}
      <datalist id="gl-purities">
        {PURITIES.map((purity) => <option key={purity} value={purity} />)}
      </datalist>
      {!disabled && allowAdd ? (
        <button
          type="button"
          className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-secondary-300 text-sm font-semibold text-secondary-600 transition hover:border-primary hover:bg-primary/5 hover:text-primary dark:border-slate-700"
          onClick={() => onChange([...items, emptyItem({ ratePerTola: items[items.length - 1]?.ratePerTola || '' })])}
        >
          <Plus size={18} aria-hidden />
          {t('goldLoans.items.add')}
        </button>
      ) : null}
      {showTotal ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm dark:bg-amber-500/10">
          <span className="font-semibold text-amber-900 dark:text-amber-100">{t('goldLoans.items.total')}</span>
          <span className="text-base font-semibold tabular-nums text-ink" data-testid="gl-items-total">{money(total)}</span>
        </div>
      ) : null}
    </div>
  );
}
