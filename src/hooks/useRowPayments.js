import { useCallback, useState } from 'react';
import { useAccountsReportAccess } from '@/lib/accounts/access.js';

/**
 * Which rows of a bill list have their payments open, and the payments each
 * open row has loaded (so its Payment cell can say "Several methods").
 * `enabled` is false for people who may not see payment history.
 */
export function useRowPayments() {
  const access = useAccountsReportAccess();
  const [openIds, setOpenIds] = useState(() => new Set());
  const [known, setKnown] = useState({});

  const toggle = useCallback((id) => {
    setOpenIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const remember = useCallback((id, payments) => {
    setKnown((previous) => ({ ...previous, [id]: payments }));
  }, []);

  const isOpen = useCallback((id) => openIds.has(id), [openIds]);
  const paymentsFor = useCallback((id) => known[id], [known]);

  return { enabled: access.payments, isOpen, toggle, remember, paymentsFor };
}
