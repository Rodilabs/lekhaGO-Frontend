import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  HandCoins,
  Pencil,
  CirclePlus,
  Printer,
  RotateCcw,
  Tag,
  Undo2,
} from 'lucide-react';
import Notice from '@/components/ui/Notice';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import RefreshButton from '@/components/ui/RefreshButton.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { useOptionalSnackbar } from '@/lib/snackbar.jsx';
import { useReportFormat } from '@/lib/accounts/format.js';
import { shopTodayISO } from '@/lib/dates/shopDay';
import useSubmitOnce from '@/hooks/useSubmitOnce';
import {
  OPENING_METHOD,
  itemsSummary,
  principalLeft,
  sortNewestFirst,
  toNumber,
  voidableTransactionId,
} from '@/lib/goldLoans/format';
import { useGoldLoansModule } from '@/components/goldLoans/useGoldLoansModule';
import {
  FigureRow,
  LoanDate,
  LoanStatusBadge,
  MoneyHelp,
  OverdueBadge,
  WeightText,
  rulesText,
  shortRate,
  useMoney,
} from '@/components/goldLoans/LoanBits.jsx';
import { PhotoStrip } from '@/components/goldLoans/PhotosField.jsx';
import KycCard from '@/components/goldLoans/KycCard.jsx';
import PaymentDialog from '@/components/goldLoans/PaymentDialog.jsx';
import EditLoanDialog from '@/components/goldLoans/EditLoanDialog.jsx';
import {
  CloseLoanDialog,
  RenewDialog,
  TopUpDialog,
  VoidEntryDialog,
} from '@/components/goldLoans/LoanActionDialogs.jsx';
import {
  ItemTag,
  PledgeReceipt,
  ReleaseReceipt,
  useLoanPrint,
} from '@/components/goldLoans/LoanPrints.jsx';

function methodLabel(tx, t) {
  if (tx.paymentMethod === OPENING_METHOD) return t('goldLoans.history.opening');
  if (tx.bank?.name) return tx.bank.name;
  if (tx.paymentMethod === 'bank') return t('goldLoans.history.bank');
  if (tx.paymentMethod === 'cash') return t('goldLoans.history.cash');
  return tx.paymentMethod || '';
}

function HistoryRow({ tx, canVoid, onVoid }) {
  const { t } = useI18n();
  const money = useMoney();
  const voided = Boolean(tx.voidedAt);
  const out = tx.kind === 'disburse' || tx.kind === 'top_up';
  let amount = toNumber(tx.amount);
  if (tx.kind === 'renew') amount = toNumber(tx.capitalisedPart);
  if (tx.kind === 'waive') amount = toNumber(tx.interestPart);
  const method = methodLabel(tx, t);

  return (
    <li className={`flex flex-wrap items-start justify-between gap-3 py-3 ${voided ? 'opacity-60' : ''}`} data-testid="gl-history-row">
      <div className={`min-w-0 ${voided ? 'line-through' : ''}`}>
        <p className="font-semibold text-ink">{t(`goldLoans.history.kinds.${tx.kind}`)}</p>
        <p className="text-xs text-secondary-500">
          <LoanDate date={tx.txDate} />
          {method ? ` · ${method}` : ''}
        </p>
        {tx.kind === 'payment' ? (
          <p className="mt-0.5 text-xs text-secondary-600 dark:text-secondary-300">
            {[
              t('goldLoans.history.interest', { amount: money(tx.interestPart) }),
              toNumber(tx.capitalisedPart) > 0 ? t('goldLoans.history.renewed', { amount: money(tx.capitalisedPart) }) : null,
              t('goldLoans.history.principal', { amount: money(tx.principalPart) }),
            ].filter(Boolean).join(' · ')}
          </p>
        ) : null}
        {tx.kind === 'renew' ? (
          <p className="mt-0.5 text-xs text-secondary-600">{t('goldLoans.history.added', { amount: money(tx.capitalisedPart) })}</p>
        ) : null}
        {tx.note ? <p className="mt-0.5 text-xs italic text-secondary-500">{tx.note}</p> : null}
      </div>
      <div className="flex items-center gap-3">
        <div className="text-right">
          <p className={`font-semibold tabular-nums ${voided ? 'line-through' : out ? 'text-rose-600 dark:text-rose-400' : tx.kind === 'payment' ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink'}`}>
            {out ? '−' : tx.kind === 'payment' ? '+' : ''}{money(amount)}
          </p>
          {voided ? (
            <p className="text-[11px] font-semibold text-rose-600 no-underline">{t('goldLoans.history.voided', { reason: tx.voidReason || '' })}</p>
          ) : null}
        </div>
        {canVoid ? (
          <button type="button" className="btn-ghost px-2 py-1 text-xs text-rose-600" onClick={() => onVoid(tx)}>
            <Ban size={13} />
            {t('goldLoans.history.void')}
          </button>
        ) : null}
      </div>
    </li>
  );
}

/**
 * One gold loan: what it stands at, the pledged pieces, and every entry.
 * GET /api/gold-loans/:id (with ?date= to see the figures on another day).
 */
export default function GoldLoanDetail() {
  const { loanId } = useParams();
  const { t } = useI18n();
  const money = useMoney();
  const { date: dateText } = useReportFormat();
  const snackbar = useOptionalSnackbar();
  const { canManage, handleError } = useGoldLoansModule();
  const [searchParams, setSearchParams] = useSearchParams();
  const today = shopTodayISO();
  const asOf = searchParams.get('date') || '';
  const [loan, setLoan] = useState(null);
  const [kyc, setKyc] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [voidTarget, setVoidTarget] = useState(null);
  const [returnTarget, setReturnTarget] = useState(null);
  const [tagItem, setTagItem] = useState(null);
  const [runReturn, returning] = useSubmitOnce();
  const [pledgeRef, printPledge] = useLoanPrint();
  const [releaseRef, printRelease] = useLoanPrint();
  const [tagRef, printTag] = useLoanPrint();

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api.getGoldLoan(loanId, { date: asOf && asOf !== today ? asOf : undefined }, { force: reloadKey > 0 })
      .then((data) => {
        if (active) setLoan(data);
      })
      .catch((err) => {
        if (active) setError(handleError(err, t('goldLoans.detail.loadFailed')));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [asOf, handleError, loanId, reloadKey, t, today]);

  const partyId = loan?.party?.id || loan?.partyId || null;
  useEffect(() => {
    if (!partyId) return undefined;
    let active = true;
    api.getGoldLoanClient(partyId)
      .then((client) => {
        if (active) setKyc(client?.kyc || null);
      })
      .catch(() => {
        // The ID record is extra; the loan still shows without it.
      });
    return () => {
      active = false;
    };
  }, [partyId]);

  // Print a tag once its hidden layout is drawn.
  useEffect(() => {
    if (!tagItem) return undefined;
    const frame = window.requestAnimationFrame(() => printTag());
    return () => window.cancelAnimationFrame(frame);
  }, [printTag, tagItem]);

  /** After any save: show the loan the server sent, then load it fresh. */
  const afterSave = useCallback((updated, message) => {
    if (updated?.id) setLoan(updated);
    if (message) snackbar?.showSuccess?.(message);
    setReloadKey((value) => value + 1);
  }, [snackbar]);

  const setAsOf = (value) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === today) next.delete('date');
    else next.set('date', value);
    setSearchParams(next, { replace: true });
  };

  const history = useMemo(() => sortNewestFirst(loan?.transactions || []), [loan?.transactions]);
  const voidableId = useMemo(() => voidableTransactionId(loan?.transactions || []), [loan?.transactions]);
  const liveEntries = (loan?.transactions || []).filter((tx) => !tx.voidedAt).length;

  const handBack = () => runReturn(async () => {
    try {
      const updated = await api.updateGoldLoan(loan.id, { items: [{ id: returnTarget.id, returned: true }] });
      setReturnTarget(null);
      afterSave(updated);
    } catch (err) {
      setReturnTarget(null);
      const text = handleError(err);
      if (text) setError(text);
    }
  });

  if (loading && !loan) {
    return <p className="py-6 text-sm text-secondary-500">{t('goldLoans.detail.loading')}</p>;
  }
  if (!loan) {
    return (
      <div className="space-y-4">
        <Link to="/app/gold-loans" className="btn-ghost w-fit"><ArrowLeft size={16} />{t('goldLoans.detail.back')}</Link>
        {error ? <Notice tone="error" title={error} /> : null}
      </div>
    );
  }

  const figures = loan.figures;
  const isActive = loan.status === 'active';
  const showMoneyButtons = canManage && isActive;
  const viewingOtherDay = Boolean(asOf && asOf !== today);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/app/gold-loans" className="btn-ghost w-fit"><ArrowLeft size={16} />{t('goldLoans.detail.back')}</Link>
        <div className="flex items-center gap-2">
          <RefreshButton onClick={() => setReloadKey((value) => value + 1)} refreshing={loading} />
          <button type="button" className="btn-secondary" onClick={printPledge}>
            <Printer size={16} />
            {t('goldLoans.detail.printPledge')}
          </button>
          {loan.status === 'closed' ? (
            <button type="button" className="btn-secondary" onClick={printRelease}>
              <Printer size={16} />
              {t('goldLoans.detail.printRelease')}
            </button>
          ) : null}
        </div>
      </div>

      {error ? <Notice tone="error" title={error} /> : null}

      <section className="card space-y-3" data-testid="gl-loan-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-serif text-xl text-ink">
              <span className="font-mono">{loan.loanNo}</span>
              <span className="text-secondary-400"> · </span>
              {loan.party?.name}
            </h2>
            {loan.party?.phone ? <p className="text-sm text-secondary-500">{loan.party.phone}</p> : null}
            {loan.items?.length ? <p className="mt-1 text-sm text-secondary-600 dark:text-secondary-300">{itemsSummary(loan.items, t)}</p> : null}
          </div>
          <div className="flex items-center gap-2">
            {loan.isOverdue ? <OverdueBadge /> : null}
            <LoanStatusBadge status={loan.status} />
          </div>
        </div>

        {loan.status === 'void' ? <Notice tone="warn" title={t('goldLoans.detail.voidLoan')} /> : null}

        {figures ? (
          <div className="max-w-xl divide-y divide-secondary-100 dark:divide-slate-800">
            <FigureRow label={t('goldLoans.detail.lentOn', { date: dateText(loan.startDate) })} value={money(figures.lent)} />
            <FigureRow
              label={t('goldLoans.detail.principalLeft')}
              hint={toNumber(figures.capitalised) > 0 ? t('goldLoans.summary.capitalised', { amount: money(figures.capitalised) }) : null}
              value={money(principalLeft(figures))}
            />
            <FigureRow
              label={t('goldLoans.detail.interestDue', { days: toNumber(figures.days), rule: shortRate(loan) })}
              value={money(figures.interestDue)}
            />
            {toNumber(figures.interestPrepaid) > 0 ? (
              <p className="py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">{t('goldLoans.detail.interestPrepaid', { amount: money(figures.interestPrepaid) })}</p>
            ) : null}
            {figures.chargedThrough && figures.asOf && figures.chargedThrough > figures.asOf ? (
              <p className="py-1 text-xs text-secondary-500">
                {t('goldLoans.detail.chargedThrough', { date: dateText(figures.chargedThrough) })}
              </p>
            ) : null}
            <FigureRow
              label={t('goldLoans.detail.dueDate')}
              value={loan.dueDate ? <LoanDate date={loan.dueDate} className={loan.isOverdue ? 'text-rose-600' : ''} /> : t('goldLoans.detail.noDueDate')}
            />
            {loan.closedOn ? <FigureRow label={t('goldLoans.detail.closedOn', { date: dateText(loan.closedOn) })} value="" /> : null}
            <FigureRow
              label={viewingOtherDay ? t('goldLoans.detail.toCloseOn', { date: dateText(asOf) }) : t('goldLoans.detail.toClose')}
              value={money(figures.totalDue)}
              strong
              tone="text-primary"
            />
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 text-xs text-secondary-500">
          <label htmlFor="gl-as-of">{t('goldLoans.detail.figuresOn')}</label>
          <input id="gl-as-of" type="date" className="input h-8 w-auto py-1 text-xs" min={loan.startDate} max={today} value={asOf || today} onChange={(event) => setAsOf(event.target.value)} />
          {viewingOtherDay ? (
            <button type="button" className="font-semibold text-primary" onClick={() => setAsOf('')}>{t('goldLoans.detail.today')}</button>
          ) : null}
        </div>

        {showMoneyButtons ? (
          <div className="flex flex-wrap gap-2 pt-1" data-testid="gl-money-actions">
            <button type="button" className="btn-primary" onClick={() => setDialog('payment')}>
              <HandCoins size={16} />
              {t('goldLoans.detail.takePayment')}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setDialog('topUp')}>
              <CirclePlus size={16} />
              {t('goldLoans.detail.topUp')}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setDialog('renew')}>
              <RotateCcw size={16} />
              {t('goldLoans.detail.renew')}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setDialog('close')}>
              <Undo2 size={16} />
              {t('goldLoans.detail.close')}
            </button>
          </div>
        ) : null}
        {canManage && loan.status !== 'void' ? (
          <button type="button" className="btn-ghost w-fit px-2 py-1 text-xs" onClick={() => setDialog('edit')}>
            <Pencil size={13} />
            {t('goldLoans.detail.edit')}
          </button>
        ) : null}
        {!canManage && isActive ? <p className="text-xs text-secondary-500">{t('goldLoans.detail.viewOnly')}</p> : null}
      </section>

      <section className="card space-y-3">
        <h3 className="text-base font-semibold text-ink">{t('goldLoans.items.title')}</h3>
        <ul className="grid gap-3 md:grid-cols-2">
          {(loan.items || []).map((item) => (
            <li key={item.id} className="rounded-2xl border border-secondary-200/70 p-3 dark:border-slate-800/60" data-testid="gl-item">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">
                    {item.description}
                    {item.purity ? <span className="ml-1 text-secondary-500">{item.purity}</span> : null}
                    {toNumber(item.pieces) > 1 ? <span className="ml-1 text-secondary-500">× {item.pieces}</span> : null}
                  </p>
                  <p className="font-mono text-xs text-secondary-500">{item.serialNo}</p>
                </div>
                <p className="shrink-0 font-semibold tabular-nums text-ink">{money(item.value)}</p>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                <div><span className="text-secondary-500">{t('goldLoans.items.grossShort')}: </span><WeightText grams={item.grossWeightGrams} /></div>
                <div><span className="text-secondary-500">{t('goldLoans.items.netShort')}: </span><WeightText grams={item.netWeightGrams} /></div>
              </div>
              {item.note ? <p className="mt-1 text-xs italic text-secondary-500">{item.note}</p> : null}
              {item.photos?.length ? <div className="mt-2"><PhotoStrip photos={item.photos} /></div> : null}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {item.returnedOn ? (
                  <span className="rounded-full bg-secondary-100 px-2 py-0.5 text-[11px] font-semibold text-secondary-700 dark:bg-slate-800 dark:text-slate-200">
                    {t('goldLoans.items.returnedOn', { date: dateText(item.returnedOn) })}
                  </span>
                ) : null}
                <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setTagItem({ ...item, printedAt: Date.now() })}>
                  <Tag size={13} />
                  {t('goldLoans.items.printTag')}
                </button>
                {canManage && isActive && !item.returnedOn ? (
                  <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setReturnTarget(item)}>
                    <Undo2 size={13} />
                    {t('goldLoans.items.returnEarly')}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-2">
        <h3 className="text-base font-semibold text-ink">{t('goldLoans.history.title')}</h3>
        {history.length ? (
          <ul className="divide-y divide-secondary-100 dark:divide-slate-800">
            {history.map((tx) => (
              <HistoryRow
                key={tx.id}
                tx={tx}
                canVoid={canManage && loan.status !== 'void' && tx.id === voidableId}
                onVoid={setVoidTarget}
              />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-secondary-500">{t('goldLoans.history.empty')}</p>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card space-y-1">
          <h3 className="mb-1 text-base font-semibold text-ink">{t('goldLoans.detail.rules')}</h3>
          <p className="text-sm text-secondary-600 dark:text-secondary-300">{rulesText(loan, t)}</p>
          {loan.termMonths ? <p className="text-sm text-secondary-600">{t('goldLoans.rules.term', { months: loan.termMonths })}</p> : null}
          {figures ? (
            <div className="pt-2">
              <FigureRow label={t('goldLoans.detail.totalValue')} value={money(loan.totalValue)} />
              <FigureRow label={t('goldLoans.detail.interestPaid')} value={money(figures.interestPaid)} />
              {toNumber(figures.interestWaived) > 0 ? <FigureRow label={t('goldLoans.detail.interestWaived')} value={money(figures.interestWaived)} /> : null}
              <FigureRow label={t('goldLoans.detail.principalRepaid')} value={money(figures.principalRepaid)} />
            </div>
          ) : null}
          {loan.note ? <p className="pt-2 text-sm"><span className="text-secondary-500">{t('goldLoans.detail.note')}: </span>{loan.note}</p> : null}
        </section>
        {partyId ? <KycCard partyId={partyId} kyc={kyc} onSaved={setKyc} /> : null}
      </div>

      <MoneyHelp />

      <div className="hidden">
        <PledgeReceipt ref={pledgeRef} loan={loan} kyc={kyc} />
        <ReleaseReceipt ref={releaseRef} loan={loan} kyc={kyc} />
        <ItemTag ref={tagRef} item={tagItem} loan={loan} />
      </div>

      {showMoneyButtons ? (
        <>
          <PaymentDialog isOpen={dialog === 'payment'} loan={loan} onClose={() => setDialog(null)} onSaved={afterSave} />
          <TopUpDialog isOpen={dialog === 'topUp'} loan={loan} onClose={() => setDialog(null)} onSaved={afterSave} />
          <RenewDialog isOpen={dialog === 'renew'} loan={loan} onClose={() => setDialog(null)} onSaved={afterSave} />
        </>
      ) : null}
      {canManage ? (
        <>
          <CloseLoanDialog isOpen={dialog === 'close'} loan={loan} kyc={kyc} onClose={() => setDialog(null)} onSaved={afterSave} />
          <EditLoanDialog isOpen={dialog === 'edit'} loan={loan} onClose={() => setDialog(null)} onSaved={afterSave} />
          <VoidEntryDialog
            isOpen={Boolean(voidTarget)}
            loan={loan}
            entry={voidTarget}
            onlyEntry={liveEntries <= 1}
            onClose={() => setVoidTarget(null)}
            onSaved={afterSave}
          />
          <ConfirmDialog
            isOpen={Boolean(returnTarget)}
            onClose={() => setReturnTarget(null)}
            onConfirm={handBack}
            confirming={returning}
            variant="primary"
            title={t('goldLoans.items.returnEarly')}
            description={returnTarget ? t('goldLoans.items.returnConfirm', { serial: returnTarget.serialNo }) : ''}
            confirmLabel={t('goldLoans.items.returnEarly')}
          />
        </>
      ) : null}
    </div>
  );
}
