// Product photos and short videos: size presets, file checks and the math
// the photo editor uses. Kept free of the DOM so it can be tested.

export const MAX_PRODUCT_MEDIA = 8;
export const MAX_PRODUCT_VIDEOS = 2;
export const VIDEO_MAX_SECONDS = 60;
export const VIDEO_MAX_BYTES = 40 * 1024 * 1024;
export const PHOTO_MAX_INPUT_BYTES = 20 * 1024 * 1024;

/**
 * How a photo is saved. The long side is capped and the photo is saved as
 * WebP (JPEG where the browser cannot make WebP). "balanced" keeps product
 * photos sharp on a phone and a laptop at a fraction of the camera size.
 */
export const PHOTO_QUALITY = Object.freeze({
  high: { maxSide: 2000, quality: 0.9 },
  balanced: { maxSide: 1600, quality: 0.82 },
  small: { maxSide: 1200, quality: 0.72 },
});
export const DEFAULT_PHOTO_QUALITY = "balanced";

/** Photo shapes: null keeps the photo's own shape. */
export const PHOTO_SHAPES = Object.freeze([
  { id: "original", ratio: null },
  { id: "square", ratio: 1 },
  { id: "portrait", ratio: 3 / 4 },
  { id: "landscape", ratio: 4 / 3 },
]);

export const isVideoFile = (file) => /^video\//.test(String(file?.type || ""));
export const isImageFile = (file) => /^image\//.test(String(file?.type || ""));

/** "1.4 MB", "820 KB". */
export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return "0 KB";
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(value >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(value / 1024))} KB`;
}

/** "0:07", "1:05". */
export function formatSeconds(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** The size to save at: never larger than the photo, long side at most maxSide. */
export function fitWithin(width, height, maxSide) {
  const w = Math.max(1, Math.round(Number(width) || 1));
  const h = Math.max(1, Math.round(Number(height) || 1));
  const scale = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/**
 * The part of the (already rotated) photo to keep for a shape ratio, centred,
 * then moved by panX / panY (-1 to 1) and narrowed by zoom (1 = largest).
 * Returns { x, y, width, height } in photo pixels.
 */
export function cropArea({ width, height, ratio = null, zoom = 1, panX = 0, panY = 0 }) {
  const W = Math.max(1, width);
  const H = Math.max(1, height);
  let cw = W;
  let ch = H;
  if (ratio) {
    if (W / H > ratio) cw = H * ratio;
    else ch = W / ratio;
  }
  const z = Math.min(4, Math.max(1, Number(zoom) || 1));
  cw /= z;
  ch /= z;
  const clamp = (v) => Math.min(1, Math.max(-1, Number(v) || 0));
  const x = (W - cw) / 2 + clamp(panX) * ((W - cw) / 2);
  const y = (H - ch) / 2 + clamp(panY) * ((H - ch) / 2);
  return { x: Math.round(x), y: Math.round(y), width: Math.round(cw), height: Math.round(ch) };
}

/** The photo's width and height after turning it by 0, 90, 180 or 270 degrees. */
export function rotatedSize(width, height, rotation = 0) {
  return Math.abs(rotation) % 180 === 90 ? { width: height, height: width } : { width, height };
}

/**
 * Checks a photo before the editor opens. Returns an i18n key under
 * inventory.media.errors, or "".
 */
export function checkPhotoFile(file) {
  if (!isImageFile(file)) return "notMedia";
  if (file.size > PHOTO_MAX_INPUT_BYTES) return "photoTooBig";
  return "";
}

/**
 * Checks a video once its length is known (seconds, or NaN before that).
 * The editor can trim a longer clip, so length is checked against the part
 * that will be kept.
 */
export function checkVideoFile(file, { keptSeconds = 0, videoCount = 0 } = {}) {
  if (!isVideoFile(file)) return "notMedia";
  if (videoCount >= MAX_PRODUCT_VIDEOS) return "tooManyVideos";
  if (file.size > VIDEO_MAX_BYTES) return "videoTooBig";
  if (keptSeconds > VIDEO_MAX_SECONDS + 0.5) return "videoTooLong";
  return "";
}

// ── The media list in the item form ───────────────────────────────────
// online.media is one ordered list: [{ type: "image" | "video", url, posterUrl }].
// The server keeps photos (images) and videos apart; the position in this
// list becomes each one's sortOrder so the gallery order survives.

const cleanUrl = (value) => String(value ?? "").trim();

/** Photos and videos from a saved product, in gallery order. */
export function readProductMedia(product = {}) {
  const entries = [];
  const images = Array.isArray(product?.images) ? product.images : [];
  images.forEach((entry, index) => {
    const url = cleanUrl(typeof entry === "string" ? entry : entry?.url);
    if (!url) return;
    const order = Number(entry?.sortOrder);
    entries.push({ type: "image", url, posterUrl: null, order: Number.isFinite(order) ? order : index, index });
  });
  if (!entries.length && cleanUrl(product?.imageUrl)) {
    entries.push({ type: "image", url: cleanUrl(product.imageUrl), posterUrl: null, order: 0, index: 0 });
  }
  const videos = Array.isArray(product?.videos) ? product.videos : [];
  videos.forEach((entry, index) => {
    const url = cleanUrl(entry?.url);
    if (!url) return;
    const order = Number(entry?.sortOrder);
    entries.push({
      type: "video",
      url,
      posterUrl: cleanUrl(entry?.posterUrl) || null,
      order: Number.isFinite(order) ? order : 1000 + index,
      index: 1000 + index,
    });
  });
  const seen = new Set();
  return entries
    .sort((a, b) => a.order - b.order
      || (a.type === b.type ? 0 : a.type === "image" ? -1 : 1)
      || a.index - b.index)
    .filter((entry) => (seen.has(entry.url) ? false : seen.add(entry.url)))
    .slice(0, MAX_PRODUCT_MEDIA)
    .map(({ type, url, posterUrl }) => ({ type, url, posterUrl }));
}

/** { images, imageUrl, videos } for a save. The first photo is the main one. */
export function mediaToFields(media = []) {
  const list = (Array.isArray(media) ? media : [])
    .filter((entry) => entry && cleanUrl(entry.url))
    .slice(0, MAX_PRODUCT_MEDIA);
  const images = [];
  const videos = [];
  list.forEach((entry, sortOrder) => {
    if (entry.type === "video") {
      if (videos.length < MAX_PRODUCT_VIDEOS) {
        videos.push({ url: cleanUrl(entry.url), posterUrl: cleanUrl(entry.posterUrl) || null, sortOrder });
      }
    } else {
      images.push({ url: cleanUrl(entry.url), sortOrder });
    }
  });
  return { images, imageUrl: images[0]?.url || null, videos };
}

/** Moves the entry at `from` to `to`. */
export function moveMedia(media = [], from, to) {
  const list = [...media];
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return list;
  const [picked] = list.splice(from, 1);
  list.splice(to, 0, picked);
  return list;
}

/** Puts a photo first (the main photo shown in lists and on the website). */
export function makeMainPhoto(media = [], index) {
  if (media[index]?.type !== "image") return media;
  return moveMedia(media, index, 0);
}
