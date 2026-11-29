import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  consumeJustUpdated,
  fetchDeployedBuildId,
  isNewDeployment,
  markJustUpdated,
} from './pwa.js';

describe('deployment check', () => {
  it('reads the build id from version.json without using the cache', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ buildId: 'b2' }) });
    await expect(fetchDeployedBuildId(fetchImpl)).resolves.toBe('b2');
    expect(fetchImpl.mock.calls[0][0]).toMatch(/^\/version\.json\?t=\d+$/);
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
  });

  it('returns null when the file is missing, broken or offline', async () => {
    await expect(fetchDeployedBuildId(vi.fn().mockResolvedValue({ ok: false }))).resolves.toBeNull();
    await expect(fetchDeployedBuildId(vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }))).resolves.toBeNull();
    await expect(fetchDeployedBuildId(vi.fn().mockRejectedValue(new Error('offline')))).resolves.toBeNull();
  });

  it('only reports a new deployment when both ids are known and differ', () => {
    expect(isNewDeployment('b1', 'b2')).toBe(true);
    expect(isNewDeployment('b1', 'b1')).toBe(false);
    expect(isNewDeployment('b1', null)).toBe(false);
    expect(isNewDeployment('', 'b2')).toBe(false);
  });
});

describe('just-updated notice', () => {
  afterEach(() => window.sessionStorage.clear());

  it('fires once after an update reload', () => {
    markJustUpdated();
    expect(consumeJustUpdated()).toBe(true);
    expect(consumeJustUpdated()).toBe(false);
  });

  it('ignores a stale flag', () => {
    window.sessionStorage.setItem('mms:just-updated', String(Date.now() - 5 * 60 * 1000));
    expect(consumeJustUpdated()).toBe(false);
  });
});
