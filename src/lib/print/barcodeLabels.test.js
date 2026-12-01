import { describe, expect, it } from 'vitest';
import {
  buildLabelsDocument,
  isPrintableProduct,
  labelCountFor,
  labelPageCount,
  loadAllProducts,
} from './barcodeLabels';

describe('labelCountFor', () => {
  it('matches whole units in stock, never below zero', () => {
    expect(labelCountFor({ stockOnHand: 12 }, 'stock')).toBe(12);
    expect(labelCountFor({ stockOnHand: 2.75 }, 'stock')).toBe(2);
    expect(labelCountFor({ stockOnHand: -3 }, 'stock')).toBe(0);
    expect(labelCountFor({}, 'stock')).toBe(0);
  });

  it('gives one each, or a set number', () => {
    expect(labelCountFor({ stockOnHand: 40 }, 'one')).toBe(1);
    expect(labelCountFor({ stockOnHand: 40 }, 'custom', '5')).toBe(5);
    expect(labelCountFor({ stockOnHand: 40 }, 'custom', 'x')).toBe(0);
  });
});

describe('labelPageCount', () => {
  it('counts one page per label on a roll and 24 per A4 sheet', () => {
    expect(labelPageCount(30, 'roll-50x25')).toBe(30);
    expect(labelPageCount(30, 'a4-3x8')).toBe(2);
    expect(labelPageCount(0, 'a4-3x8')).toBe(0);
  });
});

describe('buildLabelsDocument', () => {
  const entries = [
    { name: 'Brake pad <front>', code: 'ITEM-001', price: 'Rs 1,250.00', count: 3 },
    { name: 'Tyre', code: '4006381333931', price: '', count: 2 },
    { name: 'No code', code: '', price: '', count: 4 },
  ];

  it('repeats each label by its count and skips items without a code', () => {
    const html = buildLabelsDocument(entries, { layout: 'roll-50x25' });
    expect(html.match(/class="label"/g)).toHaveLength(5);
    expect(html).toContain('@page { size: 50mm 25mm; margin: 0; }');
    expect(html).toContain('Brake pad &lt;front&gt;');
    expect(html).toContain('Rs 1,250.00');
  });

  it('splits an A4 sheet into pages of 24', () => {
    const many = [{ name: 'Bolt', code: 'BOLT', price: '', count: 30 }];
    const html = buildLabelsDocument(many, { layout: 'a4-3x8' });
    expect(html.match(/class="page"/g)).toHaveLength(2);
    expect(html).toContain('size: A4 portrait');
  });

  it('leaves out the name, price or code when asked', () => {
    const html = buildLabelsDocument(entries.slice(0, 1), { show: { name: false, price: false, code: true } });
    expect(html).not.toContain('class="name"');
    expect(html).not.toContain('class="price"');
    expect(html).toContain('class="code"');
  });
});

describe('isPrintableProduct', () => {
  it('needs an item code that can be drawn', () => {
    expect(isPrintableProduct({ sku: 'ITEM-001' })).toBe(true);
    expect(isPrintableProduct({ sku: '' })).toBe(false);
  });
});

describe('loadAllProducts', () => {
  const make = (from, to) => Array.from({ length: to - from }, (_, i) => ({ id: String(from + i), itemType: 'goods' }));

  it('pages through using the total', async () => {
    const all = make(0, 1200);
    const list = async ({ limit, offset }) => ({ items: all.slice(offset, offset + limit), total: all.length });
    expect(await loadAllProducts(list)).toHaveLength(1200);
  });

  it('keeps going when the server caps the page size and sends no total', async () => {
    const all = make(0, 350);
    const list = async ({ offset }) => ({ items: all.slice(offset, offset + 100) });
    expect(await loadAllProducts(list)).toHaveLength(350);
  });

  it('ignores a page-sized total the api layer made up', async () => {
    const all = make(0, 260);
    const list = async ({ offset }) => {
      const items = all.slice(offset, offset + 100);
      return { items, total: items.length, totalKnown: false };
    };
    expect(await loadAllProducts(list)).toHaveLength(260);
  });

  it('stops when the server ignores the offset', async () => {
    const page = make(0, 100);
    let calls = 0;
    const list = async () => { calls += 1; return { items: page }; };
    expect(await loadAllProducts(list)).toHaveLength(100);
    expect(calls).toBe(2);
  });

  it('leaves out services', async () => {
    const list = async ({ offset }) => ({ items: offset ? [] : [{ id: '1', itemType: 'goods' }, { id: '2', itemType: 'service' }] });
    expect((await loadAllProducts(list)).map((p) => p.id)).toEqual(['1']);
  });
});
