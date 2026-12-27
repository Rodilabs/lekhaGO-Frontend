import { describe, expect, it } from 'vitest';
import {
  formatGb,
  formatGbLimit,
  isSellerStorageFailure,
  storageCardState,
  storageFormMissing,
  storageFormToBody,
  storageReadOnlyError,
  storageSettingsPath,
  storageToForm,
  usageBarPercent,
  usageTone,
} from './storage';
import { storeStorageEn, storeStorageNe } from './storageStrings';

const saved = {
  configured: true,
  provider: 'r2',
  isEnabled: true,
  uploadsGoTo: 'own_bucket',
  status: 'connected',
  accountId: '0123456789abcdef0123456789abcdef',
  bucket: 'kangaroo-media',
  jurisdiction: 'default',
  publicBaseUrl: 'https://media.kangaroomobile.com',
  keyPrefix: 'pasalmanager',
  hint: { accessKeyIdEnd: '6789', secretSet: true },
};

describe('storageCardState', () => {
  it('asks to connect when nothing is saved', () => {
    expect(storageCardState(null)).toBe('connect');
    expect(storageCardState({ configured: false, status: 'not_connected' })).toBe('connect');
  });
  it('shows connected, off and failing', () => {
    expect(storageCardState(saved)).toBe('connected');
    expect(storageCardState({ ...saved, isEnabled: false, status: 'not_checked' })).toBe('off');
    expect(storageCardState({ ...saved, isEnabled: false, status: 'failing' })).toBe('off');
    expect(storageCardState({ ...saved, status: 'failing' })).toBe('failing');
  });
});

describe('formatGb', () => {
  it('shows GB with one decimal', () => {
    expect(formatGb(1288490188)).toBe('1.2 GB');
    expect(formatGb(10737418240)).toBe('10.0 GB');
  });
  it('falls back to MB for a small bucket', () => {
    expect(formatGb(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatGb(0)).toBe('0 GB');
  });
  it('shows the free tier without .0', () => {
    expect(formatGbLimit(10737418240)).toBe('10 GB');
  });
});

describe('usage', () => {
  it('takes the colour from the server flags', () => {
    expect(usageTone({ nearFreeTier: false, overFreeTier: false })).toBe('normal');
    expect(usageTone({ nearFreeTier: true, overFreeTier: false })).toBe('near');
    expect(usageTone({ nearFreeTier: true, overFreeTier: true })).toBe('over');
  });
  it('keeps the bar between 0 and 100', () => {
    expect(usageBarPercent({ percentOfFreeTier: 12 })).toBe(12);
    expect(usageBarPercent({ percentOfFreeTier: 140 })).toBe(100);
    expect(usageBarPercent({})).toBe(0);
  });
});

describe('storageFormToBody', () => {
  it('sends every filled field on the first save', () => {
    const form = {
      ...storageToForm(null),
      accountId: ' 0123456789abcdef0123456789abcdef ',
      bucket: 'kangaroo-media',
      publicBaseUrl: 'https://media.kangaroomobile.com',
      accessKeyId: 'AK',
      secretAccessKey: 'SK',
    };
    expect(storageFormToBody(form, null)).toEqual({
      accountId: '0123456789abcdef0123456789abcdef',
      bucket: 'kangaroo-media',
      publicBaseUrl: 'https://media.kangaroomobile.com',
      jurisdiction: 'default',
      keyPrefix: 'pasalmanager',
      accessKeyId: 'AK',
      secretAccessKey: 'SK',
      isEnabled: true,
    });
  });
  it('sends only changed fields later, and never empty keys', () => {
    const form = { ...storageToForm(saved), bucket: 'new-bucket' };
    expect(storageFormToBody(form, saved)).toEqual({ bucket: 'new-bucket', isEnabled: true });
  });
  it('never fills the key boxes from the saved settings', () => {
    const form = storageToForm(saved);
    expect(form.accessKeyId).toBe('');
    expect(form.secretAccessKey).toBe('');
  });
});

describe('storageFormMissing', () => {
  it('needs keys only when none are saved', () => {
    const form = { ...storageToForm(null), accountId: 'a', bucket: 'b', publicBaseUrl: 'https://x' };
    expect(storageFormMissing(form, null)).toBe('accessKeyId');
    expect(storageFormMissing(storageToForm(saved), saved)).toBe('');
  });
});

describe('errors', () => {
  it('keeps the form read-only while the server is not ready', () => {
    expect(storageReadOnlyError({ status: 503, payload: { code: 'STORAGE_TABLE_MISSING' } })).toBe(true);
    expect(storageReadOnlyError({ status: 503, payload: { code: 'PAYMENTS_NOT_CONFIGURED' } })).toBe(true);
    expect(storageReadOnlyError({ status: 422, payload: { code: 'STORAGE_CHECK_FAILED' } })).toBe(false);
  });
  it('spots an upload refused by the shop bucket', () => {
    expect(isSellerStorageFailure({ status: 502, payload: { code: 'SELLER_STORAGE_FAILED' } })).toBe(true);
    expect(isSellerStorageFailure({ status: 502, payload: {} })).toBe(false);
  });
  it('links to Settings → Online store → Storage', () => {
    expect(storageSettingsPath()).toBe('/app/settings?tab=online-store&section=storage');
  });
});

describe('strings', () => {
  const keys = (object, prefix = '') => Object.entries(object).flatMap(([key, value]) => (
    value && typeof value === 'object' ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`]
  ));
  it('has a Nepali word for every English one', () => {
    expect(keys(storeStorageNe).sort()).toEqual(keys(storeStorageEn).sort());
  });
});
