import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth.jsx';
import { toQueryKey } from '../queryKey';
import { getReportErrorCode, getReportErrorMessage, rememberReportBlock } from './access';

/**
 * Loads one read-only report and reloads it whenever its params change. Only
 * the newest request may write state, so a slow answer for an old date range
 * never replaces a newer one.
 *
 * `fetcher(params, options)` is an `api.*` report call. Pass `enabled: false`
 * to hold off (no business picked yet, or no access).
 */
export function useReportQuery(fetcher, params, { enabled = true } = {}) {
  const { businessId } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(Boolean(enabled));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const requestId = useRef(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const paramsKey = toQueryKey(params || {});
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const load = useCallback(async ({ force = false } = {}) => {
    const current = ++requestId.current;
    if (!enabled || !businessId) {
      setLoading(false);
      return;
    }
    if (force) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const payload = await fetcherRef.current(paramsRef.current || {}, force ? { force: true } : {});
      if (current === requestId.current) setData(payload || null);
    } catch (err) {
      if (current !== requestId.current) return;
      rememberReportBlock(businessId, err);
      setError({
        status: err?.status || 0,
        code: getReportErrorCode(err),
        message: getReportErrorMessage(err),
      });
      setData(null);
    } finally {
      if (current === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
    // paramsKey stands in for params: a new object with the same values is the same request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId, enabled, paramsKey]);

  useEffect(() => {
    load();
    return () => {
      requestId.current += 1;
    };
  }, [load]);

  const refresh = useCallback(() => load({ force: true }), [load]);

  return { data, loading, refreshing, error, refresh };
}
