import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  BadgePercent,
  Ban,
  CalendarDays,
  CirclePlus,
  FileText,
  Gem,
  HandCoins,
  History,
  PackageCheck,
  Pencil,
  Phone,
  Printer,
  RotateCcw,
  Tag,
  Undo2,
} from 'lucide-react';
import Notice from '@/components/ui/Notice';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import FlexibleDateInput from '@/components/form/FlexibleDateInput.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { useOptionalSnackbar } from '@/lib/snackbar.jsx';
import { useReportFormat } from '@/lib/accounts/format.js';
import { shopTodayISO } from '@/lib/dates/shopDay';
import useSubmitOnce from '@/hooks/useSubmitOnce';
import {
  OPENING_METHOD,
  formatTolaLal,
  principalLeft,
  sortNewestFirst,
  toNumber,
  totalNetWeight,
  voidableTransactionId,
} from '@/lib/goldLoans/format';
import { useGoldLoansModule } from '@/components/goldLoans/useGoldLoansModule';
import {
  FigureRow,
  LoadingRows,
  LoanDate,
  LoanStatusBadge,
  MoneyHelp,
  OverdueBadge,
  RefreshLoans,
  SectionTitle,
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

/** Icon and colour for each kind of entry, so money in and out read at a glance. */
const KIND_LOOK = {
  disburse: { icon: ArrowUpRight, ring: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300' },
  top_up: { icon: ArrowUpRight, ring: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300' },
  payment: { icon: ArrowDownLeft, ring: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300' },
  waive: { icon: BadgePercent, ring: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300' },
  renew: { icon: RotateCcw, ring: 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300' },
};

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
  const look = KIND_LOOK[tx.kind] || KIND_LOOK.payment;
  const Icon = look.icon;
  let amount = toNumber(tx.amount);
  if (tx.kind === 'renew') amount = toNumber(tx.capitalisedPart);
  if (tx.kind === 'waive') amount = toNumber(tx.interestPart);
  const method = methodLabel(tx, t);
  let amountTone = 'text-ink';
  if (out) amountTone = 'text-rose-600 dark:text-rose-400';
  else if (tx.kind === 'payment') amountTone = 'text-emerald-600 dark:text-emerald-400';

  return (
    <li className="flex gap-3 py-4" data-testid="gl-history-row">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${voided ? 'bg-secondary-100 text-secondary-400 dark:bg-slate-800' : look.ring}`}>
        <Icon size={18} aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className={`min-w-0 ${voided ? 'text-secondary-400' : ''}`}>
          <p className={`font-semibold ${voided ? 'line-through' : 'text-ink'}`}>{t(`goldLoans.history.kinds.${tx.kind}`)}</p>
          <p className="mt-0.5 text-sm text-secondary-500">
            <LoanDate date={tx.txDate} />
            {method ? <span> · {method}</span> : null}
          </p>
          {tx.kind === 'payment' ? (
            <p className="mt-1 text-sm text-secondary-600 dark:text-secondary-300">
              {[
                t('goldLoans.history.interest', { amount: money(tx.interestPart) }),
                toNumber(tx.capitalisedPart) > 0 ? t('goldLoans.history.renewed', { amount: money(tx.capitalisedPart) }) : null,
                t('goldLoans.history.principal', { amount: money(tx.principalPart) }),
              ].filter(Boolean).join(' · ')}
            </p>
          ) : null}
          {tx.kind === 'renew' ? (
            <p className="mt-1 text-sm text-secondary-600">{t('goldLoans.history.added', { amount: money(tx.capitalisedPart) })}</p>
          ) : null}
          {tx.note ? <p className="mt-1 text-sm italic text-secondary-500">“{tx.note}”</p> : null}
          {voided ? (
            <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
              <Ban size={12} aria-hidden />
              {t('goldLoans.history.voided', { reason: tx.voidReason || '' })}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          <p className={`text-base font-semibold tabular-nums ${voided ? 'text-secondary-400 line-through' : amountTone}`}>
            {out ? '−' : tx.kind === 'payment' ? '+' : ''}{money(amount)}
          </p>
          {canVoid ? (
            <button type="button" className="btn-ghost min-h-[36px] gap-1.5 px-3 text-xs text-rose-600" onClick={() => onVoid(tx)} title={t('goldLoans.history.voidHint')}>
              <Ban size={14} aria-hidden />
              {t('goldLoans.history.void')}
            </button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function ItemCard({ item, canHandBack, onPrintTag, onHandBack }) {
  const { t } = useI18n();
  const money = useMoney();
  const { date: dateText } = useReportFormat();
  return (
    <li className="flex flex-col rounded-2xl border border-secondary-200/80 bg-white p-4 dark:border-slate-800/60 dark:bg-slate-900/40" data-testid="gl-item">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-ink">
            {item.description}
            {toNumber(item.pieces) > 1 ? <span className="font-normal text-secondary-500"> × {item.pieces}</span> : null}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            {item.purity ? <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{item.purity}</span> : null}
            <span className="font-mono text-secondary-500">{item.serialNo}</span>
          </p>
        </div>
        <p className="shrink-0 text-base font-semibold tabular-nums text-ink">{money(item.value)}</p>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 rounded-xl bg-secondary-50 px-3 py-2.5 text-sm dark:bg-slate-800/50">
        <div>
          <dt className="text-xs text-secondary-500">{t('goldLoans.items.grossShort')}</dt>
          <dd><WeightText grams={item.grossWeightGrams} /></dd>
        </div>
        <div>
          <dt className="text-xs text-secondary-500">{t('goldLoans.items.netShort')}</dt>
          <dd className="font-semibold"><WeightText grams={item.netWeightGrams} /></dd>
        </div>
      </dl>
      {item.note ? <p className="mt-2 text-sm italic text-secondary-500">“{item.note}”</p> : null}
      {item.photos?.length ? <div className="mt-3"><PhotoStrip photos={item.photos} /></div> : null}
      <div className="mt-3 flex flex-wrap items-center gap-2 pt-1">
        {item.returnedOn ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary-100 px-2.5 py-1 text-xs font-semibold text-secondary-700 dark:bg-slate-800 dark:text-slate-200">
            <PackageCheck size={13} aria-hidden />
            {t('goldLoans.items.returnedOn', { date: dateText(item.returnedOn) })}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
            {t('goldLoans.items.inSafe')}
          </span>
        )}
        <span className="flex-1" />
        <button type="button" className="btn-ghost min-h-[36px] gap-1.5 px-3 text-xs" onClick={onPrintTag}>
          <Tag size={14} aria-hidden />
          {t('goldLoans.items.printTag')}
        </button>
        {canHandBack ? (
          <button type="button" className="btn-ghost min-h-[36px] gap-1.5 px-3 text-xs" onClick={onHandBack}>
            <Undo2 size={14} aria-hidden />
            {t('goldLoans.items.returnEarly')}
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
  const [pickingDay, setPickingDay] = useState(false);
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
    if (!value || value === today) setPickingDay(false);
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

  const backLink = (
    <Link to="/app/gold-loans" className="btn-ghost min-h-[40px] w-fit gap-2">
      <ArrowLeft size={16} aria-hidden />
      {t('goldLoans.detail.back')}
    </Link>
  );

  if (loading && !loan) {
    return (
      <div className="space-y-5">
        {backLink}
        <div className="card"><LoadingRows rows={3} label={t('goldLoans.detail.loading')} /></div>
      </div>
    );
  }
  if (!loan) {
    return (
      <div className="space-y-4">
        {backLink}
        {error ? <Notice tone="error" title={error} /> : null}
      </div>
    );
  }

  const figures = loan.figures;
  const isActive = loan.status === 'active';
  const showMoneyButtons = canManage && isActive;
  const viewingOtherDay = Boolean(asOf && asOf !== today);
  const netGrams = totalNetWeight(loan.items);
  const initial = (loan.party?.name || '?').trim().charAt(0).toUpperCase();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {backLink}
        <div className="flex flex-wrap items-center gap-2">
          <RefreshLoans onClick={() => setReloadKey((value) => value + 1)} refreshing={loading} />
          <button type="button" className="btn-secondary min-h-[40px] gap-2" onClick={printPledge}>
            <Printer size={16} aria-hidden />
            {t('goldLoans.detail.printPledge')}
          </button>
          {loan.status === 'closed' ? (
            <button type="button" className="btn-secondary min-h-[40px] gap-2" onClick={printRelease}>
              <Printer size={16} aria-hidden />
              {t('goldLoans.detail.printRelease')}
            </button>
          ) : null}
          {canManage && loan.status !== 'void' ? (
            <button type="button" className="btn-ghost min-h-[40px] gap-2" onClick={() => setDialog('edit')}>
              <Pencil size={15} aria-hidden />
              {t('goldLoans.detail.edit')}
            </button>
          ) : null}
        </div>
      </div>

      {error ? <Notice tone="error" title={error} /> : null}

      <section className="card !p-0 overflow-hidden" data-testid="gl-loan-card">
        <div className="grid lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-5 p-5 md:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-4">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary/10 font-serif text-2xl font-semibold text-primary" aria-hidden>
                  {initial}
                </span>
                <div className="min-w-0">
                  <h2 className="truncate font-serif text-2xl font-semibold text-ink">{loan.party?.name}</h2>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-secondary-500">
                    <span className="font-mono font-semibold text-primary">{loan.loanNo}</span>
                    {loan.party?.phone ? (
                      <a href={`tel:${loan.party.phone}`} className="inline-flex items-center gap-1 hover:text-primary">
                        <Phone size={13} aria-hidden />
                        {loan.party.phone}
                      </a>
                    ) : null}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {loan.isOverdue ? <OverdueBadge /> : null}
                <LoanStatusBadge status={loan.status} />
              </div>
            </div>

            {loan.status === 'void' ? <Notice tone="warn" title={t('goldLoans.detail.voidLoan')} /> : null}

            {loan.items?.length ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 font-semibold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                  <Gem size={14} aria-hidden />
                  {netGrams > 0 ? formatTolaLal(netGrams, t) : '—'}
                </span>
                {loan.items.map((item) => (
                  <span key={item.id} className="rounded-full bg-secondary-100 px-3 py-1 text-secondary-700 dark:bg-slate-800 dark:text-slate-200">
                    {[item.description, item.purity].filter(Boolean).join(' · ')}
                  </span>
                ))}
              </div>
            ) : null}

            {figures ? (
              <div className="divide-y divide-secondary-100 dark:divide-slate-800">
                <FigureRow label={t('goldLoans.detail.lentOn', { date: dateText(loan.startDate) })} value={money(figures.lent)} />
                <FigureRow
                  label={t('goldLoans.detail.principalLeft')}
                  hint={toNumber(figures.capitalised) > 0 ? t('goldLoans.summary.capitalised', { amount: money(figures.capitalised) }) : null}
                  value={money(principalLeft(figures))}
                />
                <FigureRow
                  label={t('goldLoans.detail.interestDue', { days: toNumber(figures.days), rule: shortRate(loan, t) })}
                  hint={figures.chargedThrough && figures.asOf && figures.chargedThrough > figures.asOf
                    ? t('goldLoans.detail.chargedThrough', { date: dateText(figures.chargedThrough) })
                    : null}
                  value={money(figures.interestDue)}
                />
                {toNumber(figures.interestPrepaid) > 0 ? (
                  <p className="py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">{t('goldLoans.detail.interestPrepaid', { amount: money(figures.interestPrepaid) })}</p>
                ) : null}
                <FigureRow
                  label={t('goldLoans.detail.dueDate')}
                  value={loan.dueDate ? <LoanDate date={loan.dueDate} className={loan.isOverdue ? 'text-rose-600' : ''} /> : t('goldLoans.detail.noDueDate')}
                />
                {loan.closedOn ? <FigureRow label={t('goldLoans.detail.closedOn', { date: dateText(loan.closedOn) })} value="" /> : null}
              </div>
            ) : null}
          </div>

          <aside className="flex flex-col gap-4 border-t border-secondary-100 bg-primary/[0.04] p-5 md:p-7 lg:border-l lg:border-t-0 dark:border-slate-800">
            {figures ? (
              <div>
                <p className="text-sm font-semibold text-secondary-600">
                  {viewingOtherDay ? t('goldLoans.detail.toCloseOn', { date: dateText(asOf) }) : t('goldLoans.detail.toClose')}
                </p>
                <p className="mt-1 font-serif text-3xl font-semibold tabular-nums text-primary md:text-4xl">{money(figures.totalDue)}</p>
                <p className="mt-1 text-sm text-secondary-500">
                  {t('goldLoans.detail.closeBreakdown', { principal: money(principalLeft(figures)), interest: money(figures.interestDue) })}
                </p>
              </div>
            ) : null}

            {showMoneyButtons ? (
              <div className="space-y-2" data-testid="gl-money-actions">
                <button type="button" className="btn-primary min-h-[48px] w-full gap-2 text-base" onClick={() => setDialog('payment')}>
                  <HandCoins size={18} aria-hidden />
                  {t('goldLoans.detail.takePayment')}
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className="btn-secondary min-h-[44px] gap-2 bg-white px-3 dark:bg-slate-800" onClick={() => setDialog('topUp')}>
                    <CirclePlus size={16} aria-hidden />
                    {t('goldLoans.detail.topUp')}
                  </button>
                  <button type="button" className="btn-secondary min-h-[44px] gap-2 bg-white px-3 dark:bg-slate-800" onClick={() => setDialog('renew')}>
                    <RotateCcw size={16} aria-hidden />
                    {t('goldLoans.detail.renew')}
                  </button>
                </div>
                <button type="button" className="btn-ghost min-h-[44px] w-full gap-2 bg-white dark:bg-slate-900" onClick={() => setDialog('close')}>
                  <Undo2 size={16} aria-hidden />
                  {t('goldLoans.detail.close')}
                </button>
              </div>
            ) : null}
            {!canManage && isActive ? <p className="rounded-xl bg-white/70 px-3 py-2 text-sm text-secondary-600 dark:bg-slate-900/60">{t('goldLoans.detail.viewOnly')}</p> : null}

            {figures ? (
              <div className="mt-auto border-t border-secondary-200/70 pt-3 text-sm dark:border-slate-800">
                {viewingOtherDay || pickingDay ? (
                  <div className="space-y-2">
                    <label className="label" htmlFor="gl-as-of">{t('goldLoans.detail.figuresOn')}</label>
                    <FlexibleDateInput id="gl-as-of" value={asOf || today} onChange={(event) => setAsOf(event.target.value)} />
                    <button type="button" className="text-sm font-semibold text-primary hover:underline" onClick={() => setAsOf('')}>
                      {t('goldLoans.detail.backToToday')}
                    </button>
                  </div>
                ) : (
                  <button type="button" className="inline-flex min-h-[36px] items-center gap-2 font-semibold text-primary hover:underline" onClick={() => setPickingDay(true)}>
                    <CalendarDays size={16} aria-hidden />
                    {t('goldLoans.detail.otherDay')}
                  </button>
                )}
              </div>
            ) : null}
          </aside>
        </div>
      </section>

      <section className="card space-y-4 !p-5 md:!p-7">
        <SectionTitle icon={Gem} title={t('goldLoans.items.title')} />
        <ul className="grid gap-3 md:grid-cols-2">
          {(loan.items || []).map((item) => (
            <ItemCard
              key={item.id}
              item={item}
              canHandBack={canManage && isActive && !item.returnedOn}
              onPrintTag={() => setTagItem({ ...item, printedAt: Date.now() })}
              onHandBack={() => setReturnTarget(item)}
            />
          ))}
        </ul>
      </section>

      <section className="card space-y-1 !p-5 md:!p-7">
        <SectionTitle icon={History} title={t('goldLoans.history.title')} />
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
          <p className="py-4 text-sm text-secondary-500">{t('goldLoans.history.empty')}</p>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card space-y-3 !p-5 md:!p-7">
          <SectionTitle icon={FileText} title={t('goldLoans.detail.rules')} hint={rulesText(loan, t)} />
          {figures || loan.termMonths ? (
            <div className="divide-y divide-secondary-100 rounded-xl border border-secondary-100 px-3 dark:divide-slate-800 dark:border-slate-800">
              {loan.termMonths ? <FigureRow label={t('goldLoans.detail.term')} value={t('goldLoans.rules.term', { months: loan.termMonths })} /> : null}
              <FigureRow label={t('goldLoans.detail.totalValue')} value={money(loan.totalValue)} />
              {figures ? (
                <>
                  <FigureRow label={t('goldLoans.detail.interestPaid')} value={money(figures.interestPaid)} />
                  {toNumber(figures.interestWaived) > 0 ? <FigureRow label={t('goldLoans.detail.interestWaived')} value={money(figures.interestWaived)} /> : null}
                  <FigureRow label={t('goldLoans.detail.principalRepaid')} value={money(figures.principalRepaid)} />
                </>
              ) : null}
            </div>
          ) : null}
          {loan.note ? <p className="text-sm"><span className="text-secondary-500">{t('goldLoans.detail.note')}: </span>{loan.note}</p> : null}
        </section>
        {partyId ? <KycCard partyId={partyId} kyc={kyc} onSaved={setKyc} className="card !p-5 md:!p-7" /> : null}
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
