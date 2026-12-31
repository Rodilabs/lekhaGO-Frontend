import { useEffect, useState } from 'react';
import { Search, UserPlus, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { normalizeLookupParty } from '@/lib/lookups.js';

/**
 * Pick the client for a loan: search the shop's parties, or type a new
 * client (name, phone, address). A new client is created by the loan save
 * itself, so nothing is saved until the loan is.
 *
 * value: { mode: 'existing', party } | { mode: 'new', name, phone, address }
 */
export default function ClientPicker({ value, onChange, disabled = false }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const debounced = useDebouncedValue(query, 250);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const mode = value?.mode || 'existing';
  const picked = mode === 'existing' ? value?.party : null;

  useEffect(() => {
    if (mode !== 'existing' || picked) return undefined;
    const search = debounced.trim();
    if (!search) {
      setResults([]);
      return undefined;
    }
    let active = true;
    setLoading(true);
    api.lookupParties({ search, limit: 10 })
      .then((response) => {
        if (active) setResults((response?.items || []).map(normalizeLookupParty).filter((party) => party.id));
      })
      .catch(() => {
        if (active) setResults([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debounced, mode, picked]);

  if (mode === 'new') {
    return (
      <div className="space-y-3 rounded-2xl border border-secondary-200/70 p-3 dark:border-slate-800/60">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-ink">{t('goldLoans.newLoan.newClient')}</p>
          <button type="button" className="text-xs font-semibold text-primary" onClick={() => onChange({ mode: 'existing', party: null })} disabled={disabled}>
            {t('goldLoans.newLoan.pickExisting')}
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="gl-client-name">{t('goldLoans.newLoan.clientName')}</label>
            <input id="gl-client-name" className="input" value={value.name || ''} onChange={(event) => onChange({ ...value, name: event.target.value })} disabled={disabled} autoFocus />
          </div>
          <div>
            <label className="label" htmlFor="gl-client-phone">{t('goldLoans.newLoan.clientPhone')}</label>
            <input id="gl-client-phone" className="input" inputMode="tel" maxLength={30} value={value.phone || ''} onChange={(event) => onChange({ ...value, phone: event.target.value })} disabled={disabled} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="gl-client-address">{t('goldLoans.newLoan.clientAddress')}</label>
          <input id="gl-client-address" className="input" value={value.address || ''} onChange={(event) => onChange({ ...value, address: event.target.value })} disabled={disabled} />
        </div>
      </div>
    );
  }

  if (picked) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-secondary-200/70 px-3 py-2.5 dark:border-slate-800/60">
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{picked.name}</p>
          {picked.phone ? <p className="text-xs text-secondary-500">{picked.phone}</p> : null}
        </div>
        {!disabled ? (
          <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => onChange({ mode: 'existing', party: null })}>
            <X size={13} />
            {t('goldLoans.newLoan.change')}
          </button>
        ) : null}
      </div>
    );
  }

  const newFromQuery = () => {
    const text = query.trim();
    const looksLikePhone = /^[+\d][\d\s-]{5,}$/.test(text);
    onChange({ mode: 'new', name: looksLikePhone ? '' : text, phone: looksLikePhone ? text : '', address: '' });
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-secondary-400" aria-hidden />
        <input
          id="gl-client-search"
          className="input pl-9"
          placeholder={t('goldLoans.newLoan.searchClient')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          disabled={disabled}
          autoComplete="off"
        />
      </div>
      {results.length ? (
        <ul className="max-h-56 divide-y divide-secondary-100 overflow-y-auto rounded-2xl border border-secondary-200/70 dark:divide-slate-800 dark:border-slate-800/60" role="listbox">
          {results.map((party) => (
            <li key={party.id}>
              <button
                type="button"
                role="option"
                aria-selected="false"
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-mist"
                onClick={() => {
                  onChange({ mode: 'existing', party });
                  setQuery('');
                }}
              >
                <span className="truncate font-medium text-ink">{party.name}</span>
                <span className="shrink-0 text-xs text-secondary-500">{party.phone}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : debounced.trim() && !loading ? (
        <p className="text-xs text-secondary-500">{t('goldLoans.newLoan.noMatches')}</p>
      ) : null}
      <button type="button" className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary" onClick={newFromQuery} disabled={disabled}>
        <UserPlus size={15} />
        {t('goldLoans.newLoan.newClient')}
      </button>
    </div>
  );
}
