import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  Landmark,
  Loader2,
  RefreshCw,
  Scale,
  WalletCards,
} from 'lucide-react';
import Notice from '@/components/ui/Notice';
import Pagination from '@/components/ui/Pagination';
import StatsCard, { STATS_GRID_CLASS } from '@/components/ui/StatsCard.jsx';
import FlexibleDateInput from '@/components/form/FlexibleDateInput.jsx';
import DualDate from '@/components/accounts/DualDate.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { useReportFormat } from '@/lib/accounts/format.js';
import { useReportQuery } from '@/lib/accounts/useReportQuery.js';
import { moneyEntryPath as statementEntryPath } from '@/lib/accounts/billPayments.js';
import { shopTodayISO, startOfMonthISO } from '@/lib/dates/shopDay.js';

const PAGE_SIZE = 50;
const RANGES = ['today', 'month', 'all', 'custom'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Fresh every time: a statement is read to check real money.
const fetchStatement = ({ bankId, ...query }) => api.bankStatement(bankId, query, { force: true });

/** from / to for a quick pick. All time sends neither, so it covers the whole history. */
export function resolveStatementRange(range, { from, to } = {}, today = shopTodayISO()) {
  if (range === 'today') return { from: today, to: today };
  if (range === 'all') return {};
  if (range === 'custom') {
    const safeFrom = ISO_DATE.test(from || '') ? from : '';
    const safeTo = ISO_DATE.test(to || '') ? to : '';
    return { ...(safeFrom ? { from: safeFrom } : {}), ...(safeTo ? { to: safeTo } : {}) };
  }
  return { from: startOfMonthISO(today), to: today };
}


function EntryDetails({ entry, t, money }) {
  const parts = [entry.partyName, entry.invoiceNo].filter(Boolean);
  const showBillTotal = entry.source !== 'party'
    && Number(entry.billAmount || 0) > 0
    && Math.abs(Number(entry.billAmount) - Number(entry.amount)) > 0.004;
  return (
    <div className="min-w-0">
      <p className="truncate font-semibold text-ink dark:text-slate-100">
        {entry.category || t(`moneyTrail.sources.${entry.source}`)}
      </p>
      {parts.length ? <p className="truncate text-xs text-secondary-600 dark:text-secondary-300">{parts.join(' · ')}</p> : null}
      {showBillTotal ? (
        <p className="text-[11px] text-secondary-500">{t('moneyTrail.statement.billTotal', { amount: money(entry.billAmount) })}</p>
      ) : null}
      {entry.note ? <p className="truncate text-[11px] italic text-secondary-500">{entry.note}</p> : null}
    </div>
  );
}

/**
 * One bank account's statement: opening, money in, money out and closing for
 * the chosen dates, then every movement newest first with the balance right
 * after it. All figures come from GET /api/banks/:id/statement; the screen
 * only formats them.
 */
export default function BankStatement() {
  const { bankId } = useParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const { money, range: formatRange } = useReportFormat();
  const [searchParams, setSearchParams] = useSearchParams();

  const range = RANGES.includes(searchParams.get('range')) ? searchParams.get('range') : (
    searchParams.get('from') || searchParams.get('to') ? 'custom' : 'month'
  );
  const direction = ['in', 'out'].includes(searchParams.get('direction')) ? searchParams.get('direction') : '';
  const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);
  const dates = useMemo(
    () => resolveStatementRange(range, { from: searchParams.get('from'), to: searchParams.get('to') }),
    [range, searchParams],
  );
  const [draft, setDraft] = useState(() => ({
    from: dates.from || startOfMonthISO(shopTodayISO()),
    to: dates.to || shopTodayISO(),
  }));

  const query = useMemo(() => ({
    bankId,
    ...dates,
    ...(direction ? { direction } : {}),
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  }), [bankId, dates, direction, page]);

  const { data, loading, refreshing, error, refresh } = useReportQuery(fetchStatement, query, { enabled: Boolean(bankId) });

  const update = useCallback((patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') next.delete(key);
      else next.set(key, String(value));
    });
    if (!('page' in patch)) next.delete('page');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const pickRange = (next) => {
    if (next === 'custom') {
      update({ range: 'custom', from: draft.from, to: draft.to });
      return;
    }
    update({ range: next, from: '', to: '' });
  };

  const applyCustom = (event) => {
    event.preventDefault();
    if (draft.from && draft.to && draft.from > draft.to) {
      update({ range: 'custom', from: draft.to, to: draft.from });
      setDraft({ from: draft.to, to: draft.from });
      return;
    }
    update({ range: 'custom', from: draft.from, to: draft.to });
  };

  const bank = data?.bank || null;
  const entries = Array.isArray(data?.entries) ? data.entries : [];
  const reconciliation = data?.reconciliation || null;
  const showMismatch = reconciliation && reconciliation.matches === false;
  const busy = loading && !data;

  const rangeLabel = data
    ? (data.from || data.to ? formatRange(data.from, data.to) : t('moneyTrail.statement.rangeAll'))
    : '';

  const openEntry = (entry) => {
    const path = statementEntryPath(entry);
    if (path) navigate(path);
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/app/banks" className="btn-ghost min-h-[40px] gap-1.5 px-2">
          <ArrowLeft size={16} aria-hidden /> {t('moneyTrail.statement.back')}
        </Link>
        <button type="button" className="btn-secondary min-h-[40px] gap-2 text-sm" onClick={refresh} disabled={loading}>
          {refreshing ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <RefreshCw size={14} aria-hidden />}
          {t('accounts.common.refresh')}
        </button>
      </div>

      {/* Which bank */}
      <section className="card flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Landmark size={22} aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-secondary-500">{t('moneyTrail.statement.title')}</p>
            <h1 className="truncate font-serif text-2xl font-semibold text-ink dark:text-slate-100">{bank?.name || (busy ? '…' : '—')}</h1>
            <p className="truncate text-xs text-secondary-500">
              {[bank?.accountName, bank?.accountNumber ? t('moneyTrail.statement.accountNo', { number: bank.accountNumber }) : '', bank?.branchName]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>
        {bank && bank.isActive === false ? (
          <span className="rounded-full bg-secondary-100 px-2.5 py-1 text-xs font-semibold text-secondary-600 dark:bg-slate-800 dark:text-secondary-300">
            {t('moneyTrail.statement.inactive')}
          </span>
        ) : null}
      </section>

      {/* Dates */}
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('accounts.common.from')}>
          {[
            ['today', t('moneyTrail.statement.today')],
            ['month', t('moneyTrail.statement.thisMonth')],
            ['all', t('moneyTrail.statement.allTime')],
            ['custom', t('moneyTrail.statement.custom')],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={range === key}
              onClick={() => pickRange(key)}
              className={`min-h-[36px] rounded-full px-3.5 text-xs font-semibold transition ${
                range === key
                  ? 'bg-slate-900 text-white shadow-sm dark:bg-white/90 dark:text-ink'
                  : 'bg-white/80 text-secondary-700 ring-1 ring-slate-200/70 hover:bg-mist/60 dark:bg-slate-900/60 dark:text-secondary-300 dark:ring-slate-700/60'
              }`}
            >
              {label}
            </button>
          ))}
          {rangeLabel ? <span className="ml-auto text-xs text-secondary-500">{rangeLabel}</span> : null}
        </div>
        {range === 'custom' ? (
          <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={applyCustom}>
            <div className="min-w-0">
              <label className="label" htmlFor="statement-from">{t('moneyTrail.statement.from')}</label>
              <div className="mt-1">
                <FlexibleDateInput id="statement-from" value={draft.from} onChange={(event) => setDraft((d) => ({ ...d, from: event.target.value }))} />
              </div>
            </div>
            <div className="min-w-0">
              <label className="label" htmlFor="statement-to">{t('moneyTrail.statement.to')}</label>
              <div className="mt-1">
                <FlexibleDateInput id="statement-to" value={draft.to} onChange={(event) => setDraft((d) => ({ ...d, to: event.target.value }))} />
              </div>
            </div>
            <button type="submit" className="btn-primary min-h-[42px] px-5">{t('moneyTrail.statement.apply')}</button>
          </form>
        ) : null}
      </section>

      {error ? (
        <Notice title={error.message || t('moneyTrail.statement.loadFailed')} tone="error" />
      ) : null}

      {/* Never hidden: the saved balance and the transactions disagree. */}
      {showMismatch ? (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100" role="alert" data-testid="statement-mismatch">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
          <p>
            {t('moneyTrail.statement.mismatch', {
              recorded: money(reconciliation.recordedBalance),
              computed: money(reconciliation.computedBalance),
              difference: money(Math.abs(Number(reconciliation.difference || 0))),
            })}
          </p>
        </div>
      ) : null}

      <div className={STATS_GRID_CLASS}>
        <StatsCard title={t('moneyTrail.statement.opening')} value={money(data?.opening)} icon={WalletCards} loading={busy} />
        <StatsCard title={t('moneyTrail.statement.moneyIn')} value={money(data?.in)} icon={ArrowDownLeft} tone="success" loading={busy} />
        <StatsCard title={t('moneyTrail.statement.moneyOut')} value={money(data?.out)} icon={ArrowUpRight} tone="danger" loading={busy} />
        <StatsCard title={t('moneyTrail.statement.closing')} value={money(data?.closing)} icon={Scale} tone="info" loading={busy} />
      </div>

      {/* Movements */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-secondary-200/70 bg-white/80 p-1 dark:border-slate-800/60 dark:bg-slate-900/60" role="group">
            {[
              ['', t('moneyTrail.statement.all')],
              ['in', t('moneyTrail.statement.inOnly')],
              ['out', t('moneyTrail.statement.outOnly')],
            ].map(([key, label]) => (
              <button
                key={key || 'all'}
                type="button"
                aria-pressed={direction === key}
                onClick={() => update({ direction: key })}
                className={`min-h-[34px] rounded-lg px-3.5 text-xs font-semibold transition ${
                  direction === key
                    ? key === 'in' ? 'bg-emerald-600 text-white' : key === 'out' ? 'bg-rose-600 text-white' : 'bg-primary text-white'
                    : 'text-secondary-600 hover:bg-secondary-100 dark:text-secondary-300 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {data ? (
            <p className="text-xs text-secondary-500">
              {Number(data.count) === 1 ? t('moneyTrail.statement.oneCount') : t('moneyTrail.statement.count', { count: data.count || 0 })}
            </p>
          ) : null}
        </div>

        {direction ? (
          <p className="rounded-xl bg-primary/5 px-3 py-2 text-xs font-medium text-primary-800 dark:bg-primary/10 dark:text-primary-200" data-testid="statement-direction-note">
            {direction === 'in' ? t('moneyTrail.statement.showingInOnly') : t('moneyTrail.statement.showingOutOnly')}
          </p>
        ) : null}

        {busy ? (
          <div className="card flex items-center gap-2 text-sm text-secondary-500">
            <Loader2 size={16} className="animate-spin" aria-hidden /> {t('accounts.common.loading')}
          </div>
        ) : !entries.length ? (
          <Notice
            title={direction ? t('moneyTrail.statement.emptyFiltered') : t('moneyTrail.statement.empty')}
            tone="info"
          />
        ) : (
          <>
            {/* Phone: one card per movement */}
            <ul className="space-y-2 md:hidden">
              {entries.map((entry) => {
                const path = statementEntryPath(entry);
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      disabled={!path}
                      onClick={() => openEntry(entry)}
                      className="flex w-full items-start justify-between gap-3 rounded-2xl border border-secondary-200/70 bg-white/90 p-3 text-left shadow-sm transition enabled:hover:border-primary/40 dark:border-slate-800/60 dark:bg-slate-900/70"
                    >
                      <div className="min-w-0 space-y-1">
                        <DualDate date={entry.date} className="text-xs" />
                        <EntryDetails entry={entry} t={t} money={money} />
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={`font-semibold tabular-nums ${entry.kind === 'in' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {entry.kind === 'in' ? '+' : '−'}{money(entry.amount)}
                        </p>
                        <p className="mt-1 text-[11px] text-secondary-500">{t('moneyTrail.statement.balance')}</p>
                        <p className="text-xs font-semibold tabular-nums text-ink dark:text-slate-200">{money(entry.balance)}</p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>

            {/* Wider screens: the statement as a bank prints it */}
            <div className="card hidden overflow-x-auto p-0 md:block">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-secondary-50/80 text-left text-xs uppercase tracking-wide text-secondary-500 dark:bg-slate-900/60 dark:text-secondary-400">
                  <tr>
                    <th className="px-4 py-2.5">{t('moneyTrail.statement.date')}</th>
                    <th className="px-4 py-2.5">{t('moneyTrail.statement.details')}</th>
                    <th className="px-4 py-2.5 text-right">{t('moneyTrail.statement.moneyIn')}</th>
                    <th className="px-4 py-2.5 text-right">{t('moneyTrail.statement.moneyOut')}</th>
                    <th className="px-4 py-2.5 text-right">{t('moneyTrail.statement.balance')}</th>
                    <th className="w-8 px-2 py-2.5" aria-hidden />
                  </tr>
                </thead>
                <tbody className="divide-y divide-secondary-200/70 dark:divide-slate-800/70">
                  {entries.map((entry) => {
                    const path = statementEntryPath(entry);
                    return (
                      <tr
                        key={entry.id}
                        data-testid="statement-row"
                        className={`align-top ${path ? 'cursor-pointer transition hover:bg-primary/5' : ''}`}
                        onClick={path ? () => openEntry(entry) : undefined}
                      >
                        <td className="whitespace-nowrap px-4 py-3"><DualDate date={entry.date} className="text-xs" /></td>
                        <td className="max-w-[320px] px-4 py-3">
                          {path ? (
                            <Link to={path} onClick={(event) => event.stopPropagation()} className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
                              <EntryDetails entry={entry} t={t} money={money} />
                            </Link>
                          ) : (
                            <EntryDetails entry={entry} t={t} money={money} />
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {entry.kind === 'in' ? money(entry.amount) : ''}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                          {entry.kind === 'out' ? money(entry.amount) : ''}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-ink dark:text-slate-100">
                          {money(entry.balance)}
                        </td>
                        <td className="px-2 py-3 text-secondary-400">{path ? <ChevronRight size={16} aria-hidden /> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {Number(data?.total || 0) > PAGE_SIZE ? (
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={data.total}
            onPageChange={(next) => update({ page: next })}
            showPageSize={false}
          />
        ) : null}
      </section>
    </div>
  );
}
