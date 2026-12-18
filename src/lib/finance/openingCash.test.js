import { describe, expect, it } from 'vitest';
import {
  buildAmount,
  buildChoicePayload,
  fieldForMessage,
  hasCashChoices,
  placeChoiceRows,
  previewFigure,
  validateChoice,
} from './openingCash';

describe('opening cash helpers', () => {
  it('only reports choices when there is an adjustment or a listed choice', () => {
    expect(hasCashChoices({ adjustment: 0 }, [])).toBe(false);
    expect(hasCashChoices({}, undefined)).toBe(false);
    expect(hasCashChoices({ adjustment: -200 }, [])).toBe(true);
    expect(hasCashChoices({ adjustment: 0 }, [{ id: 'a' }])).toBe(true);
  });

  it('signs an added amount and leaves reset without one', () => {
    expect(buildAmount('reset', '500')).toBeUndefined();
    expect(buildAmount('add', '500')).toBe(500);
    expect(buildAmount('add', '500', true)).toBe(-500);
    expect(buildAmount('set', '0')).toBe(0);
    expect(buildAmount('set', '')).toBeUndefined();
  });

  it('checks a choice the way the backend does', () => {
    expect(validateChoice({ mode: '' })).toMatchObject({ field: 'mode' });
    expect(validateChoice({ mode: 'set' })).toMatchObject({ field: 'amount', key: 'openingCash.errors.amountRequired' });
    expect(validateChoice({ mode: 'set', amount: -1 })).toMatchObject({ key: 'openingCash.errors.belowZero' });
    expect(validateChoice({ mode: 'add', amount: 0 })).toMatchObject({ key: 'openingCash.errors.notZero' });
    expect(validateChoice({ mode: 'reset' })).toBeNull();
    expect(validateChoice({ mode: 'set', amount: 0 })).toBeNull();
  });

  it('builds the request body', () => {
    expect(buildChoicePayload({ mode: 'reset', date: '2026-12-18', amount: 5, note: '  ' })).toEqual({ mode: 'reset', date: '2026-12-18' });
    expect(buildChoicePayload({ mode: 'add', date: '2026-12-18', amount: -500, note: 'x' })).toEqual({ mode: 'add', date: '2026-12-18', amount: -500, note: 'x' });
  });

  it('puts backend messages under the right field', () => {
    expect(fieldForMessage('mode must be reset, add or set')).toBe('mode');
    expect(fieldForMessage('amount is required')).toBe('amount');
    expect(fieldForMessage('the counted amount cannot be below zero')).toBe('amount');
    expect(fieldForMessage('amount must not be zero')).toBe('amount');
    expect(fieldForMessage('date cannot be more than a day ahead')).toBe('date');
    expect(fieldForMessage('Something else')).toBeNull();
  });

  it('reads the preview whether results are numbers or objects', () => {
    expect(previewFigure({ results: { set: 700 } }, 'set')).toBe(700);
    expect(previewFigure({ results: { add: { balanceAfter: 5000 } } }, 'add')).toBe(5000);
    expect(previewFigure({ results: { set: null } }, 'set')).toBeNull();
  });

  it('places each choice at the top of its day, and lists days with no entries on page one', () => {
    const entries = [
      { id: 'e1', date: '2026-12-18' },
      { id: 'e2', date: '2026-12-18' },
      { id: 'e3', date: '2026-12-17' },
    ];
    const choices = [
      { id: 'c-16', date: '2026-12-16' },
      { id: 'c-17', date: '2026-12-17' },
      { id: 'c-18', date: '2026-12-18' },
    ];
    const order = (rows) => rows.map((row) => (row.type === 'entry' ? row.entry.id : row.adjustment.id));

    expect(order(placeChoiceRows(entries, choices, { page: 1 }))).toEqual(['c-16', 'c-18', 'e1', 'e2', 'c-17', 'e3']);
    expect(order(placeChoiceRows(entries, choices, { page: 2 }))).toEqual(['c-18', 'e1', 'e2', 'c-17', 'e3']);
    expect(order(placeChoiceRows(entries, [], { page: 1 }))).toEqual(['e1', 'e2', 'e3']);
  });
});
