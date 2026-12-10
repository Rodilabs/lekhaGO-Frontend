import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, RotateCw, Sun } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import { useI18n } from '@/lib/i18n.jsx';
import {
  DEFAULT_PHOTO_QUALITY,
  PHOTO_QUALITY,
  PHOTO_SHAPES,
  cropArea,
  fitWithin,
  formatBytes,
  rotatedSize,
} from '@/lib/inventory/mediaTools.js';

const PREVIEW_MAX = 520;

// Draws the photo turned by `rotation` onto a canvas of its turned size.
function drawRotated(image, rotation) {
  const { width, height } = rotatedSize(image.naturalWidth, image.naturalHeight, rotation);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.translate(width / 2, height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
  return canvas;
}

// The kept part of the turned photo, scaled to fit `maxSide`.
function renderCrop(source, area, maxSide, brightness, background) {
  const size = fitWithin(area.width, area.height, maxSide);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, size.width, size.height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (brightness !== 100 && 'filter' in ctx) ctx.filter = `brightness(${brightness}%)`;
  ctx.drawImage(source, area.x, area.y, area.width, area.height, 0, 0, size.width, size.height);
  return canvas;
}

const toBlob = (canvas, type, quality) =>
  new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), type, quality));

// WebP where the browser can make it (much smaller), JPEG otherwise.
async function encode(canvas, quality) {
  const webp = await toBlob(canvas, 'image/webp', quality);
  if (webp && webp.type === 'image/webp') return webp;
  return toBlob(canvas, 'image/jpeg', quality);
}

/**
 * Edits a product photo before it is uploaded: shape, zoom and position,
 * turning, brightness and how much to shrink it. Saves a WebP (or JPEG) no
 * larger than the chosen size, and shows the file size before and after.
 *
 * `source` is a File (a new photo) or a URL (a saved photo).
 * `onSave(file)` gets the finished file.
 */
export default function ProductPhotoEditor({ isOpen, source, defaultShape = 'original', error = '', onClose, onSave }) {
  const { t } = useI18n();
  const [image, setImage] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [shape, setShape] = useState(defaultShape);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [brightness, setBrightness] = useState(100);
  const [quality, setQuality] = useState(DEFAULT_PHOTO_QUALITY);
  const [result, setResult] = useState(null);
  const [saving, setSaving] = useState(false);
  const previewRef = useRef(null);
  const dragRef = useRef(null);

  const originalSize = source instanceof Blob ? source.size : 0;

  // Load the photo each time the editor opens.
  useEffect(() => {
    if (!isOpen || !source) return undefined;
    setImage(null);
    setLoadError('');
    setShape(defaultShape);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRotation(0);
    setBrightness(100);
    setQuality(DEFAULT_PHOTO_QUALITY);
    setResult(null);
    const url = source instanceof Blob ? URL.createObjectURL(source) : String(source);
    const img = new Image();
    if (!(source instanceof Blob)) img.crossOrigin = 'anonymous';
    img.onload = () => setImage(img);
    img.onerror = () => setLoadError(t('inventory.media.errors.cannotOpen'));
    img.src = url;
    return () => {
      img.onload = null;
      img.onerror = null;
      if (source instanceof Blob) URL.revokeObjectURL(url);
    };
  }, [isOpen, source, defaultShape, t]);

  const rotated = useMemo(() => (image ? drawRotated(image, rotation) : null), [image, rotation]);
  const ratio = PHOTO_SHAPES.find((entry) => entry.id === shape)?.ratio ?? null;
  const area = useMemo(
    () =>
      rotated
        ? cropArea({ width: rotated.width, height: rotated.height, ratio, zoom, panX: pan.x, panY: pan.y })
        : null,
    [rotated, ratio, zoom, pan],
  );

  // Live preview of exactly what will be saved.
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !rotated || !area) return;
    const preview = renderCrop(rotated, area, PREVIEW_MAX, brightness, '#ffffff');
    canvas.width = preview.width;
    canvas.height = preview.height;
    canvas.getContext('2d').drawImage(preview, 0, 0);
  }, [rotated, area, brightness]);

  // Make the real file a moment after the last change, to show its size.
  useEffect(() => {
    if (!rotated || !area) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const preset = PHOTO_QUALITY[quality] || PHOTO_QUALITY[DEFAULT_PHOTO_QUALITY];
        const canvas = renderCrop(rotated, area, preset.maxSide, brightness, '#ffffff');
        const blob = await encode(canvas, preset.quality);
        if (!cancelled) {
          setResult(blob ? { blob, width: canvas.width, height: canvas.height } : null);
          if (!blob) setLoadError(t('inventory.media.errors.cannotEdit'));
        }
      } catch {
        // A saved photo from a server that does not allow editing.
        if (!cancelled) setLoadError(t('inventory.media.errors.cannotEdit'));
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rotated, area, brightness, quality, t]);

  const canPan = area && rotated && (area.width < rotated.width || area.height < rotated.height);

  const onPointerDown = (event) => {
    if (!canPan) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, pan };
  };
  const onPointerMove = (event) => {
    const start = dragRef.current;
    if (!start || !area || !rotated) return;
    const shown = previewRef.current?.getBoundingClientRect();
    if (!shown?.width) return;
    const perPixel = area.width / shown.width;
    const spareX = (rotated.width - area.width) / 2;
    const spareY = (rotated.height - area.height) / 2;
    const clamp = (value) => Math.min(1, Math.max(-1, value));
    setPan({
      x: spareX > 0 ? clamp(start.pan.x - ((event.clientX - start.x) * perPixel) / spareX) : 0,
      y: spareY > 0 ? clamp(start.pan.y - ((event.clientY - start.y) * perPixel) / spareY) : 0,
    });
  };
  const onPointerUp = () => {
    dragRef.current = null;
  };

  const turn = (by) => {
    setRotation((value) => (value + by + 360) % 360);
    setPan({ x: 0, y: 0 });
  };

  const save = async () => {
    if (!result?.blob) return;
    setSaving(true);
    try {
      const ext = result.blob.type === 'image/webp' ? 'webp' : 'jpg';
      const base = source instanceof File ? source.name.replace(/\.[^.]+$/, '') : 'product-photo';
      const file = new File([result.blob], `${base || 'product-photo'}.${ext}`, { type: result.blob.type });
      await onSave?.(file);
    } finally {
      setSaving(false);
    }
  };

  const chip = (active) =>
    `rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
      active
        ? 'border-primary bg-primary text-white'
        : 'border-secondary-200 text-secondary-600 hover:border-primary/60 dark:border-slate-700 dark:text-secondary-300'
    }`;

  const footer = (
    <>
      <button id="photo-editor-cancel" type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
        {t('common.cancel')}
      </button>
      <button
        id="photo-editor-save"
        type="button"
        className="btn-primary"
        onClick={save}
        disabled={!result?.blob || saving || Boolean(loadError)}
      >
        {saving ? t('inventory.media.uploading') : t('inventory.media.usePhoto')}
      </button>
    </>
  );

  return (
    <Dialog isOpen={isOpen} onClose={saving ? () => {} : onClose} title={t('inventory.media.editPhoto')} size="full" footer={footer}>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_240px]">
        <div className="flex min-h-[260px] items-center justify-center rounded-2xl bg-[repeating-conic-gradient(#f1f1f1_0_25%,#fafafa_0_50%)] bg-[length:20px_20px] p-3 dark:bg-slate-900">
          {loadError ? (
            <p className="max-w-xs text-center text-sm text-rose-600">{loadError}</p>
          ) : !image ? (
            <span className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          ) : (
            <canvas
              ref={previewRef}
              aria-label={t('inventory.media.preview')}
              className={`max-h-[55vh] max-w-full rounded-lg shadow-md ${canPan ? 'cursor-grab touch-none active:cursor-grabbing' : ''}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            />
          )}
        </div>

        <div className="space-y-5">
          <div>
            <p className="label">{t('inventory.media.shape')}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PHOTO_SHAPES.map((entry) => (
                <button
                  key={entry.id}
                  id={`photo-editor-shape-${entry.id}`}
                  type="button"
                  className={chip(shape === entry.id)}
                  aria-pressed={shape === entry.id}
                  onClick={() => {
                    setShape(entry.id);
                    setPan({ x: 0, y: 0 });
                  }}
                >
                  {t(`inventory.media.shapes.${entry.id}`)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="label" htmlFor="photo-editor-zoom">{t('inventory.media.zoom')}</label>
              <span className="text-xs text-secondary-500">{zoom.toFixed(1)}×</span>
            </div>
            <input
              id="photo-editor-zoom"
              type="range"
              min="1"
              max="3"
              step="0.05"
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
              className="mt-2 w-full accent-primary"
            />
            {canPan ? <p className="mt-1 text-[11px] text-secondary-500">{t('inventory.media.dragHint')}</p> : null}
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="label" htmlFor="photo-editor-brightness">
                <Sun size={13} className="mr-1 inline" />
                {t('inventory.media.brightness')}
              </label>
              <span className="text-xs text-secondary-500">{brightness}%</span>
            </div>
            <input
              id="photo-editor-brightness"
              type="range"
              min="70"
              max="140"
              step="1"
              value={brightness}
              onChange={(event) => setBrightness(Number(event.target.value))}
              className="mt-2 w-full accent-primary"
            />
          </div>

          <div className="flex gap-2">
            <button id="photo-editor-rotate-left" type="button" className="btn-secondary flex-1 gap-1.5 text-xs" onClick={() => turn(-90)}>
              <RotateCcw size={14} /> {t('inventory.media.rotateLeft')}
            </button>
            <button id="photo-editor-rotate-right" type="button" className="btn-secondary flex-1 gap-1.5 text-xs" onClick={() => turn(90)}>
              <RotateCw size={14} /> {t('inventory.media.rotateRight')}
            </button>
          </div>

          <div>
            <p className="label">{t('inventory.media.quality')}</p>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {Object.keys(PHOTO_QUALITY).map((id) => (
                <button
                  key={id}
                  id={`photo-editor-quality-${id}`}
                  type="button"
                  className={chip(quality === id)}
                  aria-pressed={quality === id}
                  onClick={() => setQuality(id)}
                >
                  {t(`inventory.media.qualities.${id}`)}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-secondary-500">{t(`inventory.media.qualityHints.${quality}`)}</p>
          </div>

          {error ? (
            <p id="photo-editor-upload-error" role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
              {error}
            </p>
          ) : null}

          <div id="photo-editor-size" className="rounded-xl bg-mist px-3 py-2 text-xs text-secondary-600 dark:bg-slate-900">
            {result?.blob ? (
              <>
                <p className="font-semibold text-ink">
                  {originalSize
                    ? t('inventory.media.sizeChange', { before: formatBytes(originalSize), after: formatBytes(result.blob.size) })
                    : t('inventory.media.sizeAfter', { after: formatBytes(result.blob.size) })}
                </p>
                <p className="mt-0.5">
                  {result.width} × {result.height} px · {result.blob.type === 'image/webp' ? 'WebP' : 'JPEG'}
                </p>
              </>
            ) : (
              <p>{t('inventory.media.measuring')}</p>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
