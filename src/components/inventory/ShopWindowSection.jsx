import { useState } from 'react';
import { X } from 'lucide-react';
import FormSectionCard from '@/components/ui/FormSectionCard.jsx';
import Switch from '@/components/ui/Switch.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import {
  addTags,
  COMPATIBLE_MAX,
  COMPATIBLE_TEXT_MAX,
  DESCRIPTION_MAX,
  NAME_NE_MAX,
  SEO_DESCRIPTION_MAX,
  SEO_TITLE_MAX,
  SHORT_TEXT_MAX,
  SWATCH_COLOUR,
} from '@/lib/inventory/onlineProduct.js';
import RupeeHint from '@/components/form/RupeeHint.jsx';

/**
 * Extra details the shop's website shows: brand, a crossed-out "was" price,
 * the phone models an accessory fits, search text, Nepali text and colour
 * swatches. Shown only with the Online store add-on.
 */
export default function ShopWindowSection({
  value,
  onChange,
  brands = [],
  isVariantGroup = false,
  swatchOptions = [],
}) {
  const { t } = useI18n();
  const [modelDraft, setModelDraft] = useState('');
  const set = (field) => (event) => onChange({ [field]: event.target.value });
  const models = Array.isArray(value.compatibleWith) ? value.compatibleWith : [];

  const addModels = (text) => {
    onChange({ compatibleWith: addTags(models, text, { max: COMPATIBLE_MAX, maxLength: COMPATIBLE_TEXT_MAX }) });
    setModelDraft('');
  };

  const setSwatch = (option, label, colour) => {
    const current = value.optionSwatches || {};
    const values = { ...(current[option] || {}) };
    if (colour) values[label] = colour;
    else delete values[label];
    const next = { ...current, [option]: values };
    if (!Object.keys(values).length) delete next[option];
    onChange({ optionSwatches: next });
  };

  return (
    <FormSectionCard title={t('onlineOrders.shopWindow.title')} hint={t('onlineOrders.shopWindow.hint')}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="label" htmlFor="inventory-brand">{t('onlineOrders.shopWindow.brand')}</label>
            <select id="inventory-brand" className="input-compact mt-1 w-full" value={value.brandId} onChange={set('brandId')}>
              <option value="">{t('onlineOrders.shopWindow.noBrand')}</option>
              {brands.map((brand) => (
                <option key={brand.id} value={brand.id}>{brand.name}</option>
              ))}
              {value.brandId && !brands.some((brand) => brand.id === value.brandId) ? (
                <option value={value.brandId}>{value.brandId.slice(0, 8)}</option>
              ) : null}
            </select>
            {!brands.length ? <p className="mt-1 text-[11px] text-secondary-500">{t('onlineOrders.shopWindow.brandsHint')}</p> : null}
          </div>
          <div>
            <label className="label" htmlFor="inventory-compare-at">{t('onlineOrders.shopWindow.compareAtPrice')}</label>
            <input
              id="inventory-compare-at"
              className="input-compact mt-1 w-full"
              type="number"
              min="0"
              step="0.01"
              value={value.compareAtPrice}
              onChange={set('compareAtPrice')}
              placeholder={t('common.optional')}
            />
            <RupeeHint value={value.compareAtPrice} />
            <p className="mt-1 text-[11px] text-secondary-500">{t('onlineOrders.shopWindow.compareAtPriceHint')}</p>
          </div>
          <div>
            <label className="label" htmlFor="inventory-series">{t('onlineOrders.shopWindow.series')}</label>
            <input
              id="inventory-series"
              className="input-compact mt-1 w-full"
              maxLength={SHORT_TEXT_MAX}
              value={value.series}
              onChange={set('series')}
              placeholder={t('onlineOrders.shopWindow.seriesPlaceholder')}
            />
          </div>
          <div>
            <label className="label" htmlFor="inventory-product-type">{t('onlineOrders.shopWindow.productType')}</label>
            <input
              id="inventory-product-type"
              className="input-compact mt-1 w-full"
              maxLength={SHORT_TEXT_MAX}
              value={value.productType}
              onChange={set('productType')}
              placeholder={t('onlineOrders.shopWindow.productTypePlaceholder')}
            />
          </div>
        </div>

        <div>
          <label className="label" htmlFor="inventory-compatible">{t('onlineOrders.shopWindow.compatibleWith')}</label>
          {models.length ? (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {models.map((model) => (
                <span key={model} className="inline-flex items-center gap-1 rounded-full bg-secondary-100 px-2.5 py-1 text-xs font-medium text-secondary-700 dark:bg-slate-800 dark:text-secondary-200">
                  {model}
                  <button
                    type="button"
                    className="rounded-full p-0.5 hover:bg-secondary-200 dark:hover:bg-slate-700"
                    onClick={() => onChange({ compatibleWith: models.filter((entry) => entry !== model) })}
                    aria-label={t('onlineOrders.shopWindow.removeModel', { model })}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <input
            id="inventory-compatible"
            className="input-compact mt-1.5 w-full"
            value={modelDraft}
            onChange={(event) => {
              const text = event.target.value;
              if (text.includes(',')) addModels(text);
              else setModelDraft(text);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addModels(modelDraft);
              }
            }}
            onBlur={() => modelDraft.trim() && addModels(modelDraft)}
            placeholder={t('onlineOrders.shopWindow.compatibleWithPlaceholder')}
            disabled={models.length >= COMPATIBLE_MAX}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Switch
            id="inventory-cod-allowed"
            checked={value.codAllowed !== false}
            onChange={(next) => onChange({ codAllowed: next })}
            label={t('onlineOrders.shopWindow.codAllowed')}
            hint={t('onlineOrders.shopWindow.codAllowedHint')}
            size="sm"
          />
          <Switch
            id="inventory-featured"
            checked={value.isFeatured === true}
            onChange={(next) => onChange({ isFeatured: next })}
            label={t('onlineOrders.shopWindow.isFeatured')}
            hint={t('onlineOrders.shopWindow.isFeaturedHint')}
            size="sm"
          />
        </div>

        {isVariantGroup && swatchOptions.length ? (
          <div className="space-y-3">
            {swatchOptions.map(({ option, values }) => (
              <div key={option}>
                <p className="label">{t('onlineOrders.shopWindow.swatches')}</p>
                <p className="text-[11px] text-secondary-500">{t('onlineOrders.shopWindow.swatchesHint', { option })}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {values.map((label) => {
                    const colour = value.optionSwatches?.[option]?.[label] || '';
                    return (
                      <label key={label} className="inline-flex items-center gap-2 rounded-xl border border-secondary-200 px-2 py-1.5 text-xs dark:border-slate-700">
                        <input
                          type="color"
                          className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                          value={SWATCH_COLOUR.test(colour) && colour.length === 7 ? colour : '#cccccc'}
                          onChange={(event) => setSwatch(option, label, event.target.value)}
                          aria-label={label}
                        />
                        <span className="font-medium text-ink">{label}</span>
                        {colour ? (
                          <button
                            type="button"
                            className="text-secondary-400 hover:text-rose-600"
                            onClick={() => setSwatch(option, label, '')}
                            aria-label={t('onlineOrders.shopWindow.clearSwatch')}
                          >
                            <X size={12} />
                          </button>
                        ) : null}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="inventory-name-ne">{t('onlineOrders.shopWindow.nameNe')}</label>
            <input id="inventory-name-ne" className="input-compact mt-1 w-full" maxLength={NAME_NE_MAX} value={value.nameNe} onChange={set('nameNe')} />
          </div>
          <div>
            <label className="label" htmlFor="inventory-seo-title">{t('onlineOrders.shopWindow.seoTitle')}</label>
            <input id="inventory-seo-title" className="input-compact mt-1 w-full" maxLength={SEO_TITLE_MAX} value={value.seoTitle} onChange={set('seoTitle')} />
          </div>
          <div>
            <label className="label" htmlFor="inventory-description-ne">{t('onlineOrders.shopWindow.descriptionNe')}</label>
            <textarea id="inventory-description-ne" className="input mt-1 min-h-[72px] w-full" maxLength={DESCRIPTION_MAX} value={value.descriptionNe} onChange={set('descriptionNe')} />
          </div>
          <div>
            <label className="label" htmlFor="inventory-seo-description">{t('onlineOrders.shopWindow.seoDescription')}</label>
            <textarea id="inventory-seo-description" className="input mt-1 min-h-[72px] w-full" maxLength={SEO_DESCRIPTION_MAX} value={value.seoDescription} onChange={set('seoDescription')} />
            <p className="mt-1 text-[11px] text-secondary-500">{t('onlineOrders.shopWindow.seoHint')}</p>
          </div>
        </div>
      </div>
    </FormSectionCard>
  );
}
