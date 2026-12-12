import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImagePlus, Pencil, Play, Star, Trash2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n.jsx';
import { MAX_PRODUCT_MEDIA, MAX_PRODUCT_VIDEOS, makeMainPhoto, moveMedia } from '@/lib/inventory/mediaTools.js';

const PHOTO_TYPES = 'image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif';
const VIDEO_TYPES = 'video/mp4,video/quicktime,video/webm';

const iconButton =
  'inline-flex h-7 w-7 items-center justify-center rounded-lg bg-black/55 text-white transition hover:bg-black/75 disabled:opacity-30';

function MediaThumb({ entry, className = '' }) {
  if (entry.type === 'video') {
    return entry.posterUrl ? (
      <img src={entry.posterUrl} alt="" className={`h-full w-full object-cover ${className}`} />
    ) : (
      <video src={entry.url} muted playsInline preload="metadata" className={`h-full w-full object-cover ${className}`} />
    );
  }
  return <img src={entry.url} alt="" className={`h-full w-full object-cover ${className}`} />;
}

/**
 * Photos and short videos of an item, in the order the website shows them.
 * The first photo is the main one. `media` is [{ type, url, posterUrl }].
 *
 * The page does the uploading: `onPickFile(file)` gets a chosen or dropped
 * file and `onEditPhoto(index)` opens the editor for a saved photo.
 * With `allowVideo` off and `max` 1 it is the single product photo of a shop
 * that does not sell online.
 */
export default function ProductMediaField({
  media = [],
  onChange,
  onPickFile,
  onEditPhoto,
  onPreview,
  uploading = false,
  allowVideo = true,
  max = MAX_PRODUCT_MEDIA,
  disabled = false,
}) {
  const { t } = useI18n();
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [selected, setSelected] = useState(0);
  const current = media[Math.min(selected, media.length - 1)] || null;
  const currentIndex = current ? media.indexOf(current) : -1;
  const videoCount = media.filter((entry) => entry.type === 'video').length;
  const single = max === 1;
  const canAdd = !disabled && !uploading && (single || media.length < max);

  const open = () => {
    if (canAdd) inputRef.current?.click();
  };
  const take = (files) => {
    const file = Array.from(files || [])[0];
    if (file && canAdd) onPickFile?.(file);
  };
  const remove = (index) => {
    onChange(media.filter((_, position) => position !== index));
    setSelected((value) => Math.max(0, Math.min(value, media.length - 2)));
  };
  const move = (from, to) => {
    onChange(moveMedia(media, from, to));
    setSelected(to);
  };

  const accept = allowVideo ? `${PHOTO_TYPES},${VIDEO_TYPES}` : PHOTO_TYPES;

  return (
    <div
      id="inventory-media"
      className="space-y-2"
      onDragOver={(event) => {
        if (!canAdd) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        take(event.dataTransfer?.files);
      }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="label">{allowVideo ? t('inventory.media.title') : t('inventory.media.photo')}</span>
        {!single ? (
          <span className="text-[11px] text-secondary-400">
            {t('inventory.media.count', { count: media.length, max })}
          </span>
        ) : null}
      </div>

      {current ? (
        <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-secondary-200 bg-mist dark:border-slate-800">
          {current.type === 'video' ? (
            <video
              key={current.url}
              src={current.url}
              poster={current.posterUrl || undefined}
              controls
              playsInline
              preload="metadata"
              className="h-full w-full bg-black object-contain"
            />
          ) : (
            <img
              src={current.url}
              alt={t('inventory.media.mainPhoto')}
              className="h-full w-full cursor-zoom-in object-cover"
              onClick={() => onPreview?.(current.url)}
            />
          )}
          {currentIndex === 0 && current.type === 'image' && !single ? (
            <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink shadow-sm">
              {t('inventory.media.mainPhoto')}
            </span>
          ) : null}
          <div className="absolute right-2 top-2 flex gap-1.5">
            {current.type === 'image' && onEditPhoto ? (
              <button
                id="inventory-media-edit"
                type="button"
                className={iconButton}
                title={t('inventory.media.editPhoto')}
                aria-label={t('inventory.media.editPhoto')}
                onClick={() => onEditPhoto(currentIndex)}
                disabled={disabled || uploading}
              >
                <Pencil size={14} />
              </button>
            ) : null}
            {current.type === 'image' && currentIndex > 0 ? (
              <button
                id="inventory-media-make-main"
                type="button"
                className={iconButton}
                title={t('inventory.media.makeMain')}
                aria-label={t('inventory.media.makeMain')}
                onClick={() => {
                  onChange(makeMainPhoto(media, currentIndex));
                  setSelected(0);
                }}
                disabled={disabled}
              >
                <Star size={14} />
              </button>
            ) : null}
            <button
              id="inventory-media-remove"
              type="button"
              className={`${iconButton} hover:bg-rose-600`}
              title={t('inventory.media.remove')}
              aria-label={t('inventory.media.remove')}
              onClick={() => remove(currentIndex)}
              disabled={disabled}
            >
              <Trash2 size={14} />
            </button>
          </div>
          {single ? (
            <button
              id="inventory-media-change"
              type="button"
              className="absolute bottom-2 right-2 rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-ink shadow-sm transition hover:bg-white"
              onClick={open}
              disabled={!canAdd}
            >
              {uploading ? t('inventory.media.uploading') : t('inventory.media.change')}
            </button>
          ) : null}
        </div>
      ) : (
        <button
          id="inventory-media-add-main"
          type="button"
          className={`flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-4 text-center transition ${
            dragging ? 'border-primary bg-primary/5' : 'border-slate-300 bg-mist/50 hover:border-primary-500 dark:border-slate-700'
          }`}
          onClick={open}
          disabled={!canAdd}
        >
          {uploading ? (
            <span className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          ) : (
            <span className="rounded-full border border-secondary-100 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-800">
              <ImagePlus className="h-5 w-5 text-secondary-500" />
            </span>
          )}
          <span className="text-sm font-semibold text-ink-light dark:text-secondary-300">
            {uploading
              ? t('inventory.media.uploading')
              : allowVideo
                ? t('inventory.media.addPhotoOrVideo')
                : t('inventory.media.addPhoto')}
          </span>
          <span className="max-w-[16rem] text-[11px] text-secondary-400">
            {allowVideo ? t('inventory.media.hint') : t('inventory.media.photoHint')}
          </span>
        </button>
      )}

      {!single && media.length ? (
        <div className="grid grid-cols-4 gap-2">
          {media.map((entry, index) => (
            <div
              key={entry.url}
              className={`group relative aspect-square overflow-hidden rounded-xl border bg-mist ${
                index === currentIndex ? 'border-primary ring-2 ring-primary/40' : 'border-secondary-200 dark:border-slate-800'
              }`}
            >
              <button
                type="button"
                className="block h-full w-full"
                aria-label={t('inventory.media.show', { number: index + 1 })}
                onClick={() => setSelected(index)}
              >
                <MediaThumb entry={entry} />
                {entry.type === 'video' ? (
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="rounded-full bg-black/55 p-1.5 text-white">
                      <Play size={12} fill="currentColor" />
                    </span>
                  </span>
                ) : null}
              </button>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-between p-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                <button
                  type="button"
                  className="pointer-events-auto rounded bg-black/55 p-0.5 text-white disabled:opacity-30"
                  aria-label={t('inventory.media.moveLeft')}
                  title={t('inventory.media.moveLeft')}
                  onClick={() => move(index, index - 1)}
                  disabled={disabled || index === 0}
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  type="button"
                  className="pointer-events-auto rounded bg-black/55 p-0.5 text-white disabled:opacity-30"
                  aria-label={t('inventory.media.moveRight')}
                  title={t('inventory.media.moveRight')}
                  onClick={() => move(index, index + 1)}
                  disabled={disabled || index === media.length - 1}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          ))}
          {media.length < max ? (
            <button
              id="inventory-media-add"
              type="button"
              className={`flex aspect-square items-center justify-center rounded-xl border-2 border-dashed text-secondary-500 transition ${
                dragging ? 'border-primary bg-primary/5' : 'border-slate-300 hover:border-primary-500 dark:border-slate-700'
              }`}
              onClick={open}
              disabled={!canAdd}
              aria-label={allowVideo ? t('inventory.media.addPhotoOrVideo') : t('inventory.media.addPhoto')}
              title={allowVideo ? t('inventory.media.addPhotoOrVideo') : t('inventory.media.addPhoto')}
            >
              {uploading ? (
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              ) : (
                <ImagePlus size={18} />
              )}
            </button>
          ) : null}
        </div>
      ) : null}

      {allowVideo && media.length ? (
        <p className="text-[11px] text-secondary-400">
          {t('inventory.media.videoCount', { count: videoCount, max: MAX_PRODUCT_VIDEOS })}
        </p>
      ) : null}

      <input
        ref={inputRef}
        id="inventory-image-input"
        type="file"
        accept={accept}
        className="hidden"
        disabled={!canAdd}
        onChange={(event) => {
          take(event.target.files);
          // Let the same file be picked again.
          event.target.value = '';
        }}
      />
    </div>
  );
}
