import FormSectionCard from '@/components/ui/FormSectionCard.jsx';
import Switch from '@/components/ui/Switch.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import { DESCRIPTION_MAX, cleanSlugInput, slugFromName } from '@/lib/inventory/onlineProduct.js';
import RupeeHint from '@/components/form/RupeeHint.jsx';

/**
 * The "Online store" part of the item form: whether the item shows online,
 * its online price, description, web address, units held back and weight.
 * Shown only when the business has the Online store add-on.
 */
export default function OnlineStoreSection({
  value,
  onChange,
  itemName = '',
  salePrice = '',
  isVariantGroup = false,
  onlineAvailable,
}) {
  const { t } = useI18n();
  const set = (field) => (event) => onChange({ [field]: event.target.value });
  const slugHint = slugFromName(itemName);

  return (
    <FormSectionCard
      title={t('inventory.online.title')}
      hint={isVariantGroup ? t('inventory.online.groupHint') : t('inventory.online.hint')}
    >
      <div className="space-y-4">
        <Switch
          id="inventory-show-online"
          checked={Boolean(value.showOnline)}
          onChange={(next) => onChange({ showOnline: next })}
          label={t('inventory.online.showOnline')}
          hint={
            value.showOnline && onlineAvailable !== undefined
              ? onlineAvailable === null
                ? t('inventory.online.availableUnlimited')
                : t('inventory.online.availableNow', { count: onlineAvailable })
              : t('inventory.online.showOnlineHint')
          }
        />

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="label" htmlFor="inventory-online-price">{t('inventory.online.onlinePrice')}</label>
            <input
              id="inventory-online-price"
              className="input-compact mt-1 w-full"
              type="number"
              min="0"
              step="0.01"
              value={value.onlinePrice}
              onChange={set('onlinePrice')}
              placeholder={
                isVariantGroup
                  ? t('inventory.online.onlinePriceGroupPlaceholder')
                  : String(salePrice || '') || t('inventory.online.onlinePricePlaceholder')
              }
            />
            <RupeeHint value={value.onlinePrice} />
            <p className="mt-1 text-[11px] text-secondary-500">{t('inventory.online.onlinePriceHint')}</p>
          </div>
          <div>
            <label className="label" htmlFor="inventory-online-buffer">{t('inventory.online.buffer')}</label>
            <input
              id="inventory-online-buffer"
              className="input-compact mt-1 w-full"
              type="number"
              min="0"
              step="1"
              value={value.onlineStockBuffer}
              onChange={set('onlineStockBuffer')}
            />
            <p className="mt-1 text-[11px] text-secondary-500">{t('inventory.online.bufferHint')}</p>
          </div>
          <div>
            <label className="label" htmlFor="inventory-online-weight">{t('inventory.online.weight')}</label>
            <input
              id="inventory-online-weight"
              className="input-compact mt-1 w-full"
              type="number"
              min="0"
              step="1"
              value={value.weightGrams}
              onChange={set('weightGrams')}
              placeholder={t('common.optional')}
            />
            <p className="mt-1 text-[11px] text-secondary-500">{t('inventory.online.weightHint')}</p>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="inventory-online-description">{t('inventory.online.description')}</label>
          <textarea
            id="inventory-online-description"
            className="input mt-1 min-h-[96px] w-full"
            maxLength={DESCRIPTION_MAX}
            value={value.description}
            onChange={set('description')}
            placeholder={t('inventory.online.descriptionPlaceholder')}
          />
          <p className="mt-1 text-right text-[11px] text-secondary-400">
            {value.description.length}/{DESCRIPTION_MAX}
          </p>
        </div>

        <div>
          <label className="label" htmlFor="inventory-online-slug">{t('inventory.online.slug')}</label>
          <input
            id="inventory-online-slug"
            className="input-compact mt-1 w-full font-mono"
            value={value.slug}
            onChange={(event) => onChange({ slug: cleanSlugInput(event.target.value) })}
            onBlur={() => onChange({ slug: cleanSlugInput(value.slug, { final: true }) })}
            placeholder={slugHint || t('inventory.online.slugPlaceholder')}
            autoComplete="off"
          />
          <p className="mt-1 text-[11px] text-secondary-500">{t('inventory.online.slugHint')}</p>
        </div>
      </div>
    </FormSectionCard>
  );
}
