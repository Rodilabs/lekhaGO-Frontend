import { choiceLabel, creatorName, signedMoney } from '../../lib/finance/openingCash';

function stop(event) {
  event.stopPropagation();
}

/**
 * The Cash in Hand card's figures once an opening cash choice is in play:
 * what was left, each choice and the cash it left, then money in, money out
 * and closing. Only shown when there is a choice; otherwise the card keeps its
 * usual opening, in and out row.
 */
export default function CashChoicesBreakdown({
  account,
  adjustments = [],
  isRange,
  rangeStart,
  canManage,
  onRemove,
  money,
  formatDate,
  t,
}) {
  const leftLabel = isRange
    ? t('openingCash.leftFromBefore', { date: formatDate(rangeStart) })
    : t('openingCash.leftFromYesterday');

  return (
    <dl className="mt-3 space-y-1.5 text-xs" data-testid="cash-choices">
      <Row label={leftLabel} value={money(account.carriedForward)} />

      {adjustments.map((adjustment) => {
        const effect = Number(adjustment.effect) || 0;
        const by = creatorName(adjustment.createdBy);
        return (
          <div key={adjustment.id} className="rounded-xl bg-primary/5 px-2 py-1.5 dark:bg-primary/10">
            <div className="flex items-baseline justify-between gap-2">
              <dt className="min-w-0 font-medium text-ink dark:text-slate-200">
                {isRange ? <span className="mr-1 text-secondary-500">{formatDate(adjustment.date)} ·</span> : null}
                {choiceLabel(adjustment, t, money)}
              </dt>
              <dd className="flex shrink-0 items-baseline gap-1.5">
                <span
                  className={`text-[10px] ${
                    effect > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : effect < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-secondary-400'
                  }`}
                >
                  {signedMoney(effect, money)}
                </span>
                <span className="font-semibold text-ink dark:text-slate-100">{money(adjustment.balanceAfter)}</span>
              </dd>
            </div>
            {adjustment.note || by || canManage ? (
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-secondary-500 dark:text-secondary-400">
                {adjustment.note ? <span className="break-words">{adjustment.note}</span> : null}
                {by ? <span>{t('openingCash.savedBy', { name: by })}</span> : null}
                {canManage ? (
                  <button
                    type="button"
                    className="font-semibold text-rose-600 hover:underline print:hidden dark:text-rose-400"
                    onClick={(event) => { stop(event); onRemove?.(adjustment); }}
                    onKeyDown={stop}
                  >
                    {t('openingCash.remove')}
                  </button>
                ) : null}
              </p>
            ) : null}
          </div>
        );
      })}

      <Row label={t('openingCash.moneyIn')} value={money(account.in)} tone="text-emerald-600 dark:text-emerald-400" />
      <Row label={t('openingCash.moneyOut')} value={money(account.out)} tone="text-rose-600 dark:text-rose-400" />
      <div className="border-t border-secondary-200/70 pt-1.5 dark:border-slate-800/60">
        <Row label={t('openingCash.closing')} value={money(account.closing)} strong />
      </div>
    </dl>
  );
}

function Row({ label, value, tone = 'text-ink dark:text-slate-200', strong = false }) {
  return (
    <div className="flex items-baseline justify-between gap-2 px-2">
      <dt className="text-secondary-500 dark:text-secondary-400">{label}</dt>
      <dd className={`${strong ? 'font-bold' : 'font-semibold'} ${tone}`}>{value}</dd>
    </div>
  );
}
