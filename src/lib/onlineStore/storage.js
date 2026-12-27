/**
 * Own storage: the shop's own Cloudflare R2 bucket for its uploads
 * (backend: /api/online-store/storage, and the same under
 * /api/super-admin/clients/:id/storage for the platform admin).
 *
 * Every figure (space used, percent of the free 10 GB, near / over the free
 * tier) comes from the server. This file only picks what to show and formats.
 */
import { api } from '@/lib/api';
import { formatBytes } from '@/lib/inventory/mediaTools';

export const STORAGE_JURISDICTIONS = Object.freeze(['default', 'eu', 'fedramp']);
export const DEFAULT_KEY_PREFIX = 'pasalmanager';
export const STORAGE_SECTION = 'storage';

// Server codes that mean the form must stay read-only.
const READ_ONLY_CODES = Object.freeze(['STORAGE_TABLE_MISSING', 'PAYMENTS_NOT_CONFIGURED']);

const GB = 1024 * 1024 * 1024;

/** The five calls, for the shop owner or (with a client id) the platform admin. */
export function storageApi(clientId = '') {
  if (clientId) {
    return {
      get: () => api.getClientStorage(clientId),
      save: (body) => api.saveClientStorage(clientId, body),
      check: () => api.checkClientStorage(clientId),
      usage: () => api.countClientStorageUsage(clientId),
      remove: () => api.disconnectClientStorage(clientId),
    };
  }
  return {
    get: () => api.getStoreStorage(),
    save: (body) => api.saveStoreStorage(body),
    check: () => api.checkStoreStorage(),
    usage: () => api.countStoreStorageUsage(),
    remove: () => api.disconnectStoreStorage(),
  };
}

/**
 * Which top card to show:
 * - connect: nothing saved yet
 * - off: saved but switched off (uploads go to PasalManager storage)
 * - failing: switched on but the bucket refused the last test or upload
 * - connected: switched on and working
 */
export function storageCardState(storage) {
  if (!storage || storage.configured !== true || storage.status === 'not_connected') return 'connect';
  if (storage.isEnabled !== true) return 'off';
  if (storage.status === 'failing') return 'failing';
  return 'connected';
}

/** "1.2 GB" (one decimal). Under 0.1 GB it falls back to KB / MB so a new bucket does not read "0.0 GB". */
export function formatGb(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '0 GB';
  if (value < GB / 10) return formatBytes(value);
  return `${(value / GB).toFixed(1)} GB`;
}

/** "10 GB": the free tier, without a trailing ".0". */
export function formatGbLimit(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '10 GB';
  const gb = value / GB;
  return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
}

/** Bar colour from the server's flags: normal, amber near the free 10 GB, red above it. */
export function usageTone(usage) {
  if (usage?.overFreeTier === true) return 'over';
  if (usage?.nearFreeTier === true) return 'near';
  return 'normal';
}

/** Bar width in percent, from the server's percentOfFreeTier (kept between 0 and 100). */
export function usageBarPercent(usage) {
  const value = Number(usage?.percentOfFreeTier);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(100, value);
}

/** The form's starting values. Keys are always empty: the saved ones never come back. */
export function storageToForm(storage) {
  return {
    accountId: storage?.accountId || '',
    bucket: storage?.bucket || '',
    publicBaseUrl: storage?.publicBaseUrl || '',
    accessKeyId: '',
    secretAccessKey: '',
    jurisdiction: STORAGE_JURISDICTIONS.includes(storage?.jurisdiction) ? storage.jurisdiction : 'default',
    keyPrefix: storage?.keyPrefix || DEFAULT_KEY_PREFIX,
  };
}

/** True when the saved settings already hold both keys, so the key boxes may stay empty. */
export function keysSaved(storage) {
  return storage?.configured === true && storage?.hint?.secretSet === true;
}

/**
 * The PUT body for "Test and connect". The first save sends every field;
 * later saves send only what changed, and the keys only when typed again.
 * isEnabled is always true: the server tests the keys before switching on.
 */
export function storageFormToBody(form = {}, storage = null) {
  const first = storage?.configured !== true;
  const saved = storageToForm(storage);
  const body = {};
  ['accountId', 'bucket', 'publicBaseUrl', 'jurisdiction', 'keyPrefix'].forEach((field) => {
    const value = String(form[field] ?? '').trim();
    if (first ? value !== '' : value !== saved[field]) body[field] = value;
  });
  const accessKeyId = String(form.accessKeyId || '').trim();
  const secretAccessKey = String(form.secretAccessKey || '').trim();
  if (accessKeyId) body.accessKeyId = accessKeyId;
  if (secretAccessKey) body.secretAccessKey = secretAccessKey;
  body.isEnabled = true;
  return body;
}

/** The first empty box the user must fill before saving, or ''. The server checks the rest. */
export function storageFormMissing(form = {}, storage = null) {
  const required = ['accountId', 'bucket', 'publicBaseUrl'];
  if (!keysSaved(storage)) required.push('accessKeyId', 'secretAccessKey');
  return required.find((field) => !String(form[field] || '').trim()) || '';
}

/** The server's message, as-is. */
export function storageErrorText(err, fallback = '') {
  return err?.payload?.message || err?.message || fallback;
}

/** True when the server is not ready (migration or secret missing): show the message, keep the form read-only. */
export function storageReadOnlyError(err) {
  return err?.status === 503 && READ_ONLY_CODES.includes(err?.payload?.code);
}

/** True for "the shop's own bucket refused the file" on an upload. */
export function isSellerStorageFailure(err) {
  return err?.status === 502 && err?.payload?.code === 'SELLER_STORAGE_FAILED';
}

/** Where "Check storage" goes: Settings → Online store → Storage. */
export function storageSettingsPath() {
  return `/app/settings?tab=online-store&section=${STORAGE_SECTION}`;
}
