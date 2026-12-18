import dayjs from '../dates/datetime';
import { adISOToBsParts, bsPartsToAdISO } from '../dates/nepaliDate';

const ISO = 'YYYY-MM-DD';
const SHRAWAN = 4;

/**
 * The Nepal fiscal year a day falls in: Shrawan 1 to the last day of Ashadh.
 * Returns `{ from, to, label: "2083/84" }`, or null for a day the BS calendar
 * library does not cover.
 */
export function getFiscalYearForDate(adISO) {
  const bs = adISOToBsParts(adISO);
  if (!bs) return null;
  const startYear = bs.month >= SHRAWAN ? bs.year : bs.year - 1;
  const from = bsPartsToAdISO(startYear, SHRAWAN, 1);
  const nextStart = bsPartsToAdISO(startYear + 1, SHRAWAN, 1);
  if (!from || !nextStart) return null;
  return {
    from,
    to: dayjs(nextStart).subtract(1, 'day').format(ISO),
    label: `${startYear}/${String((startYear + 1) % 100).padStart(2, '0')}`,
  };
}

/** First day of the month `adISO` is in, by the calendar the shop reads dates in. */
export function getMonthStart(adISO, calendar = 'ad') {
  if (calendar === 'bs') {
    const bs = adISOToBsParts(adISO);
    const start = bs ? bsPartsToAdISO(bs.year, bs.month, 1) : null;
    if (start) return start;
  }
  return dayjs(adISO).startOf('month').format(ISO);
}

/**
 * Quick picks for the statements. Every range stops at today: a statement for
 * days that have not happened would only repeat today's figures.
 */
export function getStatementPresets({ today, fiscalYear, calendar = 'ad' } = {}) {
  const day = today || dayjs().format(ISO);
  const current = fiscalYear?.from ? fiscalYear : getFiscalYearForDate(day);
  if (!current) return [];
  const previous = getFiscalYearForDate(dayjs(current.from).subtract(1, 'day').format(ISO));
  const presets = [
    {
      key: 'thisFiscalYear',
      from: current.from,
      to: current.to && current.to < day ? current.to : day,
      label: current.label,
    },
  ];
  if (previous) {
    presets.push({ key: 'lastFiscalYear', from: previous.from, to: previous.to, label: previous.label });
  }
  presets.push({ key: 'thisMonth', from: getMonthStart(day, calendar), to: day });
  return presets;
}

export function findPreset(presets = [], from, to) {
  return presets.find((preset) => preset.from === from && preset.to === to) || null;
}
