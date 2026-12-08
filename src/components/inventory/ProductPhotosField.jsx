import { ChevronLeft, ChevronRight, Plus, Star, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n.jsx';
import { MAX_PRODUCT_IMAGES, moveImage } from '@/lib/inventory/onlineProduct.js';

/**
 * Up to 8 photos for an item that is sold online. The first photo is the main
 * one (the item's imageUrl). Adding a photo goes through the page's own
 * picker and cropper, so `onAdd` only has to open the file input.
 */
export default function ProductPhotosField({
  images = [],
  onChange,
  onAdd,
  onPreview,
  uploading = false,
  disabled = false,
}) {
  const { t } = useI18n();
  const main = images[0] || '';
  const canAdd = !disabled && !uploading && images.length < MAX_PRODUCT_IMAGES;

  const remove = (index) => onChange(images.filter((_, position) => position !== index));
  const move = (from, to) => onChange(moveImage(images, from, to));

  return (
    <div id="inventory-photos" className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="label">{t('inventory.online.photos')}</span>
        <span className="text-[11px] text-secondary-400">
          {t('inventory.online.photoCount', { count: images.length, max: MAX_PRODUCT_IMAGES })}
        </span>
      </div>

      {main ? (
        <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-secondary-200 bg-mist dark:border-slate-800">
          <img
            src={main}
            alt={t('inventory.online.mainPhoto')}
            className="h-full w-full cursor-zoom-in object-cover"
            onClick={() => onPreview?.(main)}
          />
          <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink shadow-sm">
            {t('inventory.online.mainPhoto')}
          </span>
        </div>
      ) : (
        <button
          id="inventory-photos-add-main"
          type="button"
          className="flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-mist/50 p-4 text-center transition hover:border-primary-500 dark:border-slate-700"
          onClick={onAdd}
          disabled={!canAdd}
        >
          {uploading ? (
            <span className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          ) : (
            <span className="rounded-full border border-secondary-100 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-800">
              <Plus className="h-5 w-5 text-secondary-500" />
            </span>
          )}
          <span className="text-xs font-semibold text-ink-light dark:text-secondary-300">
            {uploading ? t('inventory.online.uploading') : t('inventory.online.addPhoto')}
          </span>
          <span className="text-[10px] text-secondary-400">{t('inventory.online.photoHint')}</span>
        </button>
      )}

      {images.length ? (
        <div className="grid grid-cols-4 gap-2">
          {images.map((url, index) => (
            <div
              key={url}
              className={`group relative aspect-square overflow-hidden rounded-xl border bg-mist ${
                index === 0 ? 'border-primary ring-1 ring-primary/40' : 'border-secondary-200 dark:border-slate-800'
              }`}
            >
              <img src={url} alt="" className="h-full w-full object-cover" />
              <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/45 px-0.5 py-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                <button
                  type="button"
                  className="rounded p-0.5 text-white disabled:opacity-30"
                  aria-label={t('inventory.online.moveLeft')}
                  title={t('inventory.online.moveLeft')}
                  onClick={() => move(index, index - 1)}
                  disabled={disabled || index === 0}
                >
                  <ChevronLeft size={14} />
                </button>
                {index !== 0 ? (
                  <button
                    type="button"
                    className="rounded p-0.5 text-white"
                    aria-label={t('inventory.online.makeMain')}
                    title={t('inventory.online.makeMain')}
                    onClick={() => move(index, 0)}
                    disabled={disabled}
                  >
                    <Star size={13} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="rounded p-0.5 text-white disabled:opacity-30"
                  aria-label={t('inventory.online.moveRight')}
                  title={t('inventory.online.moveRight')}
                  onClick={() => move(index, index + 1)}
                  disabled={disabled || index === images.length - 1}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
              <button
                type="button"
                className="absolute right-1 top-1 rounded-full bg-rose-600/90 p-0.5 text-white shadow"
                aria-label={t('inventory.online.removePhoto')}
                title={t('inventory.online.removePhoto')}
                onClick={() => remove(index)}
                disabled={disabled}
              >
                <X size={12} />
              </button>
            </div>
          ))}
          {canAdd || uploading ? (
            <button
              id="inventory-photos-add"
              type="button"
              className="flex aspect-square items-center justify-center rounded-xl border-2 border-dashed border-slate-300 text-secondary-500 hover:border-primary-500 dark:border-slate-700"
              onClick={onAdd}
              disabled={!canAdd}
              aria-label={t('inventory.online.addPhoto')}
              title={t('inventory.online.addPhoto')}
            >
              {uploading ? (
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              ) : (
                <Plus size={18} />
              )}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
