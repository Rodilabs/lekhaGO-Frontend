import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronRight, Coins, Gem, HandCoins, Percent, Plus, ScanLine, Search, X } from 'lucide-react';
import PageHeader from '@/components/layout/PageHeader';
import Notice from '@/components/ui/Notice';
import Pagination from '@/components/ui/Pagination';
import StatsCard from '@/components/ui/StatsCard.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { LIST_TABS, formatTolaLal, principalLeft, toNumber, totalNetWeight } from '@/lib/goldLoans/format';
import NewLoanDialog from '@/components/goldLoans/NewLoanDialog.jsx';
import { useGoldLoansModule } from '@/components/goldLoans/useGoldLoansModule';
import {
  EmptyState,
  LoadingRows,
  LoanDate,
  LoanStatusBadge,
  MoneyHelp,
  OverdueBadge,
  RefreshLoans,
  useMoney,
} from '@/components/goldLoans/LoanBits.jsx';

/** One summary card per row on phones so labels and amounts are never cut off. */
const GOLD_STATS_GRID = 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4';

const PAGE_SIZE = 50;

function tabQuery(tab) {
  if (tab === 'overdue') return { overdue: true };
  if (tab === 'closed') return { status: 'closed' };
  if (tab === 'all') return { status: 'all' };
  return { status: 'active' };
}

/** "2 pieces · 2 tola 50 lal" */
function GoldText({ items, t }) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return <span className="text-secondary-400">—</span>;
  const grams = totalNetWeight(list);
  const pieces = list.length === 1 ? t('goldLoans.list.onePiece') : t('goldLoans.list.pieces', { count: list.length });
  return (
    <span>
      <span className="block text-ink">{grams > 0 ? formatTolaLal(grams, t) : '—'}</span>
      <span className="block text-xs text-secondary-500">{pieces}</span>
    </span>
  );
}

/** Status shown only when it says something: overdue, closed, forfeited or void. */
function LoanBadges({ loan, showActive = false }) {
  if (loan.isOverdue) return <OverdueBadge />;
  if (loan.status && (loan.status !== 'active' || showActive)) return <LoanStatusBadge status={loan.status} />;
  return null;
}

/**
 * Gold loans: totals at the top, then every loan with what it takes to
 * close it today. Every figure comes from the server.
 */
export default function GoldLoans() {
  const { t } = useI18n();
  const money = useMoney();
  const navigate = useNavigate();
  const { canManage, handleError } = useGoldLoansModule();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = LIST_TABS.includes(searchParams.get('tab')) ? searchParams.get('tab') : 'active';
  const loanNoLink = searchParams.get('loanNo') || '';
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const [page, setPage] = useState(1);
  const [summary, setSummary] = useState(null);
  const [list, setList] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // A Day Book or bank row links here by loan number: open that loan.
  useEffect(() => {
    if (!loanNoLink) return undefined;
    let active = true;
    api.listGoldLoans({ status: 'all', search: loanNoLink, limit: 20 }, { force: true })
      .then((response) => {
        if (!active) return;
        const match = (response?.items || []).find((loan) => String(loan.loanNo).toLowerCase() === loanNoLink.toLowerCase());
        if (match) {
          navigate(`/app/gold-loans/${match.id}`, { replace: true });
          return;
        }
        setNotice(t('goldLoans.list.notFound', { loanNo: loanNoLink }));
        setSearch(loanNoLink);
        const next = new URLSearchParams(searchParams);
        next.delete('loanNo');
        next.set('tab', 'all');
        setSearchParams(next, { replace: true });
      })
      .catch((err) => {
        if (active) setError(handleError(err));
      });
    return () => {
      active = false;
    };
  }, [handleError, loanNoLink, navigate, searchParams, setSearchParams, t]);

  useEffect(() => {
    let active = true;
    api.getGoldLoanSummary({ force: reloadKey > 0 })
      .then((data) => {
        if (active) setSummary(data);
      })
      .catch((err) => {
        if (active) handleError(err);
      });
    return () => {
      active = false;
    };
  }, [handleError, reloadKey]);

  useEffect(() => {
    setPage(1);
  }, [tab, debouncedSearch]);

  useEffect(() => {
    if (loanNoLink) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    api.listGoldLoans(
      { ...tabQuery(tab), search: debouncedSearch || undefined, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE },
      { force: reloadKey > 0 },
    )
      .then((response) => {
        if (active) setList({ items: response?.items || [], total: toNumber(response?.total, 0) });
      })
      .catch((err) => {
        if (!active) return;
        setList({ items: [], total: 0 });
        setError(handleError(err, t('goldLoans.list.loadFailed')));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debouncedSearch, handleError, loanNoLink, page, reloadKey, t, tab]);

  const setTab = useCallback((next) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'active') params.delete('tab');
    else params.set('tab', next);
    setSearchParams(params, { replace: true });
  }, [searchParams, setSearchParams]);

  // A scanned packet tag ends with Enter: open its loan when only one matches.
  const handleSearchKey = useCallback(async (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const code = search.trim();
    if (!code) return;
    try {
      const response = await api.listGoldLoans({ status: 'all', search: code, limit: 2 }, { force: true });
      const items = response?.items || [];
      if (items.length === 1) navigate(`/app/gold-loans/${items[0].id}`);
    } catch (err) {
      setError(handleError(err));
    }
  }, [handleError, navigate, search]);

  const overdueCount = toNumber(summary?.overdueCount);
  const tabCounts = summary ? { active: toNumber(summary.activeCount), overdue: overdueCount } : {};

  const cards = useMemo(() => {
    if (!summary) return null;
    return [
      {
        key: 'active',
        title: t('goldLoans.summary.active'),
        value: String(toNumber(summary.activeCount)),
        hint: overdueCount > 0 ? t('goldLoans.summary.overdueCount', { count: overdueCount }) : null,
        icon: Gem,
        onClick: overdueCount > 0 ? () => setTab('overdue') : undefined,
      },
      {
        key: 'principal',
        title: t('goldLoans.summary.principal'),
        value: money(toNumber(summary.principalOutstanding) + toNumber(summary.capitalisedOutstanding)),
        hint: toNumber(summary.capitalisedOutstanding) > 0 ? t('goldLoans.summary.capitalised', { amount: money(summary.capitalisedOutstanding) }) : null,
        icon: Coins,
      },
      {
        key: 'interest',
        title: t('goldLoans.summary.interestDue'),
        value: money(summary.interestDue),
        hint: `${t('goldLoans.summary.totalDue')}: ${money(summary.totalDue)}`,
        icon: Percent,
        tone: 'info',
      },
      {
        key: 'received',
        title: t('goldLoans.summary.interestMonth'),
        value: money(summary.interestReceivedThisMonth),
        hint: t('goldLoans.summary.interestAllTime', { amount: money(summary.interestReceivedAllTime) }),
        icon: HandCoins,
        tone: 'success',
      },
    ];
  }, [money, overdueCount, setTab, summary, t]);

  const handleCreatedClose = (loan) => {
    setNewOpen(false);
    if (loan?.id) navigate(`/app/gold-loans/${loan.id}`);
  };

  const newLoanButton = canManage ? (
    <button type="button" className="btn-primary min-h-[44px] gap-2" onClick={() => setNewOpen(true)}>
      <Plus size={18} aria-hidden />
      {t('goldLoans.addLoan')}
    </button>
  ) : null;

  let emptyText = { title: t('goldLoans.list.emptyTitle'), body: t('goldLoans.list.emptyBody'), action: newLoanButton };
  if (debouncedSearch) emptyText = { title: t('goldLoans.list.emptySearch', { search: debouncedSearch }), body: null, action: null };
  else if (tab === 'overdue') emptyText = { title: t('goldLoans.list.emptyOverdue'), body: null, action: null };
  else if (tab === 'closed') emptyText = { title: t('goldLoans.list.emptyClosed'), body: null, action: null };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('goldLoans.title')}
        subtitle={t('goldLoans.subtitle')}
        action={(
          <div className="flex flex-wrap items-center gap-2">
            <RefreshLoans onClick={() => setReloadKey((value) => value + 1)} refreshing={loading && reloadKey > 0} />
            {newLoanButton}
          </div>
        )}
      />

      {notice ? <Notice tone="warn" title={notice} /> : null}

      <div className={GOLD_STATS_GRID}>
        {cards
          ? cards.map(({ key, ...card }) => <StatsCard key={key} {...card} />)
          : ['active', 'principal', 'interest', 'received'].map((key) => <StatsCard key={key} title="" value="" loading />)}
      </div>

      <section className="card space-y-4 !p-4 md:!p-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="-mx-1 overflow-x-auto px-1 no-scrollbar">
            <div className="flex w-max gap-1 rounded-2xl bg-secondary-100/80 p-1 dark:bg-slate-900/80" role="tablist" aria-label={t('goldLoans.title')}>
              {LIST_TABS.map((value) => {
                const selected = tab === value;
                const count = tabCounts[value];
                return (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setTab(value)}
                    className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 text-sm font-semibold transition ${selected ? 'bg-white text-ink shadow-sm dark:bg-slate-800 dark:text-white' : 'text-secondary-600 hover:text-ink'}`}
                  >
                    {t(`goldLoans.tabs.${value}`)}
                    {count > 0 ? (
                      <span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${value === 'overdue' ? 'bg-rose-100 text-rose-700' : 'bg-secondary-200/80 text-secondary-700'}`}>
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="w-full lg:max-w-md">
            <div className="relative">
              <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary-400" aria-hidden />
              <input
                type="search"
                className="input !py-3 !pl-11 !pr-11 [&::-webkit-search-cancel-button]:hidden"
                placeholder={t('goldLoans.list.search')}
                aria-label={t('goldLoans.list.search')}
                aria-describedby="gl-search-hint"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={handleSearchKey}
              />
              {search ? (
                <button
                  type="button"
                  className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-secondary-500 hover:bg-secondary-100"
                  onClick={() => setSearch('')}
                  aria-label={t('goldLoans.list.clearSearch')}
                >
                  <X size={16} aria-hidden />
                </button>
              ) : (
                <ScanLine size={18} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-secondary-400" aria-hidden />
              )}
            </div>
            <p id="gl-search-hint" className="mt-1.5 text-xs text-secondary-500">{t('goldLoans.list.searchHint')}</p>
          </div>
        </div>

        {error ? <Notice tone="error" title={error} /> : null}

        {loading ? (
          <LoadingRows label={t('goldLoans.list.loading')} />
        ) : !list.items.length ? (
          <EmptyState icon={debouncedSearch ? Search : Gem} title={emptyText.title} body={emptyText.body} action={emptyText.action} />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-secondary-200 text-left text-xs font-semibold text-secondary-500 dark:border-slate-800">
                    <th className="px-3 py-3 font-semibold">{t('goldLoans.list.client')}</th>
                    <th className="px-3 py-3 font-semibold">{t('goldLoans.items.title')}</th>
                    <th className="px-3 py-3 font-semibold">{t('goldLoans.list.dueDate')}</th>
                    <th className="px-3 py-3 text-right font-semibold">{t('goldLoans.list.principalLeft')}</th>
                    <th className="px-3 py-3 text-right font-semibold">{t('goldLoans.list.interestDue')}</th>
                    <th className="px-3 py-3 text-right font-semibold">{t('goldLoans.list.toClose')}</th>
                    <th className="w-8 px-2 py-3"><span className="sr-only">{t('goldLoans.list.open')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {list.items.map((loan) => (
                    <tr
                      key={loan.id}
                      className="group cursor-pointer border-b border-secondary-100 transition-colors hover:bg-primary/5 dark:border-slate-800/60"
                      onClick={() => navigate(`/app/gold-loans/${loan.id}`)}
                    >
                      <td className="px-3 py-3.5">
                        <Link
                          to={`/app/gold-loans/${loan.id}`}
                          className="block font-semibold text-ink hover:text-primary"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {loan.party?.name || '—'}
                        </Link>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-secondary-500">
                          <span className="font-mono font-semibold text-primary">{loan.loanNo}</span>
                          {loan.party?.phone ? <span>{loan.party.phone}</span> : null}
                        </p>
                      </td>
                      <td className="px-3 py-3.5"><GoldText items={loan.items} t={t} /></td>
                      <td className="px-3 py-3.5">
                        <div className={`text-sm ${loan.isOverdue ? 'font-semibold text-rose-600' : 'text-ink'}`}>
                          <LoanDate date={loan.dueDate} />
                        </div>
                        <p className="mt-0.5 text-xs text-secondary-500">
                          {t('goldLoans.list.started')} <LoanDate date={loan.startDate} />
                        </p>
                        <div className="mt-1.5"><LoanBadges loan={loan} showActive={tab === 'all'} /></div>
                      </td>
                      <td className="px-3 py-3.5 text-right tabular-nums text-ink">{loan.figures ? money(principalLeft(loan.figures)) : '—'}</td>
                      <td className="px-3 py-3.5 text-right tabular-nums text-ink">{loan.figures ? money(loan.figures.interestDue) : '—'}</td>
                      <td className="px-3 py-3.5 text-right text-base font-semibold tabular-nums text-ink">{loan.figures ? money(loan.figures.totalDue) : '—'}</td>
                      <td className="px-2 py-3.5 text-secondary-300 group-hover:text-primary"><ChevronRight size={18} aria-hidden /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-3 md:hidden">
              {list.items.map((loan) => (
                <li key={loan.id}>
                  <Link
                    to={`/app/gold-loans/${loan.id}`}
                    className="block rounded-2xl border border-secondary-200/80 bg-white p-4 shadow-sm transition active:scale-[0.99] dark:border-slate-800/60 dark:bg-slate-900/60"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-base font-semibold text-ink">{loan.party?.name || '—'}</p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-secondary-500">
                          <span className="font-mono font-semibold text-primary">{loan.loanNo}</span>
                          {loan.party?.phone ? <span>{loan.party.phone}</span> : null}
                        </p>
                      </div>
                      <LoanBadges loan={loan} showActive={tab === 'all'} />
                    </div>
                    <div className="mt-3 flex items-end justify-between gap-3 border-t border-secondary-100 pt-3 dark:border-slate-800">
                      <div className="min-w-0 text-xs text-secondary-500">
                        <GoldText items={loan.items} t={t} />
                        <p className="mt-2 text-[0.7rem] font-semibold uppercase tracking-wide text-secondary-400">{t('goldLoans.list.dueDate')}</p>
                        <LoanDate date={loan.dueDate} mode="stacked" className={loan.isOverdue ? 'font-semibold text-rose-600' : 'text-ink'} />
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-xs text-secondary-500">{t('goldLoans.list.toClose')}</p>
                        <p className="text-lg font-semibold tabular-nums text-ink">{loan.figures ? money(loan.figures.totalDue) : '—'}</p>
                        {loan.figures && toNumber(loan.figures.interestDue) > 0 ? (
                          <p className="text-xs tabular-nums text-secondary-500">{t('goldLoans.list.interestDue')}: {money(loan.figures.interestDue)}</p>
                        ) : null}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            {list.total > PAGE_SIZE ? (
              <Pagination page={page} pageSize={PAGE_SIZE} total={list.total} onPageChange={setPage} showPageSize={false} />
            ) : null}
          </>
        )}
      </section>

      <MoneyHelp />

      {canManage ? <NewLoanDialog isOpen={newOpen} onClose={handleCreatedClose} /> : null}
    </div>
  );
}
