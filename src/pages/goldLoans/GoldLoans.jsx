import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Coins, Gem, HandCoins, Plus, ScanLine, Search, TriangleAlert } from 'lucide-react';
import PageHeader from '@/components/layout/PageHeader';
import Notice from '@/components/ui/Notice';
import Pagination from '@/components/ui/Pagination';
import RefreshButton from '@/components/ui/RefreshButton.jsx';
import StatsCard, { STATS_GRID_CLASS } from '@/components/ui/StatsCard.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { LIST_TABS, principalLeft, toNumber } from '@/lib/goldLoans/format';
import NewLoanDialog from '@/components/goldLoans/NewLoanDialog.jsx';
import { useGoldLoansModule } from '@/components/goldLoans/useGoldLoansModule';
import { LoanDate, LoanStatusBadge, MoneyHelp, OverdueBadge, useMoney } from '@/components/goldLoans/LoanBits.jsx';

const PAGE_SIZE = 50;

function tabQuery(tab) {
  if (tab === 'overdue') return { overdue: true };
  if (tab === 'closed') return { status: 'closed' };
  if (tab === 'all') return { status: 'all' };
  return { status: 'active' };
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
  const searchRef = useRef(null);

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

  const setTab = (next) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'active') params.delete('tab');
    else params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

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

  const cards = useMemo(() => {
    if (!summary) return null;
    return [
      {
        key: 'active',
        title: t('goldLoans.summary.active'),
        value: String(toNumber(summary.activeCount)),
        hint: toNumber(summary.overdueCount) > 0 ? t('goldLoans.summary.overdueCount', { count: summary.overdueCount }) : null,
        tone: toNumber(summary.overdueCount) > 0 ? 'warning' : 'default',
        icon: Gem,
        onClick: toNumber(summary.overdueCount) > 0 ? () => setTab('overdue') : undefined,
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
        icon: TriangleAlert,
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
    // setTab only changes the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [money, summary, t]);

  const handleCreatedClose = (loan) => {
    setNewOpen(false);
    if (loan?.id) navigate(`/app/gold-loans/${loan.id}`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('goldLoans.title')}
        subtitle={t('goldLoans.subtitle')}
        action={(
          <div className="flex items-center gap-2">
            <RefreshButton onClick={() => setReloadKey((value) => value + 1)} />
            {canManage ? (
              <button type="button" className="btn-primary" onClick={() => setNewOpen(true)}>
                <Plus size={16} />
                {t('goldLoans.newLoan')}
              </button>
            ) : null}
          </div>
        )}
      />

      {notice ? <Notice tone="warn" title={notice} /> : null}

      {cards ? (
        <div className={STATS_GRID_CLASS}>
          {cards.map(({ key, ...card }) => <StatsCard key={key} {...card} />)}
        </div>
      ) : null}

      <MoneyHelp />

      <div className="card space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex w-fit gap-1 rounded-xl bg-secondary-100/80 p-1 dark:bg-slate-900/80" role="tablist">
            {LIST_TABS.map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => setTab(value)}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === value ? 'bg-white text-ink shadow-sm dark:bg-slate-800 dark:text-white' : 'text-secondary-500'}`}
              >
                {t(`goldLoans.tabs.${value}`)}
              </button>
            ))}
          </div>
          <div className="relative w-full lg:max-w-md">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-secondary-400" aria-hidden />
            <input
              ref={searchRef}
              type="search"
              className="input pl-9 pr-9"
              placeholder={t('goldLoans.list.search')}
              aria-label={t('goldLoans.list.search')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={handleSearchKey}
            />
            <ScanLine size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-secondary-400" aria-hidden />
          </div>
        </div>

        {error ? <Notice tone="error" title={error} /> : null}

        {loading ? (
          <p className="py-6 text-sm text-secondary-500">{t('goldLoans.list.loading')}</p>
        ) : !list.items.length ? (
          <p className="py-6 text-sm text-secondary-500">
            {debouncedSearch ? t('goldLoans.list.emptySearch', { search: debouncedSearch }) : t('goldLoans.list.empty')}
          </p>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-secondary-200 text-left text-[11px] uppercase tracking-wide text-secondary-500 dark:border-slate-800">
                    <th className="px-3 py-2">{t('goldLoans.list.loanNo')}</th>
                    <th className="px-3 py-2">{t('goldLoans.list.client')}</th>
                    <th className="px-3 py-2">{t('goldLoans.list.startDate')}</th>
                    <th className="px-3 py-2">{t('goldLoans.list.dueDate')}</th>
                    <th className="px-3 py-2 text-right">{t('goldLoans.list.principalLeft')}</th>
                    <th className="px-3 py-2 text-right">{t('goldLoans.list.interestDue')}</th>
                    <th className="px-3 py-2 text-right">{t('goldLoans.list.toClose')}</th>
                    <th className="px-3 py-2">{t('goldLoans.list.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.items.map((loan) => (
                    <tr
                      key={loan.id}
                      className="cursor-pointer border-b border-secondary-100 hover:bg-mist/60 dark:border-slate-800/60"
                      onClick={() => navigate(`/app/gold-loans/${loan.id}`)}
                    >
                      <td className="px-3 py-2.5 font-mono font-semibold">
                        <Link to={`/app/gold-loans/${loan.id}`} className="text-primary hover:underline" onClick={(event) => event.stopPropagation()}>
                          {loan.loanNo}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-ink">{loan.party?.name || '—'}</p>
                        {loan.party?.phone ? <p className="text-xs text-secondary-500">{loan.party.phone}</p> : null}
                      </td>
                      <td className="px-3 py-2.5 text-xs"><LoanDate date={loan.startDate} mode="stacked" /></td>
                      <td className="px-3 py-2.5 text-xs">
                        <LoanDate date={loan.dueDate} mode="stacked" />
                        {loan.isOverdue ? <div className="mt-1"><OverdueBadge /></div> : null}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{loan.figures ? money(principalLeft(loan.figures)) : '—'}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{loan.figures ? money(loan.figures.interestDue) : '—'}</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{loan.figures ? money(loan.figures.totalDue) : '—'}</td>
                      <td className="px-3 py-2.5"><LoanStatusBadge status={loan.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-2 md:hidden">
              {list.items.map((loan) => (
                <li key={loan.id}>
                  <Link to={`/app/gold-loans/${loan.id}`} className="block rounded-2xl border border-secondary-200/70 p-3 dark:border-slate-800/60">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-sm font-semibold text-primary">{loan.loanNo}</p>
                        <p className="truncate font-medium text-ink">{loan.party?.name || '—'}</p>
                        {loan.party?.phone ? <p className="text-xs text-secondary-500">{loan.party.phone}</p> : null}
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <LoanStatusBadge status={loan.status} />
                        {loan.isOverdue ? <OverdueBadge /> : null}
                      </div>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <p className="text-secondary-500">{t('goldLoans.list.principalLeft')}</p>
                        <p className="font-semibold tabular-nums">{loan.figures ? money(principalLeft(loan.figures)) : '—'}</p>
                      </div>
                      <div>
                        <p className="text-secondary-500">{t('goldLoans.list.interestDue')}</p>
                        <p className="font-semibold tabular-nums">{loan.figures ? money(loan.figures.interestDue) : '—'}</p>
                      </div>
                      <div>
                        <p className="text-secondary-500">{t('goldLoans.list.toClose')}</p>
                        <p className="font-bold tabular-nums">{loan.figures ? money(loan.figures.totalDue) : '—'}</p>
                      </div>
                    </div>
                    <p className="mt-2 text-[11px] text-secondary-500">
                      <LoanDate date={loan.startDate} /> → <LoanDate date={loan.dueDate} />
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
            {list.total > PAGE_SIZE ? (
              <Pagination page={page} pageSize={PAGE_SIZE} total={list.total} onPageChange={setPage} showPageSize={false} />
            ) : null}
          </>
        )}
      </div>

      {canManage ? <NewLoanDialog isOpen={newOpen} onClose={handleCreatedClose} /> : null}
    </div>
  );
}
