import DateDisplay from "../../components/form/DateDisplay.jsx";
import { adISOToBsParts, isValidAdISODate } from "../../lib/dates/nepaliDate";
import dayjs from "../../lib/dates/datetime";

/**
 * A statement date in both calendars, e.g. "2025/07/16 (BS 2082-04-01)".
 * Used by the printed sheet, where a hover tooltip cannot exist — both
 * calendars must be written on the paper itself.
 */
function formatStatementDateBoth(value) {
  if (!value) return "-";
  const parsedAd = dayjs(value);
  if (!parsedAd.isValid()) return String(value);
  const adISO = parsedAd.format("YYYY-MM-DD");
  const adText = parsedAd.format("DD/MM/YYYY");
  let bsText = "";
  if (isValidAdISODate(adISO)) {
    const bs = adISOToBsParts(adISO);
    if (bs) bsText = `BS ${bs.year}-${String(bs.month).padStart(2, "0")}-${String(bs.day).padStart(2, "0")}`;
  }
  return { ad: adText, bs: bsText };
}
import {
  balanceSideSign,
  formatSidedBalance,
  normalizeBalanceSide,
} from "../../lib/money/ledger";

const STATEMENT_COL_SPAN = 6;

function paymentLabelOf(row) {
  const label = String(row?.paymentDisplay?.label || "").trim();
  return !label || label === "-" ? "" : label;
}

function cleanDisplayText(value) {
  const text = String(value ?? "").trim();
  if (!text || text === "-" || text === "—" || text === "--") return "";
  return text;
}

export function StatementParticulars({ row, showParty, hideType = false }) {
  const paymentLabel = paymentLabelOf(row);
  const meta = [hideType ? null : row.typeMeta?.label, paymentLabel]
    .filter(Boolean)
    .join(" · ");
  const referenceText = cleanDisplayText(row.referenceDisplay);
  const partyText = showParty ? cleanDisplayText(row.partyDisplay) : "";
  const isPaymentRow = row?.type === "payment_in" || row?.type === "payment_out";

  if (!referenceText && !partyText && !meta) {
    // Payment In/Out often have no invoice reference. A lone "-" reads like
    // missing data, so render nothing instead. Sales/purchases keep the
    // existing placeholder.
    if (isPaymentRow) return null;
    return (
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium leading-snug text-ink">-</p>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-0.5">
      {referenceText ? (
        <p className="font-medium leading-snug text-ink">{referenceText}</p>
      ) : null}
      {partyText ? (
        <p className="text-[11px] leading-snug text-secondary-500">
          {partyText}
        </p>
      ) : null}
      {meta ? (
        <p className="text-[11px] leading-snug text-secondary-500">{meta}</p>
      ) : null}
    </div>
  );
}

/**
 * Amount with its Dr / Cr side, e.g. "Rs 1,20,000.00 Dr". On paper there is
 * no tooltip, so the amount must never be cut to "...": the side drops to its
 * own line when the column is too narrow, and a very long number wraps.
 */
function PrintAmount({ text, side, className = "" }) {
  return (
    <span
      className={`party-statement-print-amount block w-full text-right tabular-nums ${className}`}
    >
      <span className="party-statement-print-number">{text}</span>
      {side ? (
        <>
          {" "}
          <span className="party-statement-print-side">{side}</span>
        </>
      ) : null}
    </span>
  );
}

function StatementMoney({
  value,
  formatMoney,
  className = "",
  side = "",
  printMode = false,
}) {
  const amount = Number(value || 0);
  if (amount !== 0 && printMode) {
    return (
      <PrintAmount
        text={formatMoney(Math.abs(amount))}
        side={side}
        className={className}
      />
    );
  }
  if (amount !== 0) {
    // Numbers stay on one line, right-clipped inside their own cell
    // so Debit / Credit / Balance never overlap each other.
    return (
      <span
        className={`block w-full max-w-full truncate whitespace-nowrap text-right tabular-nums ${className}`}
        title={formatMoney(amount)}
      >
        {formatMoney(amount)}
      </span>
    );
  }
  // Empty slot: plain "-" centered in the middle of the Debit / Credit cell,
  // so it sits under the header instead of hugging the right edge
  // where the numbers end.
  return (
    <span className={`block w-full text-center tabular-nums ${className}`}>
      -
    </span>
  );
}

/**
 * Running balance across every party (balance + balanceSide), e.g.
 * "Rs 2,000.00 Cr". One balance per row only.
 */
function StatementBalance({ row, formatMoney, printMode = false }) {
  const text = formatSidedBalance(row.balance, row.balanceSide, formatMoney);
  if (!text) return null;
  if (printMode) {
    return (
      <PrintAmount
        text={formatMoney(Math.abs(Number(row.balance)))}
        side={normalizeBalanceSide(row.balanceSide)}
      />
    );
  }
  return (
    <span
      className="block w-full max-w-full truncate whitespace-nowrap text-right tabular-nums"
      title={text}
    >
      {text}
    </span>
  );
}

/**
 * Bottom row of the statement table: totals over every row matching the
 * filters (from the API), not only the rows on this page.
 */
function StatementTotalsRow({
  t,
  totals,
  formatMoney,
  getBalanceToneClass,
  printMode = false,
}) {
  if (!totals) return null;
  return (
    <tfoot>
      <tr
        className="border-t-2 border-secondary-200 font-semibold text-ink"
        data-testid="ledger-totals-row"
      >
        <td className="py-2 pr-2" colSpan={STATEMENT_COL_SPAN - 3}>
          {t("common.total")}
        </td>
        <td className="party-statement-col-money py-2 pl-2 text-right text-rose-700">
          <StatementMoney
            value={totals.debit}
            formatMoney={formatMoney}
            side="Dr"
            printMode={printMode}
          />
        </td>
        <td className="party-statement-col-money py-2 pl-2 text-right text-emerald-700">
          <StatementMoney
            value={totals.credit}
            formatMoney={formatMoney}
            side="Cr"
            printMode={printMode}
          />
        </td>
        <td
          className={`party-statement-col-money py-2 pl-2 text-right ${getBalanceToneClass(balanceSideSign(totals.balanceSide))}`}
        >
          {printMode ? (
            totals.balance === null || totals.balance === undefined ? null : (
              <PrintAmount
                text={formatMoney(Math.abs(Number(totals.balance)))}
                side={normalizeBalanceSide(totals.balanceSide)}
              />
            )
          ) : (
            <span className="block w-full max-w-full truncate whitespace-nowrap text-right tabular-nums">
              {formatSidedBalance(totals.balance, totals.balanceSide, formatMoney)}
            </span>
          )}
        </td>
      </tr>
    </tfoot>
  );
}

function StatementTableHead({
  t,
  showSort,
  onToggleSort,
  SortIcon,
  compact = false,
}) {
  return (
    <thead
      className={`${compact ? "text-[10px]" : "text-xs"} uppercase tracking-wide text-ink`}
    >
      <tr className="border-b border-secondary-200">
        <th className="party-statement-col-date py-2 pr-2 text-left">
          {showSort ? (
            <button
              type="button"
              onClick={onToggleSort}
              className="inline-flex items-center gap-1 font-semibold hover:text-secondary-700 dark:hover:text-secondary-300"
            >
              {t("common.date")}
              {SortIcon}
            </button>
          ) : (
            t("common.date")
          )}
        </th>
        <th className="party-statement-col-details py-2 pr-2 text-left">
          {t("ledger.transaction")}
        </th>
        <th className="party-statement-col-note py-2 px-2 text-left">
          {t("ledger.note")}
        </th>
        <th className="party-statement-col-money py-2 pl-2 text-right">
          {t("ledger.debit")}
        </th>
        <th className="party-statement-col-money py-2 pl-2 text-right">
          {t("ledger.credit")}
        </th>
        <th className="party-statement-col-money py-2 pl-2 text-right">
          {t("ledger.balance")}
        </th>
      </tr>
    </thead>
  );
}

function StatementTableRow({
  row,
  showParty,
  formatMoney,
  getBalanceToneClass,
  interactive = false,
  printMode = false,
}) {
  const isPaymentRow = row?.type === "payment_in" || row?.type === "payment_out";
  return (
    <tr
      className={`align-top ${interactive ? "transition-colors hover:bg-mist/50 dark:hover:bg-slate-800/20" : ""}`}
    >
      <td className="party-statement-col-date whitespace-nowrap py-2 pr-2">
        {printMode ? (
          (() => {
            const parts = formatStatementDateBoth(row.date);
            return (
              <span className="flex flex-col items-start leading-tight">
                <span className="text-[11px]">{parts.ad}</span>
                {parts.bs ? (
                  <span className="text-[10px] text-secondary-500">
                    {parts.bs}
                  </span>
                ) : null}
              </span>
            );
          })()
        ) : (
          <DateDisplay date={row.date} format="DD/MM/YYYY" />
        )}
      </td>
      <td className="party-statement-col-details py-2 pr-2">
        <StatementParticulars row={row} showParty={showParty} />
      </td>
      <td className="party-statement-col-note py-2 px-2 text-left text-secondary-600">
        {row.noteDisplay ? (
          <p className="whitespace-pre-wrap break-words leading-snug">
            {row.noteDisplay}
          </p>
        ) : isPaymentRow ? null : (
          <span className="inline-block text-left text-secondary-300">-</span>
        )}
      </td>
      <td className="party-statement-col-money py-2 pl-2 text-right text-rose-700">
        <StatementMoney
          value={row.debit}
          formatMoney={formatMoney}
          side="Dr"
          printMode={printMode}
        />
      </td>
      <td className="party-statement-col-money py-2 pl-2 text-right text-emerald-700">
        <StatementMoney
          value={row.credit}
          formatMoney={formatMoney}
          side="Cr"
          printMode={printMode}
        />
      </td>
      <td
        className={`party-statement-col-money py-2 pl-2 text-right ${getBalanceToneClass(balanceSideSign(row.balanceSide))}`}
      >
        <StatementBalance
          row={row}
          formatMoney={formatMoney}
          printMode={printMode}
        />
      </td>
    </tr>
  );
}

/**
 * "Opening balance b/f" line from the API's stats.openingBalance. The caller
 * decides where it goes: top of the first page when sorted oldest first,
 * bottom of the last page when sorted newest first.
 */
function StatementOpeningRow({
  t,
  openingLine,
  formatMoney,
  getBalanceToneClass,
  printMode = false,
}) {
  if (!openingLine) return null;
  const text = formatSidedBalance(
    openingLine.balance,
    openingLine.balanceSide,
    formatMoney,
  );
  return (
    <tr
      className="align-top bg-mist/40 font-medium text-ink"
      data-testid="ledger-opening-row"
    >
      <td className="party-statement-col-date py-2 pr-2" />
      <td className="party-statement-col-details py-2 pr-2" colSpan={2}>
        {t("ledger.openingBalanceBf")}
      </td>
      <td className="party-statement-col-money py-2 pl-2" />
      <td className="party-statement-col-money py-2 pl-2" />
      <td
        className={`party-statement-col-money py-2 pl-2 text-right ${getBalanceToneClass(balanceSideSign(openingLine.balanceSide))}`}
      >
        {printMode ? (
          <PrintAmount
            text={formatMoney(Math.abs(Number(openingLine.balance)))}
            side={normalizeBalanceSide(openingLine.balanceSide)}
          />
        ) : (
          <span
            className="block w-full max-w-full truncate whitespace-nowrap text-right tabular-nums"
            title={text}
          >
            {text}
          </span>
        )}
      </td>
    </tr>
  );
}

export function PartyStatementPrintSheet({
  t,
  logoSrc,
  biz,
  selectedPartyLabel,
  timeSpanLabel,
  timeSpanLabelPrint,
  balanceLabel,
  balanceToneClass,
  ledgerSummary,
  formatMoney,
  statementRows,
  showParty,
  getBalanceToneClass,
  totals = null,
  openingLine = null,
  partySplitCards = [],
}) {
  const openingRow = openingLine ? (
    <StatementOpeningRow
      t={t}
      openingLine={openingLine}
      formatMoney={formatMoney}
      getBalanceToneClass={getBalanceToneClass}
      printMode
    />
  ) : null;
  return (
    <div className="hidden print:block">
      <div className="party-statement-sheet overflow-hidden rounded-2xl border border-secondary-200 bg-white">
        <div className="h-1.5 w-full bg-primary" />
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-secondary-200 px-4 py-4 sm:px-5">
          <div className="flex min-w-0 items-start gap-3">
            {logoSrc ? (
              <img
                src={logoSrc}
                alt="Logo"
                className="h-12 w-12 shrink-0 rounded-lg border border-secondary-200 bg-white object-contain p-1"
              />
            ) : null}
            <div className="min-w-0">
              <h1
                className={`font-serif font-bold leading-tight text-ink ${logoSrc ? "text-xl" : "text-2xl"}`}
              >
                {biz?.companyName || "PasalManager"}
              </h1>
              {biz?.address || biz?.phone || biz?.email || biz?.panVat ? (
                <div className="mt-1 space-y-0.5">
                  {biz?.address ? (
                    <p className="whitespace-pre-wrap text-[11px] leading-snug text-secondary-500">
                      {biz.address}
                    </p>
                  ) : null}
                  {biz?.phone || biz?.email ? (
                    <p className="text-[11px] text-secondary-500">
                      {[biz.phone, biz.email].filter(Boolean).join("  ·  ")}
                    </p>
                  ) : null}
                  {biz?.panVat ? (
                    <p className="text-[11px] font-semibold text-secondary-700">
                      PAN / VAT No: {biz.panVat}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
          <div className="min-w-[10rem] text-right">
            <p className="text-[10px] font-bold uppercase tracking-widest text-primary-600">
              {t("ledger.statementTitle")}
            </p>
            <p className="mt-1 text-sm font-semibold text-ink">
              {selectedPartyLabel}
            </p>
            <p className="mt-1 text-[11px] text-secondary-500">
              {timeSpanLabelPrint || timeSpanLabel}
            </p>
            <p
              className="mt-1.5 text-[11px] text-secondary-400"
              data-printed-at
            />
          </div>
        </div>
        <div className="px-4 py-3 sm:px-5">
          <table className="party-statement-table w-full text-[11px] text-ink-light">
            <StatementTableHead t={t} compact />
            <tbody className="divide-y divide-slate-100">
              {openingLine?.position === "top" ? openingRow : null}
              {statementRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={STATEMENT_COL_SPAN}
                    className="py-4 text-center text-secondary-400"
                  >
                    {t("ledger.noTransactions")}
                  </td>
                </tr>
              ) : (
                statementRows.map((row) => (
                  <StatementTableRow
                    key={`print-${row.type}-${row.id}`}
                    row={row}
                    showParty={showParty}
                    formatMoney={formatMoney}
                    getBalanceToneClass={getBalanceToneClass}
                    printMode
                  />
                ))
              )}
              {openingLine?.position === "bottom" ? openingRow : null}
            </tbody>
            {statementRows.length > 0 ? (
              <StatementTotalsRow
                t={t}
                totals={totals}
                formatMoney={formatMoney}
                getBalanceToneClass={getBalanceToneClass}
                printMode
              />
            ) : null}
          </table>
        </div>
        <div className="border-t border-secondary-200 bg-mist px-4 py-3 sm:px-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-400">
                {balanceLabel}
              </p>
              <p
                className={`mt-1 text-sm font-semibold tabular-nums [overflow-wrap:anywhere] ${balanceToneClass}`}
              >
                {formatSidedBalance(
                  ledgerSummary.currentBalance,
                  ledgerSummary.currentBalanceSide,
                  formatMoney,
                ) || "-"}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-400">
                {t("ledger.totalDebit")}
              </p>
              <p className="mt-1 text-sm font-semibold tabular-nums [overflow-wrap:anywhere] text-ink">
                {ledgerSummary.totalDebit === null ||
                ledgerSummary.totalDebit === undefined
                  ? "-"
                  : `${formatMoney(ledgerSummary.totalDebit)} Dr`}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-400">
                {t("ledger.totalCredit")}
              </p>
              <p className="mt-1 text-sm font-semibold tabular-nums [overflow-wrap:anywhere] text-ink">
                {ledgerSummary.totalCredit === null ||
                ledgerSummary.totalCredit === undefined
                  ? "-"
                  : `${formatMoney(ledgerSummary.totalCredit)} Cr`}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-400">
                {t("ledger.totalEntries")}
              </p>
              <p className="mt-1 text-sm font-semibold text-ink">
                {ledgerSummary.entries ?? "-"}
              </p>
            </div>
            {partySplitCards.map((card) => (
              <div key={card.key} data-testid={`print-${card.key}`}>
                <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-400">
                  {card.label}
                </p>
                <p className="mt-1 text-sm font-semibold tabular-nums text-ink [overflow-wrap:anywhere]">
                  {card.value}
                </p>
                {card.hint ? (
                  <p className="text-[10px] text-secondary-500">{card.hint}</p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between border-t border-secondary-200 bg-mist px-4 py-3 sm:px-5">
          <p className="text-[11px] text-secondary-400">
            {t("ledger.totalEntries")}: {ledgerSummary.entries ?? "-"}
          </p>
          <p className="text-[11px] text-secondary-400">
            {t("ledger.printedOn")} <span data-printed-date />
          </p>
        </div>
      </div>
    </div>
  );
}

function StatementMobileCard({
  row,
  showParty,
  t,
  formatMoney,
  getBalanceToneClass,
}) {
  return (
    <article className="space-y-2 py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold text-ink">
          <DateDisplay date={row.date} format="DD/MM/YYYY" />
        </p>
        <span
          className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${row.typeMeta.className}`}
        >
          {row.typeMeta.label}
        </span>
      </div>
      <StatementParticulars row={row} showParty={showParty} hideType />
      {row.noteDisplay ? (
        <p className="whitespace-pre-wrap break-words text-sm text-secondary-600">
          <span className="font-semibold text-secondary-400">
            {t("ledger.note")}:{" "}
          </span>
          {row.noteDisplay}
        </p>
      ) : null}
      <dl className="grid grid-cols-3 gap-2 text-[11px]">
        <div className="min-w-0">
          <dt className="text-secondary-400">{t("ledger.debit")}</dt>
          <dd className="mt-0.5 font-semibold text-rose-700">
            <StatementMoney value={row.debit} formatMoney={formatMoney} />
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-secondary-400">{t("ledger.credit")}</dt>
          <dd className="mt-0.5 font-semibold text-emerald-700">
            <StatementMoney value={row.credit} formatMoney={formatMoney} />
          </dd>
        </div>
        <div className="min-w-0 text-right">
          <dt className="text-secondary-400">{t("ledger.balance")}</dt>
          <dd
            className={`mt-0.5 font-semibold ${getBalanceToneClass(balanceSideSign(row.balanceSide))}`}
          >
            <StatementBalance row={row} formatMoney={formatMoney} />
          </dd>
        </div>
      </dl>
    </article>
  );
}

export function PartyStatementEntries({
  t,
  statementRows,
  showParty,
  formatMoney,
  getBalanceToneClass,
  isBusy,
  onToggleSort,
  SortIcon,
  totals = null,
  openingLine = null,
}) {
  const showTotals = Boolean(totals) && statementRows.length > 0;
  const openingRow = openingLine ? (
    <StatementOpeningRow
      t={t}
      openingLine={openingLine}
      formatMoney={formatMoney}
      getBalanceToneClass={getBalanceToneClass}
    />
  ) : null;
  const openingMobile = openingLine ? (
    <div
      className="flex items-start justify-between gap-3 py-3"
      data-testid="ledger-opening-mobile"
    >
      <p className="text-sm font-semibold text-ink">
        {t("ledger.openingBalanceBf")}
      </p>
      <p
        className={`whitespace-nowrap text-sm font-semibold tabular-nums ${getBalanceToneClass(balanceSideSign(openingLine.balanceSide))}`}
      >
        {formatSidedBalance(
          openingLine.balance,
          openingLine.balanceSide,
          formatMoney,
        )}
      </p>
    </div>
  ) : null;
  const empty = (
    <p className="py-6 text-center text-sm text-secondary-400">
      {isBusy ? t("common.loading") : t("ledger.noTransactions")}
    </p>
  );

  return (
    <>
      <div className="mb-1 flex justify-end md:hidden">
        <button
          type="button"
          onClick={onToggleSort}
          className="inline-flex min-h-[40px] items-center gap-1 text-xs font-semibold text-ink"
        >
          {t("common.date")}
          {SortIcon}
        </button>
      </div>
      <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
        {openingLine?.position === "top" ? openingMobile : null}
        {statementRows.length === 0
          ? empty
          : statementRows.map((row) => (
              <StatementMobileCard
                key={`${row.type}-${row.id}`}
                row={row}
                showParty={showParty}
                t={t}
                formatMoney={formatMoney}
                getBalanceToneClass={getBalanceToneClass}
              />
            ))}
        {openingLine?.position === "bottom" ? openingMobile : null}
        {showTotals ? (
          <div className="py-3" data-testid="ledger-totals-mobile">
            <p className="text-sm font-semibold text-ink">
              {t("common.total")}
            </p>
            <dl className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
              <div className="min-w-0">
                <dt className="text-secondary-400">{t("ledger.debit")}</dt>
                <dd className="mt-0.5 font-semibold text-rose-700">
                  <StatementMoney value={totals.debit} formatMoney={formatMoney} />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-secondary-400">{t("ledger.credit")}</dt>
                <dd className="mt-0.5 font-semibold text-emerald-700">
                  <StatementMoney value={totals.credit} formatMoney={formatMoney} />
                </dd>
              </div>
              <div className="min-w-0 text-right">
                <dt className="text-secondary-400">{t("ledger.balance")}</dt>
                <dd
                  className={`mt-0.5 font-semibold ${getBalanceToneClass(balanceSideSign(totals.balanceSide))}`}
                >
                  <span className="inline-block whitespace-nowrap tabular-nums">
                    {formatSidedBalance(
                      totals.balance,
                      totals.balanceSide,
                      formatMoney,
                    )}
                  </span>
                </dd>
              </div>
            </dl>
          </div>
        ) : null}
      </div>

      <div className="hidden overflow-x-auto md:block">
        <table className="party-statement-table w-full min-w-[42rem] text-sm">
          <StatementTableHead
            t={t}
            showSort
            onToggleSort={onToggleSort}
            SortIcon={SortIcon}
          />
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {openingLine?.position === "top" ? openingRow : null}
            {statementRows.length === 0 ? (
              <tr>
                <td
                  colSpan={STATEMENT_COL_SPAN}
                  className="py-4 text-center text-secondary-400"
                >
                  {isBusy ? t("common.loading") : t("ledger.noTransactions")}
                </td>
              </tr>
            ) : (
              statementRows.map((row) => (
                <StatementTableRow
                  key={`${row.type}-${row.id}`}
                  row={row}
                  showParty={showParty}
                  formatMoney={formatMoney}
                  getBalanceToneClass={getBalanceToneClass}
                  interactive
                />
              ))
            )}
            {openingLine?.position === "bottom" ? openingRow : null}
          </tbody>
          {showTotals ? (
            <StatementTotalsRow
              t={t}
              totals={totals}
              formatMoney={formatMoney}
              getBalanceToneClass={getBalanceToneClass}
            />
          ) : null}
        </table>
      </div>
    </>
  );
}
