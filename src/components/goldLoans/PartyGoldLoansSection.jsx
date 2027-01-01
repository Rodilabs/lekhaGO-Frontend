import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, Gem, Plus } from 'lucide-react';
import Notice from '@/components/ui/Notice';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { principalLeft, toNumber } from '@/lib/goldLoans/format';
import KycCard from './KycCard';
import NewLoanDialog from './NewLoanDialog';
import { FigureRow, LoadingRows, LoanDate, LoanStatusBadge, OverdueBadge, useMoney } from './LoanBits';
import { useGoldLoansModule } from './useGoldLoansModule';

/**
 * "Gold loans" on the party screen: the client's ID record, totals and every
 * loan, from GET /api/gold-loans/clients/:partyId. Folded until opened and
 * only there when the add-on is on and the person may see gold loans, so
 * the party screen loads exactly as before.
 */
export default function PartyGoldLoansSection({ party }) {
  const { t } = useI18n();
  const money = useMoney();
  const navigate = useNavigate();
  const { enabled, canView, canManage, handleError } = useGoldLoansModule({ leaveOnAddonGone: false });
  const [open, setOpen] = useState(false);
  const [client, setClient] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const partyId = party?.id;

  const load = useCallback((force = false) => {
    if (!partyId) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    api.getGoldLoanClient(partyId, { force })
      .then((data) => {
        if (active) setClient(data);
      })
      .catch((err) => {
        if (active) setError(handleError(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [handleError, partyId]);

  useEffect(() => {
    if (!open || !enabled || !canView) return undefined;
    return load();
  }, [canView, enabled, load, open]);

  if (!enabled || !canView || !partyId) return null;

  const totals = client?.totals;
  const loans = Array.isArray(client?.loans) ? client.loans : [];

  return (
    <section className="rounded-2xl border border-secondary-200/70 bg-white/80 dark:border-slate-800/60 dark:bg-slate-950/40" data-testid="party-gold-loans">
      <button
        type="button"
        className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Gem size={18} aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-ink dark:text-slate-100">{t('goldLoans.client.tab')}</span>
            <span className="block text-xs text-secondary-500">{t('goldLoans.client.tabHint')}</span>
          </span>
        </span>
        <ChevronDown size={18} className={`shrink-0 text-secondary-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open ? (
        <div className="space-y-4 border-t border-secondary-200/70 px-4 py-4 dark:border-slate-800/60">
          {error ? <Notice tone="error" title={error} /> : null}
          {loading && !client ? <LoadingRows rows={2} label={t('common.loading')} /> : null}
          {client ? (
            <>
              <KycCard partyId={partyId} kyc={client.kyc} onSaved={(kyc) => setClient((current) => ({ ...current, kyc }))} />
              {totals ? (
                <div className="rounded-2xl bg-mist/70 px-4 py-3 dark:bg-slate-900/40">
                  <p className="flex flex-wrap items-center gap-2 pb-1 text-sm text-secondary-600">
                    {t('goldLoans.client.loanCount', { count: toNumber(totals.loanCount), active: toNumber(totals.activeCount) })}
                    {toNumber(totals.overdueCount) > 0 ? <OverdueBadge /> : null}
                  </p>
                  <FigureRow label={t('goldLoans.client.principalOut')} value={money(toNumber(totals.principalOutstanding) + toNumber(totals.capitalisedOutstanding))} />
                  <FigureRow label={t('goldLoans.client.interestDue')} value={money(totals.interestDue)} />
                  <FigureRow label={t('goldLoans.client.totalDue')} value={money(totals.totalDue)} strong />
                  <FigureRow label={t('goldLoans.client.interestPaid')} value={money(totals.interestPaid)} />
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-base font-semibold text-ink">{t('goldLoans.client.loans')}</h4>
                {canManage ? (
                  <button type="button" className="btn-primary min-h-[40px] gap-2 px-4 text-sm" onClick={() => setNewOpen(true)}>
                    <Plus size={16} aria-hidden />
                    {t('goldLoans.client.newLoan')}
                  </button>
                ) : null}
              </div>
              {loans.length ? (
                <ul className="space-y-2">
                  {loans.map((loan) => (
                    <li key={loan.id}>
                      <Link to={`/app/gold-loans/${loan.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-secondary-200/80 bg-white px-4 py-3 transition hover:border-primary/40 hover:bg-primary/5 dark:border-slate-800/60 dark:bg-slate-900/40">
                        <div className="min-w-0">
                          <p className="font-mono text-sm font-semibold text-primary">{loan.loanNo}</p>
                          <p className="mt-0.5 text-xs text-secondary-500"><LoanDate date={loan.startDate} /> → <LoanDate date={loan.dueDate} /></p>
                        </div>
                        <div className="flex items-center gap-3">
                          {loan.figures ? (
                            <div className="text-right">
                              <p className="text-xs text-secondary-500">{t('goldLoans.list.toClose')}</p>
                              <p className="text-base font-semibold tabular-nums text-ink">{money(loan.figures.totalDue)}</p>
                              <p className="text-xs text-secondary-500">{t('goldLoans.list.principalLeft')}: {money(principalLeft(loan.figures))}</p>
                            </div>
                          ) : null}
                          <div className="flex flex-col items-end gap-1">
                            <LoanStatusBadge status={loan.status} />
                            {loan.isOverdue ? <OverdueBadge /> : null}
                          </div>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-xl bg-secondary-50 px-3 py-4 text-center text-sm text-secondary-500 dark:bg-slate-800/50">{t('goldLoans.client.empty')}</p>
              )}
            </>
          ) : null}
        </div>
      ) : null}
      {canManage ? (
        <NewLoanDialog
          isOpen={newOpen}
          presetParty={{ id: partyId, name: party.name, phone: party.phone || '' }}
          onClose={(loan) => {
            setNewOpen(false);
            if (loan?.id) navigate(`/app/gold-loans/${loan.id}`);
            else load(true);
          }}
        />
      ) : null}
    </section>
  );
}
