/**
 * Helpers for the per-day opening cash choices on the Day Book.
 *
 * A choice sets Cash in Hand at the start of one day, before that day's sales
 * and payments: start from zero (reset), add to what was left (add), or use a
 * counted amount (set). Bills and payments are never changed by it.
 */

export const OPENING_CASH_MODES = ['reset', 'add', 'set'];

export const NOTE_MAX_LENGTH = 255;

/** 503 means the backend has the feature but its table is not there yet. */
export function isOpeningCashUnavailable(error) {
  return error?.status === 503;
}

export function getErrorMessage(error, fallback = '') {
  return error?.payload?.message || error?.message || fallback;
}

/**
 * Which field a backend validation message belongs under, so it shows next to
 * the thing the person has to change. Anything else shows above the buttons.
 */
export function fieldForMessage(message) {
  const text = String(message || '').toLowerCase();
  if (!text) return null;
  if (text.startsWith('mode')) return 'mode';
  if (text.includes('amount')) return 'amount';
  if (text.startsWith('date')) return 'date';
  return null;
}

function toNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

/** True when the Day Book has anything to say about opening cash choices. */
export function hasCashChoices(cashAccount, adjustments) {
  return Boolean(toNumber(cashAccount?.adjustment)) || (Array.isArray(adjustments) && adjustments.length > 0);
}

/** Who saved a choice; the backend may send a name or a user object. */
export function creatorName(createdBy) {
  if (!createdBy) return '';
  if (typeof createdBy === 'object') return createdBy.name || createdBy.email || '';
  return String(createdBy);
}

/** "+Rs 2,000.00" or "−Rs 2,000.00"; zero has no sign. */
export function signedMoney(value, money) {
  const amount = toNumber(value);
  const sign = amount > 0 ? '+' : amount < 0 ? '−' : '';
  return `${sign}${money(Math.abs(amount))}`;
}

/** The label a choice gets in the Cash in Hand card and the history. */
export function choiceLabel(adjustment, t, money) {
  const mode = adjustment?.mode;
  if (mode === 'add') return t('openingCash.labels.add', { amount: signedMoney(adjustment.amount, money) });
  if (mode === 'set') return t('openingCash.labels.set');
  if (mode === 'reset') return t('openingCash.labels.reset');
  return String(mode || '');
}

/** The note-style line a choice gets at the top of its day in the entry list. */
export function choiceEntryText(adjustment, t, money) {
  const vars = {
    amount: signedMoney(adjustment?.amount, money),
    after: money(adjustment?.balanceAfter),
    before: money(adjustment?.balanceBefore),
  };
  if (adjustment?.mode === 'add') return t('openingCash.entry.add', vars);
  if (adjustment?.mode === 'set') return t('openingCash.entry.set', vars);
  return t('openingCash.entry.reset', vars);
}

/**
 * The amount a preview says cash will start at for a mode. The backend may
 * send a plain number or an object; both are read.
 */
export function previewFigure(preview, mode) {
  const result = preview?.results?.[mode];
  if (result == null) return null;
  if (typeof result === 'object') {
    const value = result.balanceAfter ?? result.result ?? result.amount ?? result.value;
    return value == null ? null : toNumber(value);
  }
  return toNumber(result);
}

/** The amount sent for a choice: none for reset, signed for add. */
export function buildAmount(mode, rawAmount, takeOut = false) {
  if (mode === 'reset') return undefined;
  const text = String(rawAmount ?? '').trim();
  if (!text) return undefined;
  const numeric = Number(text);
  if (!Number.isFinite(numeric)) return undefined;
  if (mode === 'add') return takeOut ? -Math.abs(numeric) : Math.abs(numeric);
  return numeric;
}

/** Checks done before sending, worded for people; the backend checks again. */
export function validateChoice({ mode, amount, note }) {
  if (!OPENING_CASH_MODES.includes(mode)) return { field: 'mode', key: 'openingCash.errors.mode' };
  if (mode !== 'reset') {
    if (amount === undefined) return { field: 'amount', key: 'openingCash.errors.amountRequired' };
    if (mode === 'set' && amount < 0) return { field: 'amount', key: 'openingCash.errors.belowZero' };
    if (mode === 'add' && amount === 0) return { field: 'amount', key: 'openingCash.errors.notZero' };
  }
  if (note && note.length > NOTE_MAX_LENGTH) return { field: 'note', key: 'openingCash.errors.noteTooLong' };
  return null;
}

export function buildChoicePayload({ mode, date, amount, note }) {
  const payload = { mode, date };
  if (mode !== 'reset' && amount !== undefined) payload.amount = amount;
  const trimmed = String(note || '').trim();
  if (trimmed) payload.note = trimmed;
  return payload;
}

/**
 * What the remove confirmation says. With one choice on the day the balance
 * before it is exact; with several, the rest still apply, so the figure is
 * worked out again by the server.
 */
export function removeConfirmText(adjustment, adjustments, t, money) {
  const sameDay = (adjustments || []).filter((item) => item.date === adjustment?.date);
  const isOnlyOne = sameDay.length === 1 && sameDay[0].id === adjustment?.id;
  if (isOnlyOne && adjustment?.balanceBefore != null) {
    return t('openingCash.removeConfirm', { amount: money(adjustment.balanceBefore) });
  }
  return t('openingCash.removeConfirmRecalc');
}

/**
 * Mixes the choices into the entry list as note rows at the top of their day.
 * Choices for a day with no entries on this page go first, on page one only,
 * so each choice is listed once across pages.
 */
export function placeChoiceRows(entries, adjustments, { page = 1 } = {}) {
  const list = Array.isArray(entries) ? entries : [];
  const choices = Array.isArray(adjustments) ? adjustments : [];
  if (!choices.length) return list.map((entry) => ({ type: 'entry', entry }));

  const datesOnPage = new Set(list.map((entry) => String(entry.date || '').slice(0, 10)));
  const byDate = new Map();
  choices.forEach((choice) => {
    const date = String(choice.date || '').slice(0, 10);
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(choice);
  });

  const rows = [];
  if (page === 1) {
    byDate.forEach((items, date) => {
      if (!datesOnPage.has(date)) items.forEach((adjustment) => rows.push({ type: 'choice', adjustment }));
    });
  }

  const placed = new Set();
  list.forEach((entry) => {
    const date = String(entry.date || '').slice(0, 10);
    if (!placed.has(date)) {
      placed.add(date);
      (byDate.get(date) || []).forEach((adjustment) => rows.push({ type: 'choice', adjustment }));
    }
    rows.push({ type: 'entry', entry });
  });
  return rows;
}
