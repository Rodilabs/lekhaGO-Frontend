import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';

/**
 * What a loan stands at on a date, from GET /api/gold-loans/:id/quote.
 * Asked again whenever the date changes (and on refresh()).
 */
export default function useLoanQuote({ loanId, date, enabled = true, onError }) {
  const debouncedDate = useDebouncedValue(date, 250);
  const [quote, setQuote] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!enabled || !loanId || !debouncedDate) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    api.getGoldLoanQuote(loanId, { date: debouncedDate })
      .then((data) => {
        if (active) setQuote(data);
      })
      .catch((err) => {
        if (!active) return;
        setQuote(null);
        setError(onErrorRef.current ? onErrorRef.current(err) : (err?.payload?.message || err?.message || ''));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debouncedDate, enabled, loanId, nonce]);

  const refresh = useCallback(() => setNonce((value) => value + 1), []);
  const stale = date !== debouncedDate || (quote && quote.asOf && quote.asOf !== debouncedDate);

  return { quote, loading: loading || date !== debouncedDate, error, refresh, stale: Boolean(stale) };
}

/**
 * How a payment of `amount` would be split on the quoted day: the interest
 * due first, then renewed interest, then principal. Only a preview; the
 * server's split in its answer is what was saved.
 */
export function previewSplit(quote, amount, interestOnly = false) {
  const toPaisa = (value) => Math.round((Number(value) || 0) * 100);
  let left = toPaisa(amount);
  if (!quote || left <= 0) return null;
  const interestDue = toPaisa(quote.interestDue);
  const capitalised = toPaisa(quote.capitalised);
  const principal = toPaisa(quote.principal);
  const interestPart = Math.min(left, interestDue);
  left -= interestPart;
  const capitalisedPart = interestOnly ? 0 : Math.min(left, capitalised);
  left -= capitalisedPart;
  const principalPart = interestOnly ? 0 : Math.min(left, principal);
  left -= principalPart;
  return {
    interestPart: interestPart / 100,
    capitalisedPart: capitalisedPart / 100,
    principalPart: principalPart / 100,
    over: left / 100,
  };
}
