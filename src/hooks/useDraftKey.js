import { useCallback, useRef } from 'react';

export const newDraftKey = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

/**
 * One Idempotency-Key for the bill being entered. The same key goes with
 * every try of that bill, so if the server already saved it (the answer was
 * lost on a slow connection) a retry gets the saved bill back instead of
 * making a second one.
 *
 *   const saveOnce = useDraftKey();
 *   const created = await saveOnce((idempotencyKey) => api.createSale(body, { idempotencyKey }));
 *
 * After a save goes through, the next bill gets a new key. If the server says
 * this key was already used for a different bill (IDEMPOTENCY_KEY_REUSED), the
 * person is shown that message once and the next try gets a new key too.
 */
export default function useDraftKey() {
  const keyRef = useRef(null);
  if (keyRef.current === null) keyRef.current = newDraftKey();

  return useCallback(async (save) => {
    try {
      const result = await save(keyRef.current);
      keyRef.current = newDraftKey();
      return result;
    } catch (error) {
      if (error?.payload?.code === 'IDEMPOTENCY_KEY_REUSED') keyRef.current = newDraftKey();
      throw error;
    }
  }, []);
}
