import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronRight, Landmark, Wallet, WalletCards } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n.jsx';
import { useReportFormat } from '@/lib/accounts/format.js';
import { bankStatementPath } from '@/lib/accounts/billPayments.js';

const CARD = 'rounded-3xl border border-secondary-200/70 bg-white/90 p-5 shadow-sm dark:border-slate-800/60 dark:bg-slate-900/70';

function hasGap(account) {
  return account.type === 'bank'
    && account.recordedBalance !== undefined
    && account.recordedBalance !== null
    && Math.abs(Number(account.closing) - Number(account.recordedBalance)) > 0.009;
}

/**
 * Cash in hand and every bank balance at the end of today, from
 * GET /api/dashboard/money-position. These are the Day Book's own closing
 * balances, so the dashboard and the Day Book always show the same money.
 */
export default function MoneyPositionCards({ refreshKey = 0 }) {
  const { t } = useI18n();
  const { businessId, canViewFeature } = useAuth();
  const { money, date } = useReportFormat();
  const [position, setPosition] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const canOpenDayBook = canViewFeature?.('reports') ?? false;
  const canOpenStatements = canViewFeature?.('banks') ?? false;

  useEffect(() => {
    if (!businessId) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    api.getMoneyPosition({}, { force: true })
      .then((payload) => { if (active) setPosition(payload || null); })
      .catch((err) => {
        if (!active) return;
        setPosition(null);
        setError(err?.payload?.message || err?.message || t('moneyTrail.position.loadFailed'));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [businessId, refreshKey, t]);

  if (error) {
    return (
      <div className={`${CARD} text-sm text-secondary-600 dark:text-secondary-300`} role="status">
        {error}
      </div>
    );
  }

  const accounts = Array.isArray(position?.accounts) ? position.accounts : [];
  const otherAccounts = accounts.filter((account) => account.type !== 'cash');
  const cashToday = position?.cashToday || {};
  const value = (amount) => (loading && !position ? '…' : money(amount));

  const cashBody = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-secondary-500">{t('moneyTrail.position.cashInHand')}</p>
          <p className="mt-1.5 font-serif text-3xl font-semibold tabular-nums tracking-tight text-ink dark:text-slate-100" data-testid="cash-in-hand">
            {value(position?.cashInHand)}
          </p>
        </div>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-300">
          <Wallet size={20} aria-hidden />
        </span>
      </div>
      <p className="mt-3 text-xs text-secondary-500">
        {position ? t('moneyTrail.position.today', { in: money(cashToday.in), out: money(cashToday.out) }) : ' '}
      </p>
      <div className="mt-3 flex items-center justify-between text-xs">
        <span className="text-secondary-400">{position?.asOf ? t('moneyTrail.position.asOf', { date: date(position.asOf) }) : ''}</span>
        {canOpenDayBook ? (
          <span className="inline-flex items-center gap-0.5 font-semibold text-primary-700 dark:text-primary-200">
            {t('moneyTrail.position.openDayBook')} <ChevronRight size={14} aria-hidden />
          </span>
        ) : null}
      </div>
    </>
  );

  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]" aria-busy={loading}>
      {canOpenDayBook ? (
        <Link to="/app/reports?tab=day-book" className={`${CARD} block transition hover:border-primary/40 hover:shadow`} data-testid="cash-in-hand-card">
          {cashBody}
        </Link>
      ) : (
        <div className={CARD} data-testid="cash-in-hand-card">{cashBody}</div>
      )}

      <div className={CARD}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-secondary-500">{t('moneyTrail.position.bankBalances')}</p>
            <p className="mt-1.5 font-serif text-3xl font-semibold tabular-nums tracking-tight text-ink dark:text-slate-100" data-testid="bank-total">
              {value(position?.bankTotal)}
            </p>
          </div>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-sky-50 text-sky-600 dark:bg-sky-950/30 dark:text-sky-300">
            <Landmark size={20} aria-hidden />
          </span>
        </div>

        {position && !otherAccounts.length ? (
          <p className="mt-3 text-xs text-secondary-500">{t('moneyTrail.position.noBanks')}</p>
        ) : null}

        {otherAccounts.length ? (
          <ul className="mt-3 divide-y divide-secondary-200/70 dark:divide-slate-800/70">
            {otherAccounts.map((account) => {
              const gap = hasGap(account);
              const path = account.type === 'bank' && canOpenStatements ? bankStatementPath(account.id) : null;
              const Icon = account.type === 'bank' ? Landmark : WalletCards;
              const row = (
                <>
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon size={14} className="shrink-0 text-secondary-400" aria-hidden />
                    <span className="truncate text-sm font-medium text-ink dark:text-slate-200">{account.name}</span>
                    {account.isActive === false ? (
                      <span className="rounded-full bg-secondary-100 px-1.5 text-[10px] font-semibold text-secondary-500 dark:bg-slate-800">
                        {t('moneyTrail.position.inactive')}
                      </span>
                    ) : null}
                    {gap ? (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300" title={t('moneyTrail.position.checkBalance')}>
                        <AlertTriangle size={12} aria-hidden /> {t('moneyTrail.position.checkBalance')}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums text-ink dark:text-slate-100">
                    {money(account.closing)}
                    {path ? <ChevronRight size={14} className="text-secondary-400" aria-hidden /> : null}
                  </span>
                </>
              );
              return (
                <li key={account.id}>
                  {path ? (
                    <Link to={path} className="-mx-2 flex items-center justify-between gap-3 rounded-xl px-2 py-2 transition hover:bg-primary/5" data-testid={`bank-position-${account.id}`}>
                      {row}
                    </Link>
                  ) : (
                    <div className="flex items-center justify-between gap-3 py-2" data-testid={`bank-position-${account.id}`}>{row}</div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
