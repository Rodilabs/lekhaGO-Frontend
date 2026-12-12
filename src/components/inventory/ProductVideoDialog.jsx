import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import Switch from '@/components/ui/Switch.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import {
  VIDEO_MAX_BYTES,
  VIDEO_MAX_SECONDS,
  checkVideoFile,
  formatBytes,
  formatSeconds,
} from '@/lib/inventory/mediaTools.js';

// A still from the video at its current time, as a WebP (or JPEG) file.
async function captureStill(video) {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) return null;
  const scale = Math.min(1, 1280 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  const toBlob = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.8));
  let blob = await toBlob('image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg');
  if (!blob) return null;
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  return new File([blob], `video-cover.${ext}`, { type: blob.type });
}

const seekTo = (video, time) =>
  new Promise((resolve) => {
    if (Math.abs(video.currentTime - time) < 0.05) {
      resolve();
      return;
    }
    const done = () => {
      video.removeEventListener('seeked', done);
      resolve();
    };
    video.addEventListener('seeked', done);
    video.currentTime = time;
    window.setTimeout(done, 1500);
  });

/**
 * Checks a short product video before it is uploaded and lets the person keep
 * only part of it and take the sound out. The server makes the video smaller
 * (720p) and cuts it; a still from the start of the kept part is sent along
 * as the video's cover in case the server cannot make one.
 *
 * onSave({ file, start, end, mute, cover }) uploads it.
 */
export default function ProductVideoDialog({ isOpen, file, videoCount = 0, error: uploadError = '', onClose, onSave }) {
  const { t } = useI18n();
  const videoRef = useRef(null);
  const [url, setUrl] = useState('');
  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [mute, setMute] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !file) return undefined;
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    setDuration(0);
    setStart(0);
    setEnd(0);
    setMute(false);
    setLoadError('');
    return () => URL.revokeObjectURL(objectUrl);
  }, [isOpen, file]);

  const kept = Math.max(0, end - start);
  const error = file
    ? checkVideoFile(file, { keptSeconds: duration ? kept : 0, videoCount })
    : '';

  const onLoaded = () => {
    const video = videoRef.current;
    const length = Number(video?.duration);
    if (!Number.isFinite(length) || length <= 0) {
      setLoadError(t('inventory.media.errors.cannotOpen'));
      return;
    }
    setDuration(length);
    setEnd(Math.min(length, VIDEO_MAX_SECONDS));
  };

  const changeStart = (value) => {
    const next = Math.min(Number(value), Math.max(0, end - 1));
    setStart(next);
    if (videoRef.current) videoRef.current.currentTime = next;
  };
  const changeEnd = (value) => {
    const next = Math.max(Number(value), start + 1);
    setEnd(Math.min(duration, next));
    if (videoRef.current) videoRef.current.currentTime = Math.max(start, next - 1);
  };

  // Play only the kept part.
  const onTimeUpdate = () => {
    const video = videoRef.current;
    if (video && end && video.currentTime > end) {
      video.pause();
      video.currentTime = start;
    }
  };

  const save = async () => {
    if (error || loadError || !duration) return;
    setSaving(true);
    try {
      let cover = null;
      const video = videoRef.current;
      if (video) {
        video.pause();
        await seekTo(video, Math.min(duration, start + 0.1));
        cover = await captureStill(video).catch(() => null);
      }
      const trimmed = start > 0.05 || end < duration - 0.05;
      await onSave?.({
        file,
        start: trimmed ? Number(start.toFixed(2)) : undefined,
        end: trimmed ? Number(end.toFixed(2)) : undefined,
        mute,
        cover,
      });
    } finally {
      setSaving(false);
    }
  };

  const footer = (
    <>
      <button id="video-dialog-cancel" type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
        {t('common.cancel')}
      </button>
      <button
        id="video-dialog-save"
        type="button"
        className="btn-primary"
        onClick={save}
        disabled={saving || Boolean(error) || Boolean(loadError) || !duration}
      >
        {saving ? t('inventory.media.uploadingVideo') : t('inventory.media.useVideo')}
      </button>
    </>
  );

  return (
    <Dialog
      isOpen={isOpen}
      onClose={saving ? () => {} : onClose}
      title={t('inventory.media.addVideo')}
      size="full"
      footer={footer}
    >
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_260px]">
        <div className="flex min-h-[240px] items-center justify-center overflow-hidden rounded-2xl bg-black">
          {url ? (
            <video
              ref={videoRef}
              src={url}
              controls
              playsInline
              muted={mute}
              preload="metadata"
              className="max-h-[55vh] w-full"
              onLoadedMetadata={onLoaded}
              onError={() => setLoadError(t('inventory.media.errors.cannotOpen'))}
              onTimeUpdate={onTimeUpdate}
            />
          ) : null}
        </div>

        <div className="space-y-5">
          <div className="rounded-xl bg-mist px-3 py-2 text-xs text-secondary-600 dark:bg-slate-900">
            <p className="font-semibold text-ink">{file?.name}</p>
            <p className="mt-0.5">
              {formatBytes(file?.size)} · {duration ? formatSeconds(duration) : '…'}
            </p>
          </div>

          {duration ? (
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between">
                  <label className="label" htmlFor="video-dialog-start">{t('inventory.media.trimStart')}</label>
                  <span className="text-xs text-secondary-500">{formatSeconds(start)}</span>
                </div>
                <input
                  id="video-dialog-start"
                  type="range"
                  min="0"
                  max={duration}
                  step="0.1"
                  value={start}
                  onChange={(event) => changeStart(event.target.value)}
                  className="mt-2 w-full accent-primary"
                />
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label className="label" htmlFor="video-dialog-end">{t('inventory.media.trimEnd')}</label>
                  <span className="text-xs text-secondary-500">{formatSeconds(end)}</span>
                </div>
                <input
                  id="video-dialog-end"
                  type="range"
                  min="0"
                  max={duration}
                  step="0.1"
                  value={end}
                  onChange={(event) => changeEnd(event.target.value)}
                  className="mt-2 w-full accent-primary"
                />
              </div>
              <p className={`text-xs font-semibold ${kept > VIDEO_MAX_SECONDS + 0.5 ? 'text-rose-600' : 'text-secondary-600'}`}>
                {t('inventory.media.kept', { kept: formatSeconds(kept), max: formatSeconds(VIDEO_MAX_SECONDS) })}
              </p>
            </div>
          ) : null}

          <Switch
            id="video-dialog-mute"
            checked={mute}
            onChange={setMute}
            label={t('inventory.media.mute')}
            hint={t('inventory.media.muteHint')}
          />

          {uploadError ? (
            <p id="video-dialog-upload-error" role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
              {uploadError}
            </p>
          ) : null}

          {error || loadError ? (
            <p id="video-dialog-error" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
              {loadError || t(`inventory.media.errors.${error}`, {
                max: formatSeconds(VIDEO_MAX_SECONDS),
                size: formatBytes(VIDEO_MAX_BYTES),
              })}
            </p>
          ) : (
            <p className="text-[11px] text-secondary-500">{t('inventory.media.videoHint')}</p>
          )}
        </div>
      </div>
    </Dialog>
  );
}
