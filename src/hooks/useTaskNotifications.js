import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  EMPTY_TASKS_NOTIFICATION_SUMMARY,
  emitTasksSync,
  subscribeToTasksSync,
} from '../lib/tasks';
import { useSSEEvent, SSE_EVENTS } from './useSSE';

// One summary shared by every mounted instance (Topbar bell + Dashboard
// cards). Previously each instance fired its own
// `/api/tasks/notifications/summary` request on mount, so the endpoint was
// always hit twice on the same screen.
let sharedBusinessId = '';
let sharedSummary = EMPTY_TASKS_NOTIFICATION_SUMMARY;
let sharedFetchedAt = 0;
// A request already on the wire that late mounters join instead of duplicating.
let sharedInflight = null;
let lastNetworkStartAt = 0;
const summaryListeners = new Set();

// Freshness mirrors the API short cache TTL, so a remount never refetches
// data another instance just loaded.
const SHARED_TTL_MS = 15_000;
// Collapse an SSE event together with its tasks-sync echo into one fetch.
const EVENT_DEBOUNCE_MS = 250;
// A fetch already covered this window (mount-vs-event race, or our own
// mark-all-read echo) — don't fire another request for it.
const EVENT_COOLDOWN_MS = 2_000;

function broadcastSummary(next) {
  sharedSummary = next;
  summaryListeners.forEach((listener) => {
    try {
      listener(next);
    } catch {
      // A stale listener must never break the fetch.
    }
  });
}

function readSharedSummary(businessId) {
  if (!businessId || businessId !== sharedBusinessId) return null;
  if (sharedSummary === EMPTY_TASKS_NOTIFICATION_SUMMARY) return null;
  if (Date.now() - sharedFetchedAt > SHARED_TTL_MS) return null;
  return sharedSummary;
}

export function useTaskNotifications({ enabled = true } = {}) {
  const { businessId, canViewFeature } = useAuth();
  const canViewTasks = canViewFeature('tasks');
  const isEnabled = enabled && Boolean(businessId) && canViewTasks;
  const [summary, setSummary] = useState(
    () => readSharedSummary(businessId) || EMPTY_TASKS_NOTIFICATION_SUMMARY,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const stateRef = useRef({ isEnabled, businessId });
  stateRef.current = { isEnabled, businessId };
  const debounceRef = useRef(null);

  // Every instance renders the same shared summary, so a fetch triggered by
  // one instance updates the other without an extra request.
  useEffect(() => {
    const listener = (next) => {
      if (stateRef.current.isEnabled) setSummary(next);
    };
    summaryListeners.add(listener);
    return () => {
      summaryListeners.delete(listener);
    };
  }, []);

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  const refresh = useCallback(async ({ silent = false, force = false } = {}) => {
    const { isEnabled: active, businessId: scope } = stateRef.current;
    if (!active) {
      setSummary(EMPTY_TASKS_NOTIFICATION_SUMMARY);
      setError('');
      setLoading(false);
      return EMPTY_TASKS_NOTIFICATION_SUMMARY;
    }

    // Fast path: a fresh shared summary means no network call at all. This is
    // what collapses the Topbar + Dashboard double fetch — the second mounter
    // reuses what the first one just loaded.
    if (!force) {
      const cached = readSharedSummary(scope);
      if (cached) {
        setSummary(cached);
        return cached;
      }
    }

    // Join a request that is already on the wire instead of firing a duplicate.
    if (sharedInflight) {
      if (!silent) setLoading(true);
      try {
        return await sharedInflight;
      } finally {
        if (!silent) setLoading(false);
      }
    }

    if (!silent) setLoading(true);
    setError('');

    // The shared/inflight checks above already decided a network call is
    // warranted, so bypass the API cache here and own the single request.
    const promise = api.getTaskNotificationSummary({ force: true }).then((payload) => {
      const next = payload || EMPTY_TASKS_NOTIFICATION_SUMMARY;
      const { businessId: current } = stateRef.current;
      if (current) {
        sharedBusinessId = current;
        sharedFetchedAt = Date.now();
        broadcastSummary(next);
      }
      return next;
    });
    sharedInflight = promise;
    lastNetworkStartAt = Date.now();

    try {
      return await promise;
    } catch (loadError) {
      if (stateRef.current.isEnabled) {
        setError(loadError?.message || 'Request failed');
      }
      throw loadError;
    } finally {
      if (sharedInflight === promise) sharedInflight = null;
      if (!silent) setLoading(false);
    }
  }, []);

  const markAllRead = useCallback(async () => {
    if (!stateRef.current.isEnabled) return null;

    await api.markTaskNotificationsRead();
    // The forced refresh below makes the tasks-sync echo emitted next
    // redundant — the event handler's cooldown drops it, so opening the panel
    // costs exactly one summary request.
    const payload = await refresh({ silent: true, force: true });
    emitTasksSync({ type: 'notifications-read' });
    return payload;
  }, [refresh]);

  // One debounced quiet fetch per instance for both event sources (SSE +
  // tasks-sync), so a single server change triggers at most one request even
  // when both events fire for it.
  const queueSync = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      if (!stateRef.current.isEnabled) return;
      // Skip events arriving right after a fetch we just performed (mount vs
      // event race, or our own mark-all-read echo).
      if (Date.now() - lastNetworkStartAt < EVENT_COOLDOWN_MS) return;
      refresh({ silent: true, force: true }).catch(() => {});
    }, EVENT_DEBOUNCE_MS);
  }, [refresh]);

  useSSEEvent(SSE_EVENTS.TASKS_CHANGED, queueSync);

  useEffect(() => {
    refresh().catch(() => {});
  }, [refresh, businessId, isEnabled]);

  useEffect(() => subscribeToTasksSync(queueSync), [queueSync]);

  return {
    summary,
    loading,
    error,
    refresh,
    markAllRead,
    canViewTasks: isEnabled,
  };
}
