import { Pencil, Plus, Trash2, X } from 'lucide-react';
import FormSectionCard from '@/components/ui/FormSectionCard.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import {
  MAX_VARIANT_OPTIONS,
  VARIANT_TEXT_MAX,
  makeVariantRow,
  variantLabel,
} from '@/lib/inventory/onlineProduct.js';
import { unusedSuggestions } from '@/lib/inventory/catalogKinds.js';
import RupeeHint from '@/components/form/RupeeHint.jsx';

const formatQty = (value) =>
  Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });

/**
 * Options (Colour, Size, ...) and one row per variant. Each row becomes a
 * normal item with its own code, prices and opening stock. Variants already
 * saved are listed with their stock and an Edit button; their option names
 * are fixed so every variant in the group is described the same way.
 */
export default function VariantsEditor({
  optionNames,
  onOptionNamesChange,
  rows,
  onRowsChange,
  rowErrors = {},
  formError = '',
  existing = [],
  existingLoading = false,
  onEditVariant,
  unit = '',
  canViewPurchasePrice = false,
  canManagePurchasePrice = false,
  canGenerateCodes = false,
  defaults = {},
  suggestedOptions = [],
}) {
  const { t } = useI18n();
  const namesLocked = existing.length > 0;
  const names = optionNames.length ? optionNames : [''];
  const showPurchase = canViewPurchasePrice;

  const setName = (index, text) => {
    const next = [...names];
    next[index] = text.slice(0, VARIANT_TEXT_MAX);
    onOptionNamesChange(next);
  };
  const addName = () => onOptionNamesChange([...names, '']);
  // A suggestion fills the first empty option, or adds one when there is room.
  const suggestions = namesLocked ? [] : unusedSuggestions(suggestedOptions, names);
  const emptyIndex = names.findIndex((name) => !name.trim());
  const canTakeSuggestion = emptyIndex >= 0 || names.length < MAX_VARIANT_OPTIONS;
  const useSuggestion = (name) => {
    if (emptyIndex >= 0) setName(emptyIndex, name);
    else if (names.length < MAX_VARIANT_OPTIONS) onOptionNamesChange([...names, name]);
  };
  const removeName = (index) => {
    onOptionNamesChange(names.filter((_, position) => position !== index));
    onRowsChange(rows.map((row) => ({
      ...row,
      values: (row.values || []).filter((_, position) => position !== index),
    })));
  };

  const updateRow = (key, patch) =>
    onRowsChange(rows.map((row) => (row.key === key ? { ...row, ...patch, error: '' } : row)));
  const setValue = (key, index, text) => {
    const row = rows.find((entry) => entry.key === key);
    const values = [...(row?.values || [])];
    values[index] = text.slice(0, VARIANT_TEXT_MAX);
    updateRow(key, { values });
  };
  const addRow = () => onRowsChange([...rows, makeVariantRow(defaults)]);
  const removeRow = (key) => onRowsChange(rows.filter((row) => row.key !== key));

  const optionLabel = (index) => names[index]?.trim() || t('inventory.variants.optionN', { n: index + 1 });

  return (
    <FormSectionCard title={t('inventory.variants.title')} hint={t('inventory.variants.hint')}>
      <div className="space-y-4">
        <div>
          <p className="label">{t('inventory.variants.options')}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {names.map((name, index) => (
              <div key={`option-${index}`} className="flex items-center gap-1">
                <input
                  id={`inventory-variant-option-${index}`}
                  className="input-compact w-36"
                  value={name}
                  onChange={(event) => setName(index, event.target.value)}
                  placeholder={index === 0 ? t('inventory.variants.optionPlaceholder') : t('inventory.variants.optionPlaceholder2')}
                  disabled={namesLocked}
                  aria-label={t('inventory.variants.optionN', { n: index + 1 })}
                />
                {!namesLocked && names.length > 1 ? (
                  <button
                    type="button"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-secondary-200 text-secondary-500 transition hover:bg-secondary-50 hover:text-ink dark:border-slate-700 dark:hover:bg-slate-800"
                    onClick={() => removeName(index)}
                    aria-label={t('inventory.variants.removeOption')}
                    title={t('inventory.variants.removeOption')}
                  >
                    <X size={14} />
                  </button>
                ) : null}
              </div>
            ))}
            {!namesLocked && names.length < MAX_VARIANT_OPTIONS ? (
              <button
                id="inventory-variant-add-option"
                type="button"
                className="btn-ghost h-8 gap-1 rounded-xl border border-secondary-200 px-3 text-xs font-semibold"
                onClick={addName}
              >
                <Plus size={14} /> {t('inventory.variants.addOption')}
              </button>
            ) : null}
          </div>
          <p className="mt-1 text-[11px] text-secondary-500">
            {namesLocked ? t('inventory.variants.optionsLockedHint') : t('inventory.variants.optionsHint')}
          </p>
          {suggestions.length && canTakeSuggestion ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label={t('inventory.variants.suggested')}>
              <span className="text-[11px] font-semibold text-secondary-500">{t('inventory.variants.suggested')}</span>
              {suggestions.map((name) => (
                <button
                  key={name}
                  type="button"
                  className="inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-secondary-300 px-2.5 text-xs font-medium text-secondary-700 transition hover:border-primary hover:text-primary dark:border-slate-700 dark:text-secondary-300"
                  onClick={() => useSuggestion(name)}
                >
                  <Plus size={12} /> {name}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {existing.length || existingLoading ? (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-secondary-400">
              {t('inventory.variants.saved')}
            </p>
            {existingLoading && !existing.length ? (
              <p className="text-xs text-secondary-500">{t('common.loading')}</p>
            ) : null}
            {existing.map((variant) => (
              <div
                key={variant.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-secondary-200/80 bg-white px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="min-w-0">
                  <p className="font-medium text-ink-light">
                    {variantLabel(variant.variantOptions) || variant.name}
                  </p>
                  <p className="text-xs text-secondary-500">
                    {[variant.sku, t('currency.formatted', {
                      symbol: t('currency.symbol'),
                      amount: Number(variant.salePrice || 0).toFixed(2),
                    })].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-secondary-100 px-2 py-0.5 text-xs font-semibold text-secondary-700 dark:bg-slate-800 dark:text-secondary-300">
                    {formatQty(variant.sellableStock)} {unit}
                  </span>
                  {onEditVariant ? (
                    <button
                      type="button"
                      className="btn-ghost h-8 gap-1 rounded-lg px-2 text-xs"
                      onClick={() => onEditVariant(variant.id)}
                    >
                      <Pencil size={13} /> {t('common.edit')}
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <div className="space-y-2">
          {existing.length ? (
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-secondary-400">
              {t('inventory.variants.new')}
            </p>
          ) : null}

          {rows.length ? (
            <div
              className="hidden gap-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-secondary-400 md:grid"
              style={{ gridTemplateColumns: `repeat(${names.length}, minmax(0,1fr)) minmax(0,1.1fr) minmax(0,1fr) ${showPurchase ? 'minmax(0,1fr) ' : ''}minmax(0,0.8fr) 2rem` }}
            >
              {names.map((_, index) => <span key={`head-${index}`} className="truncate">{optionLabel(index)}</span>)}
              <span>{t('inventory.itemCode')}</span>
              <span>{t('products.salePrice')}</span>
              {showPurchase ? <span>{t('products.purchasePrice')}</span> : null}
              <span>{t('inventory.openingStock')}</span>
              <span />
            </div>
          ) : null}

          {rows.map((row, rowIndex) => {
            const error = row.error || rowErrors[row.key];
            return (
              <div key={row.key} className="space-y-1">
                <div
                  className={`grid grid-cols-2 gap-2 rounded-xl border p-2 md:border-0 md:p-1 md:[grid-template-columns:var(--cols)] ${error ? 'border-rose-300 bg-rose-50/60 dark:border-rose-900 dark:bg-rose-950/20 md:bg-rose-50/60' : 'border-secondary-200 dark:border-slate-800'}`}
                  style={{ '--cols': `repeat(${names.length}, minmax(0,1fr)) minmax(0,1.1fr) minmax(0,1fr) ${showPurchase ? 'minmax(0,1fr) ' : ''}minmax(0,0.8fr) 2rem` }}
                  data-variant-row={rowIndex}
                >
                  {names.map((_, index) => (
                    <input
                      key={`value-${index}`}
                      id={`inventory-variant-${rowIndex}-value-${index}`}
                      className="input-compact w-full"
                      value={row.values?.[index] || ''}
                      onChange={(event) => setValue(row.key, index, event.target.value)}
                      placeholder={optionLabel(index)}
                      aria-label={optionLabel(index)}
                    />
                  ))}
                  <input
                    id={`inventory-variant-${rowIndex}-code`}
                    className="input-compact w-full"
                    value={row.itemCode}
                    onChange={(event) => updateRow(row.key, { itemCode: event.target.value })}
                    placeholder={canGenerateCodes ? t('inventory.variants.codeAuto') : t('common.optional')}
                    aria-label={t('inventory.itemCode')}
                    autoComplete="off"
                  />
                  <div className="min-w-0">
                    <input
                      id={`inventory-variant-${rowIndex}-sale`}
                      className="input-compact w-full"
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.salePrice}
                      onChange={(event) => updateRow(row.key, { salePrice: event.target.value })}
                      placeholder={t('products.salePrice')}
                      aria-label={t('products.salePrice')}
                    />
                    <RupeeHint value={row.salePrice} className="truncate" />
                  </div>
                  {showPurchase ? (
                    <div className="min-w-0">
                      <input
                        id={`inventory-variant-${rowIndex}-purchase`}
                        className="input-compact w-full"
                        type="number"
                        step="0.01"
                        min="0"
                        value={row.purchasePrice}
                        onChange={(event) => updateRow(row.key, { purchasePrice: event.target.value })}
                        placeholder={t('products.purchasePrice')}
                        aria-label={t('products.purchasePrice')}
                        disabled={!canManagePurchasePrice}
                      />
                      <RupeeHint value={row.purchasePrice} className="truncate" />
                    </div>
                  ) : null}
                  <input
                    id={`inventory-variant-${rowIndex}-stock`}
                    className="input-compact w-full"
                    type="number"
                    step="0.1"
                    min="0"
                    value={row.openingStock}
                    onChange={(event) => updateRow(row.key, { openingStock: event.target.value })}
                    placeholder={t('inventory.openingStock')}
                    aria-label={t('inventory.openingStock')}
                  />
                  <button
                    type="button"
                    className="flex h-9 w-full items-center justify-center rounded-lg text-rose-600 transition hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    onClick={() => removeRow(row.key)}
                    aria-label={t('inventory.variants.removeVariant')}
                    title={t('inventory.variants.removeVariant')}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                {error ? <p className="px-1 text-xs text-rose-600">{error}</p> : null}
              </div>
            );
          })}

          <button
            id="inventory-variant-add-row"
            type="button"
            className="btn-ghost h-9 gap-1.5 rounded-xl border border-dashed border-secondary-300 px-3 text-sm font-semibold"
            onClick={addRow}
          >
            <Plus size={15} /> {t('inventory.variants.addVariant')}
          </button>
          {formError ? <p className="text-xs text-rose-600">{formError}</p> : null}
        </div>
      </div>
    </FormSectionCard>
  );
}
