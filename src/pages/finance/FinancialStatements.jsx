import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Boxes,
  Download,
  Landmark,
  Printer,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import Notice from '../../components/ui/Notice';
import RefreshButton from '../../components/ui/RefreshButton.jsx';
import StatsCard, { STATS_GRID_CLASS } from '../../components/ui/StatsCard.jsx';
import AccountsReportLinks from '../../components/accounts/AccountsReportLinks.jsx';
import AccountsAccessNote from '../../components/accounts/AccountsAccessNote.jsx';
import StatementRangePicker from '../../components/accounts/StatementRangePicker.jsx';
import StatementTable from '../../components/accounts/StatementTable.jsx';
import DirectExpensesDialog from '../../components/accounts/DirectExpensesDialog.jsx';
import StockValuationPanel from '../../components/accounts/StockValuationPanel.jsx';
import ExpenseBreakdownChart from '../../components/accounts/ExpenseBreakdownChart.jsx';
import ReportPrintHeader from '../../components/accounts/ReportPrintHeader.jsx';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n.jsx';
import { printElement } from '../../lib/print/print';
import { COST_HIDDEN, FEATURE_DISABLED, useAccountsReportAccess } from '../../lib/accounts/access.js';
import { loadDirectExpenses, saveDirectExpenses, toDirectExpensesParam } from '../../lib/accounts/directExpenses.js';
import { getFiscalYearForDate } from '../../lib/accounts/fiscalYear.js';
import { useReportFormat } from '../../lib/accounts/format.js';
import { useReportQuery } from '../../lib/accounts/useReportQuery.js';
import { STATEMENTS, buildStatementSheet, buildStatementSides, downloadCsv } from '../../lib/accounts/statements.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function readDate(searchParams, key) {
  const value = searchParams.get(key) || '';
  return ISO_DATE.test(value) ? value : '';
}

function isLoss(status, value) {
  if (status === 'loss') return true;
  if (status === 'profit') return false;
  return Number(value) < 0;
}

function percent(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '0';
}

/**
 * Trading Account, Profit & Loss Account and Balance Sheet. One page behind
 * three addresses: all three come from /api/reports/financial-statements, so
 * the figures always agree. The period lives in the address (?from=&to=) and
 * carries over when moving between them.
 */
export default function FinancialStatements({ statement = 'trading' }) {
  const kind = STATEMENTS[statement] ? statement : 'trading';
  const isBalanceSheet = kind === 'balance-sheet';
  const { t } = useI18n();
  const { businessId } = useAuth();
  const access = useAccountsReportAccess();
  const { money, range, date } = useReportFormat();
  const [searchParams, setSearchParams] = useSearchParams();
  const fromParam = readDate(searchParams, 'from');
  const toParam = readDate(searchParams, 'to');

  const [directExpenses, setDirectExpenses] = useState(() => loadDirectExpenses(businessId));
  const [directOpen, setDirectOpen] = useState(false);
  const [stockPanel, setStockPanel] = useState(null);
  const [vertical, setVertical] = useState(false);
  const printRef = useRef(null);

  // The Balance Sheet is as of one day; its profit line is that fiscal year's profit.
  const requestParams = useMemo(() => {
    const params = { directExpenseCategories: toDirectExpensesParam(directExpenses) };
    if (isBalanceSheet) {
      if (toParam) {
        params.to = toParam;
        params.from = getFiscalYearForDate(toParam)?.from;
      }
    } else {
      if (fromParam) params.from = fromParam;
      if (toParam) params.to = toParam;
    }
    return params;
  }, [directExpenses, fromParam, isBalanceSheet, toParam]);

  const { data, loading, refreshing, error, refresh } = useReportQuery(
    api.financialStatements,
    requestParams,
    { enabled: access.statements },
  );

  const title = t(STATEMENTS[kind].titleKey);
  const period = data?.period || {};
  const fiscalYear = data?.fiscalYear || null;
  const pickerFrom = fromParam || period.from || '';
  const pickerTo = toParam || (isBalanceSheet ? data?.balanceSheet?.asOf : '') || period.to || '';

  const periodLabel = useMemo(() => {
    if (isBalanceSheet) return date(data?.balanceSheet?.asOf || period.to);
    if (!period.from && !period.to) return '';
    const span = range(period.from, period.to);
    return fiscalYear?.label && period.from === fiscalYear.from ? `${fiscalYear.label} (${span})` : span;
  }, [data, date, fiscalYear, isBalanceSheet, period.from, period.to, range]);

  const heading = periodLabel
    ? t(isBalanceSheet ? 'accounts.statements.titleAsOf' : 'accounts.statements.titleFor', { title, period: periodLabel, date: periodLabel })
    : title;

  const sides = useMemo(
    () => buildStatementSides(data, kind, t, { vertical: isBalanceSheet && vertical }),
    [data, isBalanceSheet, kind, t, vertical],
  );

  const statementSearch = useMemo(() => {
    const params = new URLSearchParams();
    if (fromParam) params.set('from', fromParam);
    if (toParam) params.set('to', toParam);
    const text = params.toString();
    return text ? `?${text}` : '';
  }, [fromParam, toParam]);

  const changeRange = ({ from, to }) => {
    const next = new URLSearchParams(searchParams);
    if (from && !isBalanceSheet) next.set('from', from);
    else if (!isBalanceSheet) next.delete('from');
    if (to) next.set('to', to);
    else next.delete('to');
    setSearchParams(next, { replace: true });
  };

  const saveDirect = (names) => {
    setDirectExpenses(saveDirectExpenses(businessId, names));
    setDirectOpen(false);
  };

  const itemPartyLink = (side) => {
    const params = new URLSearchParams({ side, groupBy: 'item' });
    if (period.from) params.set('from', period.from);
    if (period.to) params.set('to', period.to);
    return `/app/reports/item-party?${params.toString()}`;
  };

  const getLineAction = (line) => {
    switch (line.key) {
      case 'sales':
      case 'service_income':
        return access.itemParty ? { to: itemPartyLink('sales') } : null;
      case 'purchases':
        return access.itemPartyPurchases ? { to: itemPartyLink('purchases') } : null;
      case 'closing_stock': {
        const asOf = data?.stock?.closing?.date || data?.balanceSheet?.asOf || period.to;
        return asOf ? {
          onClick: () => setStockPanel({ asOf, title: line.label }),
          title: t('accounts.statements.stockHint'),
        } : null;
      }
      case 'opening_stock': {
        const asOf = data?.stock?.opening?.date;
        return asOf ? {
          onClick: () => setStockPanel({ asOf, title: line.label }),
          title: t('accounts.statements.stockHint'),
        } : null;
      }
      default:
        return null;
    }
  };

  const handlePrint = () => {
    printElement(printRef.current);
  };

  const handleExport = () => {
    if (!data) return;
    const rows = [];
    ['trading', 'profit-loss', 'balance-sheet'].forEach((each) => {
      const eachSides = buildStatementSides(data, each, t, { vertical: false });
      if (!eachSides.length) return;
      if (rows.length) rows.push([], []);
      rows.push(...buildStatementSheet(eachSides, {
        title: t(STATEMENTS[each].titleKey),
        period: each === 'balance-sheet'
          ? `${t('accounts.common.asOf')} ${data.balanceSheet?.asOf || period.to || ''}`
          : `${period.from || ''} – ${period.to || ''}`,
      }));
    });
    downloadCsv(`financial-statements-${period.from || 'start'}-${period.to || 'today'}.csv`, rows);
  };

  const summary = data?.summary || {};
  const grossLoss = isLoss(data?.tradingAccount?.status, summary.grossProfit);
  const netLoss = isLoss(data?.profitLossAccount?.status, summary.netProfit);
  const closing = data?.stock?.closing || {};
  const noCostCount = Number(closing.noCostCount || 0);
  const negativeCount = Number(closing.negativeStockCount || 0);
  const basis = Array.isArray(data?.basis) ? data.basis : [];
  const expenseCategories = Array.isArray(data?.expenseCategories) ? data.expenseCategories : [];
  const directCount = expenseCategories.filter((category) => category.isDirect).length || directExpenses.length;
  const blockedCode = error?.code === COST_HIDDEN || error?.code === FEATURE_DISABLED ? error.code : '';

  const header = (
    <>
      <PageHeader
        title={t('accounts.statements.pageTitle')}
        subtitle={t('accounts.statements.pageSubtitle')}
        action={access.statements && !blockedCode ? (
          <div className="flex flex-wrap gap-2 print:hidden">
            <RefreshButton refreshing={refreshing} onClick={refresh} className="min-h-[40px]" />
            <button type="button" className="btn-secondary min-h-[40px] gap-2 text-xs" onClick={handlePrint} disabled={!data}>
              <Printer size={14} /> {t('accounts.common.print')}
            </button>
            <button type="button" className="btn-secondary min-h-[40px] gap-2 text-xs" onClick={handleExport} disabled={!data}>
              <Download size={14} /> {t('accounts.common.exportExcel')}
            </button>
          </div>
        ) : null}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/app/reports" className="btn-ghost min-h-[36px] gap-1.5 px-2 text-xs print:hidden">
          <ArrowLeft size={14} /> {t('nav.reports')}
        </Link>
        <AccountsReportLinks statementSearch={statementSearch} />
      </div>
    </>
  );

  if (!access.statements || blockedCode) {
    return (
      <div className="min-w-0 max-w-full space-y-6">
        {header}
        <AccountsAccessNote
          code={blockedCode || (access.blocks?.featureDisabled ? FEATURE_DISABLED : COST_HIDDEN)}
          message={blockedCode ? error?.message : ''}
        />
      </div>
    );
  }

  return (
    <div className="min-w-0 max-w-full space-y-6">
      {header}

      <div className="card space-y-4 print:hidden">
        <StatementRangePicker
          mode={isBalanceSheet ? 'asOf' : 'range'}
          from={pickerFrom}
          to={pickerTo}
          fiscalYear={fiscalYear}
          disabled={loading && !data}
          onChange={changeRange}
          idPrefix={`fs-${kind}`}
        />
        <div className="flex flex-wrap items-center gap-2 border-t border-secondary-200/70 pt-3 dark:border-slate-800/60">
          {!isBalanceSheet ? (
            <button type="button" className="btn-secondary min-h-[36px] gap-2 text-xs" onClick={() => setDirectOpen(true)} disabled={!data}>
              <SlidersHorizontal size={14} />
              {t('accounts.statements.chooseDirect')}
              {directCount ? (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                  {t('accounts.statements.directCount', { count: directCount })}
                </span>
              ) : null}
            </button>
          ) : (
            <div className="inline-flex rounded-xl bg-secondary-100/80 p-1 dark:bg-slate-900/80" role="group" aria-label={t('accounts.statements.layoutLabel')}>
              {[false, true].map((value) => (
                <button
                  key={String(value)}
                  type="button"
                  aria-pressed={vertical === value}
                  onClick={() => setVertical(value)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    vertical === value
                      ? 'bg-white text-ink shadow-sm dark:bg-slate-800 dark:text-white'
                      : 'text-secondary-500 hover:text-ink-light dark:text-secondary-400'
                  }`}
                >
                  {value ? t('accounts.statements.layoutVertical') : t('accounts.statements.layoutHorizontal')}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {error ? (
        <div className="space-y-2">
          <Notice title={error.message || t('accounts.common.noData')} tone="error" />
          <button type="button" className="btn-secondary text-xs" onClick={refresh}>{t('accounts.common.retry')}</button>
        </div>
      ) : null}

      <div className={STATS_GRID_CLASS}>
        <StatsCard title={t('accounts.statements.revenue')} value={money(summary.revenue)} icon={Wallet} tone="info" loading={loading && !data} />
        <StatsCard
          title={grossLoss ? t('accounts.statements.grossLoss') : t('accounts.statements.grossProfit')}
          value={money(Math.abs(Number(summary.grossProfit || 0)))}
          hint={t('accounts.statements.margin', { percent: percent(summary.grossMarginPercent) })}
          icon={grossLoss ? TrendingDown : TrendingUp}
          tone={grossLoss ? 'danger' : 'success'}
          loading={loading && !data}
        />
        <StatsCard
          title={netLoss ? t('accounts.statements.netLoss') : t('accounts.statements.netProfit')}
          value={money(Math.abs(Number(summary.netProfit || 0)))}
          hint={t('accounts.statements.margin', { percent: percent(summary.netMarginPercent) })}
          icon={netLoss ? TrendingDown : TrendingUp}
          tone={netLoss ? 'danger' : 'success'}
          loading={loading && !data}
        />
        <StatsCard
          title={t('accounts.statements.closingStock')}
          value={money(closing.value)}
          icon={Boxes}
          loading={loading && !data}
          onClick={closing.date ? () => setStockPanel({ asOf: closing.date, title: t('accounts.statements.closingStock') }) : undefined}
        />
      </div>

      {noCostCount > 0 || negativeCount > 0 ? (
        <div className="space-y-2">
          {noCostCount > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/10 dark:text-amber-200">
              <span className="flex items-start gap-2">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
                {noCostCount === 1 ? t('accounts.statements.noCostWarningOne') : t('accounts.statements.noCostWarning', { count: noCostCount })}
              </span>
              <Link to="/app/inventory" className="text-xs font-semibold underline underline-offset-2 print:hidden">
                {t('accounts.statements.openProducts')}
              </Link>
            </div>
          ) : null}
          {negativeCount > 0 ? (
            <div className="flex items-start gap-2 rounded-2xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/10 dark:text-amber-200">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
              {negativeCount === 1 ? t('accounts.statements.negativeStockWarningOne') : t('accounts.statements.negativeStockWarning', { count: negativeCount })}
            </div>
          ) : null}
        </div>
      ) : null}

      <div ref={printRef} className="space-y-4">
        <ReportPrintHeader title={title} period={periodLabel} />
        <div className="flex flex-wrap items-baseline justify-between gap-2 print:hidden">
          <h3 className="flex items-center gap-2 text-lg font-bold text-ink dark:text-slate-100">
            {isBalanceSheet ? <Landmark size={18} className="text-primary" aria-hidden /> : null}
            {heading}
          </h3>
        </div>
        <div className={loading && !data ? 'pointer-events-none opacity-50' : ''} aria-busy={loading}>
          {sides.length ? (
            <StatementTable
              sides={sides}
              layout={isBalanceSheet && vertical ? 'stacked' : 'columns'}
              getLineAction={getLineAction}
              caption={heading}
            />
          ) : (
            <div className="card py-10 text-center text-sm text-secondary-500">
              {loading ? t('accounts.common.loading') : t('accounts.common.noData')}
            </div>
          )}
        </div>
        {basis.length ? (
          <details className="card">
            <summary className="cursor-pointer select-none text-sm font-semibold text-ink dark:text-slate-100">
              {t('accounts.statements.basisTitle')}
            </summary>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-secondary-600 dark:text-secondary-300">
              {basis.map((item, index) => <li key={index}>{item}</li>)}
            </ul>
          </details>
        ) : null}
      </div>

      {kind === 'profit-loss' ? (
        <div className="print:hidden">
          <ExpenseBreakdownChart debit={data?.profitLossAccount?.debit} />
        </div>
      ) : null}

      <DirectExpensesDialog
        isOpen={directOpen}
        onClose={() => setDirectOpen(false)}
        categories={expenseCategories}
        selected={directExpenses}
        onSave={saveDirect}
      />
      <StockValuationPanel
        open={Boolean(stockPanel)}
        asOf={stockPanel?.asOf}
        title={stockPanel?.title}
        onClose={() => setStockPanel(null)}
      />
    </div>
  );
}
