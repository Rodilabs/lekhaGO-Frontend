import { useCallback } from 'react';
import dayjs from '../dates/datetime';
import { formatCurrency } from '../money/currency';
import { adISOToBsParts, BS_MONTHS } from '../dates/nepaliDate';
import { useBusinessSettings } from '../business/businessSettings.jsx';
import { useI18n } from '../i18n.jsx';

/**
 * A report date the way the shop reads dates: "1 Shrawan 2083" for shops
 * that use BS, "17 Jul 2026" otherwise.
 */
export function formatReportDate(adISO, calendar = 'ad') {
  if (!adISO) return '';
  const iso = String(adISO).slice(0, 10);
  if (calendar === 'bs') {
    const bs = adISOToBsParts(iso);
    if (bs) {
      const month = BS_MONTHS.find((entry) => entry.value === bs.month);
      return `${bs.day} ${month ? month.en : bs.month} ${bs.year}`;
    }
  }
  const parsed = dayjs(iso);
  return parsed.isValid() ? parsed.format('D MMM YYYY') : String(adISO);
}

export function formatReportRange(from, to, calendar = 'ad') {
  if (!from && !to) return '';
  if (from === to || !from) return formatReportDate(to, calendar);
  if (!to) return formatReportDate(from, calendar);
  return `${formatReportDate(from, calendar)} – ${formatReportDate(to, calendar)}`;
}

/** Money and dates for the accounts reports, from the app's own helpers. */
export function useReportFormat() {
  const { t } = useI18n();
  const { settings } = useBusinessSettings();
  const calendar = settings?.uiPreferences?.defaultCalendar === 'bs' ? 'bs' : 'ad';
  const symbol = t('currency.symbol');
  const money = useCallback((value) => formatCurrency(value, { symbol }), [symbol]);
  // Statements print without the symbol on every line: the column says Rs.
  const amount = useCallback((value) => formatCurrency(value, { symbol: '' }).trim(), []);
  const date = useCallback((value) => formatReportDate(value, calendar), [calendar]);
  const range = useCallback((from, to) => formatReportRange(from, to, calendar), [calendar]);
  return { money, amount, date, range, calendar, symbol };
}

export function formatQuantity(value) {
  const numeric = Number(value || 0);
  if (!Number.isFinite(numeric)) return '0';
  return numeric.toLocaleString('en-IN', { maximumFractionDigits: 3 });
}
