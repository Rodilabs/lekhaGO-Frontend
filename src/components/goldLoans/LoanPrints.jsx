import { forwardRef, useCallback, useRef } from 'react';
import InvoiceHeader from '@/components/layout/InvoiceHeader';
import dayjs from '@/lib/dates/datetime';
import { useI18n } from '@/lib/i18n.jsx';
import { useBusinessSettings } from '@/lib/business/businessSettings';
import { formatMoney } from '@/lib/money/formatting';
import { printElement } from '@/lib/print/print';
import { barcodeSvg } from '@/lib/inventory/barcodeSvg';
import {
  bsDate,
  formatGrams,
  formatTolaLal,
  principalLeft,
  toNumber,
} from '@/lib/goldLoans/format';
import { rulesText } from './LoanBits';

/** "2083-08-10 BS · 25 Nov 2026" */
export function printDate(iso) {
  if (!iso) return '—';
  const day = String(iso).slice(0, 10);
  const ad = dayjs(day);
  const adText = ad.isValid() ? ad.format('D MMM YYYY') : day;
  const bs = bsDate(day);
  return bs && bs !== day ? `${bs} BS · ${adText}` : adText;
}

function weightText(grams, t) {
  if (!(toNumber(grams) > 0)) return '—';
  return `${formatGrams(grams)} (${formatTolaLal(grams, t)})`;
}

function kycText(kyc, t) {
  if (!kyc?.idNumber && !kyc?.idType) return '';
  const type = kyc.idType ? t(`goldLoans.kyc.idTypes.${kyc.idType}`) : '';
  return [type, kyc.idNumber, kyc.issuedPlace].filter(Boolean).join(' · ');
}

/** Print one of the hidden receipts below. */
export function useLoanPrint() {
  const ref = useRef(null);
  const print = useCallback(() => {
    printElement(ref.current, {
      prepareClone: (clone) => {
        clone.style.minWidth = 'initial';
        clone.style.width = '100%';
      },
    });
  }, []);
  return [ref, print];
}

function Sheet({ title, loan, date, children }, ref) {
  const { settings } = useBusinessSettings();
  return (
    <div ref={ref} className="bg-white p-6 text-sm text-black">
      <div className="border-b-2 border-black pb-4">
        <InvoiceHeader biz={settings || {}} invoiceType={title} invoiceNo={loan?.loanNo || ''} date={printDate(date)} />
      </div>
      {children}
    </div>
  );
}
const PrintSheet = forwardRef(Sheet);

function ClientBlock({ loan, kyc }) {
  const { t } = useI18n();
  const party = loan?.party || {};
  const idLine = kycText(kyc, t);
  return (
    <div className="grid grid-cols-2 gap-6 border-b border-slate-300 py-4">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-700">{t('goldLoans.print.client')}</p>
        <p className="mt-1 font-semibold">{party.name || '—'}</p>
        {party.phone ? <p>{party.phone}</p> : null}
        {party.address ? <p>{party.address}</p> : null}
        {idLine ? <p className="mt-1">{t('goldLoans.print.idRecord')}: {idLine}</p> : null}
        {kyc?.fatherName ? <p>{t('goldLoans.kyc.fatherName')}: {kyc.fatherName}</p> : null}
      </div>
      <div className="text-right">
        <p className="text-[10px] font-bold uppercase tracking-wider text-secondary-700">{t('goldLoans.print.loanNo')}</p>
        <p className="mt-1 font-mono text-base font-bold">{loan?.loanNo}</p>
      </div>
    </div>
  );
}

function ItemsTable({ items = [], showValue = true }) {
  const { t } = useI18n();
  const money = (value) => formatMoney(t, value);
  return (
    <table className="mt-4 w-full text-xs">
      <thead>
        <tr className="border-b border-black text-left">
          <th className="py-1.5 pr-2">{t('goldLoans.print.serial')}</th>
          <th className="py-1.5 pr-2">{t('goldLoans.print.description')}</th>
          <th className="py-1.5 pr-2">{t('goldLoans.print.purity')}</th>
          <th className="py-1.5 pr-2 text-right">{t('goldLoans.print.gross')}</th>
          <th className="py-1.5 pr-2 text-right">{t('goldLoans.print.net')}</th>
          {showValue ? <th className="py-1.5 text-right">{t('goldLoans.print.value')}</th> : null}
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id || item.serialNo} className="border-b border-slate-200 align-top">
            <td className="py-1.5 pr-2 font-mono">{item.serialNo}</td>
            <td className="py-1.5 pr-2">
              {item.description}
              {toNumber(item.pieces) > 1 ? ` × ${item.pieces}` : ''}
            </td>
            <td className="py-1.5 pr-2">{item.purity || '—'}</td>
            <td className="py-1.5 pr-2 text-right">{weightText(item.grossWeightGrams, t)}</td>
            <td className="py-1.5 pr-2 text-right">{weightText(item.netWeightGrams, t)}</td>
            {showValue ? <td className="py-1.5 text-right">{money(item.value)}</td> : null}
          </tr>
        ))}
      </tbody>
      {showValue ? (
        <tfoot>
          <tr>
            <td colSpan={5} className="py-1.5 text-right font-bold">{t('goldLoans.print.total')}</td>
            <td className="py-1.5 text-right font-bold">
              {money(items.reduce((sum, item) => sum + toNumber(item.value), 0))}
            </td>
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
}

function Signatures() {
  const { t } = useI18n();
  return (
    <div className="mt-12 grid grid-cols-2 gap-12 text-xs">
      <div className="border-t border-black pt-1 text-center">{t('goldLoans.print.clientSignature')}</div>
      <div className="border-t border-black pt-1 text-center">{t('goldLoans.print.shopSignature')}</div>
    </div>
  );
}

function Line({ label, value, strong = false }) {
  return (
    <div className="flex justify-between gap-4 py-0.5">
      <span>{label}</span>
      <span className={strong ? 'font-bold' : 'font-semibold'}>{value}</span>
    </div>
  );
}

export const PledgeReceipt = forwardRef(function PledgeReceipt({ loan, kyc }, ref) {
  const { t } = useI18n();
  const money = (value) => formatMoney(t, value);
  if (!loan) return null;
  return (
    <PrintSheet ref={ref} title={t('goldLoans.print.pledgeTitle')} loan={loan} date={loan.startDate}>
      <ClientBlock loan={loan} kyc={kyc} />
      <ItemsTable items={loan.items || []} />
      <div className="ml-auto mt-4 w-full max-w-xs">
        <Line label={t('goldLoans.print.amountLent')} value={money(loan.principalAmount)} strong />
        <Line label={t('goldLoans.print.rate')} value={rulesText(loan, t)} />
        <Line label={t('goldLoans.print.dueDate')} value={loan.dueDate ? printDate(loan.dueDate) : '—'} />
      </div>
      <p className="mt-4 text-xs">{t('goldLoans.print.pledgeNote')}</p>
      {loan.note ? <p className="mt-1 text-xs italic">{loan.note}</p> : null}
      <Signatures />
    </PrintSheet>
  );
});

export const PaymentReceipt = forwardRef(function PaymentReceipt({ loan, payment, split }, ref) {
  const { t } = useI18n();
  const money = (value) => formatMoney(t, value);
  if (!loan || !split) return null;
  const method = payment?.bank?.name
    || (payment?.paymentMethod === 'bank' ? t('goldLoans.history.bank') : t('goldLoans.history.cash'));
  return (
    <PrintSheet ref={ref} title={t('goldLoans.print.paymentTitle')} loan={loan} date={payment?.txDate}>
      <ClientBlock loan={loan} />
      <div className="ml-auto mt-4 w-full max-w-sm">
        <Line label={t('goldLoans.print.received')} value={money(split.amount)} strong />
        <Line label={t('goldLoans.print.method')} value={method} />
        <p className="mt-2 text-[10px] font-bold uppercase tracking-wider">{t('goldLoans.print.split')}</p>
        <Line label={t('goldLoans.payment.splitInterest')} value={money(split.interestPart)} />
        {toNumber(split.capitalisedPart) > 0 ? (
          <Line label={t('goldLoans.payment.splitRenewed')} value={money(split.capitalisedPart)} />
        ) : null}
        <Line label={t('goldLoans.payment.splitPrincipal')} value={money(split.principalPart)} />
        <div className="mt-2 border-t border-black pt-1">
          <Line label={t('goldLoans.print.principalLeft')} value={money(principalLeft(loan.figures))} strong />
          <Line label={t('goldLoans.print.stillOwed')} value={money(loan.figures?.totalDue)} />
        </div>
      </div>
      {payment?.note ? <p className="mt-3 text-xs italic">{payment.note}</p> : null}
      <Signatures />
    </PrintSheet>
  );
});

export const ReleaseReceipt = forwardRef(function ReleaseReceipt({ loan, kyc, closing }, ref) {
  const { t } = useI18n();
  const money = (value) => formatMoney(t, value);
  if (!loan) return null;
  const date = closing?.date || loan.closedOn;
  return (
    <PrintSheet ref={ref} title={t('goldLoans.print.releaseTitle')} loan={loan} date={date}>
      <ClientBlock loan={loan} kyc={kyc} />
      <p className="mt-4 text-[10px] font-bold uppercase tracking-wider">{t('goldLoans.print.itemsReturned')}</p>
      <ItemsTable items={loan.items || []} showValue={false} />
      <div className="ml-auto mt-4 w-full max-w-xs">
        <Line label={t('goldLoans.print.amountLent')} value={money(loan.figures?.lent ?? loan.principalAmount)} />
        {closing ? <Line label={t('goldLoans.print.paidOnClose')} value={money(closing.paid)} strong /> : null}
        {toNumber(closing?.waived) > 0 ? <Line label={t('goldLoans.print.waived')} value={money(closing.waived)} /> : null}
      </div>
      <p className="mt-4 text-xs">{t('goldLoans.print.returnedNote')}</p>
      <Signatures />
    </PrintSheet>
  );
});

/** A packet tag: the serial as a barcode big enough to scan, loan no., client, net weight. */
export const ItemTag = forwardRef(function ItemTag({ item, loan }, ref) {
  const { t } = useI18n();
  if (!item) return null;
  const svg = barcodeSvg(item.serialNo || '');
  return (
    <div ref={ref} className="bg-white p-3 text-black" style={{ width: '70mm' }}>
      {svg ? (
        <div style={{ height: '18mm', width: '100%' }} dangerouslySetInnerHTML={{ __html: svg.replace('<svg ', '<svg width="100%" height="100%" ') }} />
      ) : null}
      <p className="mt-1 text-center font-mono text-lg font-bold tracking-wide">{item.serialNo}</p>
      <div className="mt-1 flex justify-between text-xs">
        <span className="font-semibold">{loan?.loanNo}</span>
        <span>{t('goldLoans.print.tagNet')}: {formatGrams(item.netWeightGrams)}</span>
      </div>
      <p className="truncate text-xs">{loan?.party?.name || ''}</p>
    </div>
  );
});
