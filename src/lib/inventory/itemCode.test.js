import { describe, expect, it } from 'vitest';
import {
  ITEM_CODE_LENGTH,
  generateUniqueItemCode,
  isDuplicateItemCodeError,
  randomItemCode,
  resolveNewItemCode,
} from './itemCode';

const ALPHABET = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]+$/;

describe('randomItemCode', () => {
  it('is short and easy to read back', () => {
    const code = randomItemCode(() => 0);
    expect(code).toHaveLength(ITEM_CODE_LENGTH);
    expect(code).toMatch(ALPHABET);
    expect(code).not.toMatch(/[01OI]/);
  });
});

describe('generateUniqueItemCode', () => {
  it('does not hand out a code the shop already uses', () => {
    const taken = ['K7NP3A', 'item-001', 'MMMMMM'];
    const sequence = [0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    let index = 0;
    const random = () => {
      const value = sequence[index] ?? 0.9;
      index += 1;
      return value;
    };
    // First draw matches K7NP3A (random 0 → first letter). The next must differ.
    expect(randomItemCode(() => 0)).toBe('222222');
    const code = generateUniqueItemCode(['222222', ...taken], random);
    expect(code).not.toBe('222222');
    expect(taken.map((value) => value.toUpperCase())).not.toContain(code);
    expect(code).toMatch(ALPHABET);
  });

  it('skips a code that was just drawn', () => {
    let calls = 0;
    const random = () => {
      calls += 1;
      return calls <= ITEM_CODE_LENGTH ? 0 : 0.5;
    };
    const code = generateUniqueItemCode(['222222'], random);
    expect(code).not.toBe('222222');
  });
});

describe('resolveNewItemCode', () => {
  it('keeps a code the person typed when it is free', async () => {
    const result = await resolveNewItemCode('bolt-9', {
      suggested: false,
      isTaken: async () => null,
    });
    expect(result).toEqual({ code: 'bolt-9', replaced: false });
  });

  it('does not replace a code the person typed when it is already used', async () => {
    const result = await resolveNewItemCode('ITEM-001', {
      suggested: false,
      isTaken: async () => ({ name: 'Brake pad' }),
    });
    expect(result.conflict).toBe(true);
    expect(result.ownerName).toBe('Brake pad');
    expect(result.code).toBe('ITEM-001');
  });

  it('treats item-001 and ITEM-001 as the same code', async () => {
    const result = await resolveNewItemCode('item-001', {
      suggested: true,
      taken: ['ITEM-001'],
      isTaken: async () => null,
    });
    expect(result.replaced).toBe(true);
    expect(result.code.toUpperCase()).not.toBe('ITEM-001');
  });

  it('replaces a suggested code that is already used', async () => {
    const seen = [];
    const result = await resolveNewItemCode('222222', {
      suggested: true,
      taken: ['222222'],
      isTaken: async (code) => {
        seen.push(code);
        return null;
      },
    });
    expect(result.conflict).toBeUndefined();
    expect(result.code).not.toBe('222222');
    expect(result.replaced).toBe(true);
    expect(seen).toContain(result.code);
  });
});

describe('isDuplicateItemCodeError', () => {
  it('recognises a code the server refused', () => {
    expect(isDuplicateItemCodeError({ status: 409, message: 'SKU already exists' })).toBe(true);
    expect(isDuplicateItemCodeError({ status: 400, message: 'sku must be unique' })).toBe(true);
    expect(isDuplicateItemCodeError({ status: 400, message: 'Name is required' })).toBe(false);
    expect(isDuplicateItemCodeError({ status: 500, message: 'SKU already exists' })).toBe(false);
  });
});
