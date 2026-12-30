import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import useDraftKey from './useDraftKey';

describe('useDraftKey', () => {
  it('keeps the same key on every try of one bill and makes a new one after it saves', async () => {
    const { result } = renderHook(() => useDraftKey());
    const keys = [];
    const offline = Object.assign(new Error('offline'), {});
    await expect(result.current(async (key) => { keys.push(key); throw offline; })).rejects.toThrow('offline');
    await result.current(async (key) => { keys.push(key); return { id: 'sale-1' }; });
    await result.current(async (key) => { keys.push(key); return { id: 'sale-2' }; });
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(keys[0].length).toBeGreaterThanOrEqual(8);
  });

  it('moves to a new key once the server says the key belongs to another bill', async () => {
    const { result } = renderHook(() => useDraftKey());
    const keys = [];
    const reused = Object.assign(new Error('already saved'), { payload: { code: 'IDEMPOTENCY_KEY_REUSED' } });
    await expect(result.current(async (key) => { keys.push(key); throw reused; })).rejects.toThrow();
    await result.current(async (key) => { keys.push(key); return {}; });
    expect(keys[1]).not.toBe(keys[0]);
  });
});
