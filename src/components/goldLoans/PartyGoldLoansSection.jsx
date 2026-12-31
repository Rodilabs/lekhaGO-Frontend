import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, Gem, Plus } from 'lucide-react';
import Notice from '@/components/ui/Notice';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { principalLeft, toNumber } from '@/lib/goldLoans/format';
import KycCard from './KycCard';
import NewLoanDialog from './NewLoanDialog';
import { FigureRow, LoanDate, LoanStatusBadge, OverdueBadge, useMoney } from './LoanBits';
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
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="flex items-center gap-2">
          <Gem size={16} className="text-primary" aria-hidden />
          <span className="text-sm font-semibold text-ink dark:text-slate-100">{t('goldLoans.client.tab')}</span>
          <span className="hidden text-xs text-secondary-400 sm:inline">{t('goldLoans.client.tabHint')}</span>
        </span>
        <ChevronDown size={16} className={`shrink-0 text-secondary-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open ? (
        <div className="space-y-3 border-t border-secondary-200/70 px-4 py-3 dark:border-slate-800/60">
          {error ? <Notice tone="error" title={error} /> : null}
          {loading && !client ? <p className="text-sm text-secondary-500">{t('common.loading')}</p> : null}
          {client ? (
            <>
              <KycCard partyId={partyId} kyc={client.kyc} onSaved={(kyc) => setClient((current) => ({ ...current, kyc }))} />
              {totals ? (
                <div className="rounded-2xl bg-mist/70 px-3 py-2 dark:bg-slate-900/40">
                  <p className="text-xs text-secondary-500">
                    {t('goldLoans.client.loanCount', { count: toNumber(totals.loanCount), active: toNumber(totals.activeCount) })}
                    {toNumber(totals.overdueCount) > 0 ? <span className="ml-2"><OverdueBadge /></span> : null}
                  </p>
                  <FigureRow label={t('goldLoans.client.principalOut')} value={money(toNumber(totals.principalOutstanding) + toNumber(totals.capitalisedOutstanding))} />
                  <FigureRow label={t('goldLoans.client.interestDue')} value={money(totals.interestDue)} />
                  <FigureRow label={t('goldLoans.client.totalDue')} value={money(totals.totalDue)} strong />
                  <FigureRow label={t('goldLoans.client.interestPaid')} value={money(totals.interestPaid)} />
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-ink">{t('goldLoans.client.loans')}</h4>
                {canManage ? (
                  <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => setNewOpen(true)}>
                    <Plus size={14} />
                    {t('goldLoans.client.newLoan')}
                  </button>
                ) : null}
              </div>
              {loans.length ? (
                <ul className="space-y-2">
                  {loans.map((loan) => (
                    <li key={loan.id}>
                      <Link to={`/app/gold-loans/${loan.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-secondary-200/70 px-3 py-2 hover:bg-mist dark:border-slate-800/60">
                        <div className="min-w-0">
                          <p className="font-mono text-sm font-semibold text-primary">{loan.loanNo}</p>
                          <p className="text-xs text-secondary-500"><LoanDate date={loan.startDate} /> → <LoanDate date={loan.dueDate} /></p>
                        </div>
                        <div className="flex items-center gap-3">
                          {loan.figures ? (
                            <div className="text-right text-xs">
                              <p className="text-secondary-500">{t('goldLoans.list.principalLeft')}: <span className="font-semibold text-ink">{money(principalLeft(loan.figures))}</span></p>
                              <p className="font-semibold text-ink">{t('goldLoans.list.toClose')}: {money(loan.figures.totalDue)}</p>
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
                <p className="text-sm text-secondary-500">{t('goldLoans.client.empty')}</p>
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
