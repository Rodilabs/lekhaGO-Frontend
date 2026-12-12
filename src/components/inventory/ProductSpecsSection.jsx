import { useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import FormSectionCard from '@/components/ui/FormSectionCard.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import { unusedSuggestions } from '@/lib/inventory/catalogKinds.js';
import {
  SPECS_MAX,
  SPEC_NAME_MAX,
  SPEC_VALUE_MAX,
  TAGS_MAX,
  TAG_MAX,
  addTags,
  makeSpecRow,
} from '@/lib/inventory/onlineProduct.js';

/**
 * Details any kind of shop can describe without a column for each one:
 * specifications as name and value rows (Fabric: Cotton, RAM: 8 GB) and tags
 * (summer, kurti). The shop's catalog kind suggests common names, but every
 * name can be typed freely. Shown only with the Online store add-on.
 */
export default function ProductSpecsSection({
  specifications = [],
  tags = [],
  onChange,
  suggestedSpecs = [],
  error = '',
  isVariantGroup = false,
}) {
  const { t } = useI18n();
  const [tagText, setTagText] = useState('');
  const valueRefs = useRef({});

  const setSpecs = (next) => onChange({ specifications: next });
  const updateRow = (key, patch) =>
    setSpecs(specifications.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const removeRow = (key) => setSpecs(specifications.filter((row) => row.key !== key));
  const addRow = (name = '') => {
    if (specifications.length >= SPECS_MAX) return;
    // Reuse an empty row instead of adding another one.
    const blank = specifications.find((row) => !row.name.trim() && !row.value.trim());
    if (blank && name) {
      updateRow(blank.key, { name });
      requestAnimationFrame(() => valueRefs.current[blank.key]?.focus());
      return;
    }
    const row = makeSpecRow(name);
    setSpecs([...specifications, row]);
    requestAnimationFrame(() => valueRefs.current[row.key]?.focus());
  };

  const suggestions = unusedSuggestions(
    suggestedSpecs,
    specifications.map((row) => row.name),
  );

  const commitTags = (text = tagText) => {
    const next = addTags(tags, text);
    if (next.length !== tags.length) onChange({ tags: next });
    setTagText('');
  };
  const removeTag = (tag) => onChange({ tags: tags.filter((entry) => entry !== tag) });

  return (
    <FormSectionCard
      title={t('inventory.specs.title')}
      hint={isVariantGroup ? t('inventory.specs.groupHint') : t('inventory.specs.hint')}
    >
      <div className="space-y-5">
        <div className="space-y-2">
          {suggestions.length && specifications.length < SPECS_MAX ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-secondary-500">{t('inventory.specs.suggested')}</span>
              {suggestions.map((name) => (
                <button
                  key={name}
                  type="button"
                  className="inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-secondary-300 px-2.5 text-xs font-medium text-secondary-700 transition hover:border-primary hover:text-primary dark:border-slate-700 dark:text-secondary-300"
                  onClick={() => addRow(name)}
                >
                  <Plus size={12} /> {name}
                </button>
              ))}
            </div>
          ) : null}

          {specifications.length ? (
            <div className="space-y-2">
              {specifications.map((row, index) => (
                <div key={row.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_2rem] items-center gap-2">
                  <input
                    id={`inventory-spec-${index}-name`}
                    className="input-compact w-full"
                    value={row.name}
                    maxLength={SPEC_NAME_MAX}
                    onChange={(event) => updateRow(row.key, { name: event.target.value })}
                    placeholder={t('inventory.specs.namePlaceholder')}
                    aria-label={t('inventory.specs.name')}
                  />
                  <input
                    id={`inventory-spec-${index}-value`}
                    ref={(node) => {
                      if (node) valueRefs.current[row.key] = node;
                      else delete valueRefs.current[row.key];
                    }}
                    className="input-compact w-full"
                    value={row.value}
                    maxLength={SPEC_VALUE_MAX}
                    onChange={(event) => updateRow(row.key, { value: event.target.value })}
                    placeholder={t('inventory.specs.valuePlaceholder')}
                    aria-label={row.name.trim() || t('inventory.specs.value')}
                  />
                  <button
                    type="button"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-secondary-200 text-secondary-500 transition hover:bg-secondary-50 hover:text-ink dark:border-slate-700 dark:hover:bg-slate-800"
                    onClick={() => removeRow(row.key)}
                    aria-label={t('inventory.specs.remove')}
                    title={t('inventory.specs.remove')}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-secondary-500">{t('inventory.specs.empty')}</p>
          )}

          {error ? (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {t(`inventory.specs.errors.${error}`, { max: SPECS_MAX })}
            </p>
          ) : null}

          {specifications.length < SPECS_MAX ? (
            <button
              id="inventory-spec-add"
              type="button"
              className="btn-ghost h-8 gap-1 rounded-xl border border-secondary-200 px-3 text-xs font-semibold dark:border-slate-700"
              onClick={() => addRow()}
            >
              <Plus size={14} /> {t('inventory.specs.add')}
            </button>
          ) : null}
        </div>

        <div>
          <label className="label" htmlFor="inventory-tag-input">{t('inventory.specs.tags')}</label>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 rounded-xl border border-secondary-200 px-2 py-1.5 focus-within:border-primary dark:border-slate-700">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full bg-primary/10 py-0.5 pl-2.5 pr-1 text-xs font-medium text-primary-700 dark:text-primary-300"
              >
                {tag}
                <button
                  type="button"
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full hover:bg-primary/20"
                  onClick={() => removeTag(tag)}
                  aria-label={t('inventory.specs.removeTag', { tag })}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
            {tags.length < TAGS_MAX ? (
              <input
                id="inventory-tag-input"
                className="min-w-[8rem] flex-1 border-0 bg-transparent px-1 py-1 text-sm shadow-none outline-none focus:outline-none focus:ring-0"
                value={tagText}
                maxLength={TAG_MAX * 3}
                onChange={(event) => {
                  const text = event.target.value;
                  if (text.includes(',')) commitTags(text);
                  else setTagText(text);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    commitTags();
                  } else if (event.key === 'Backspace' && !tagText && tags.length) {
                    removeTag(tags[tags.length - 1]);
                  }
                }}
                onBlur={() => commitTags()}
                placeholder={tags.length ? '' : t('inventory.specs.tagsPlaceholder')}
              />
            ) : null}
          </div>
          <p className="mt-1 text-[11px] text-secondary-500">
            {t('inventory.specs.tagsHint', { max: TAGS_MAX })}
          </p>
        </div>
      </div>
    </FormSectionCard>
  );
}
