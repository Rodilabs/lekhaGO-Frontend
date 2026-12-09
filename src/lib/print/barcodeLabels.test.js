import { describe, expect, it } from 'vitest';
import {
  buildLabelsDocument,
  isPrintableProduct,
  labelCountFor,
  labelDpi,
  labelPageCount,
  loadAllProducts,
  normalizeLabelSettings,
  planLabelPages,
  resolveLabelLayout,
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

const LABEL_ROLL = { kind: 'roll', width: 50, height: 25 };

describe('labelPageCount', () => {
  it('counts one page per label on a roll and 24 per A4 sheet', () => {
    expect(labelPageCount(30, 'roll-50x25')).toBe(30);
    expect(labelPageCount(30, 'a4-3x8')).toBe(2);
    expect(labelPageCount(0, 'a4-3x8')).toBe(0);
    expect(labelPageCount(30, resolveLabelLayout({ layout: 'a4-3x8' }))).toBe(2);
  });
});

describe('label settings', () => {
  it('falls back to safe values', () => {
    const settings = normalizeLabelSettings({ layout: 'nope', dpi: 150, textSize: 'huge', custom: { width: 500, height: 'x' } });
    expect(settings.layout).toBe('roll-50x25');
    expect(settings.dpi).toBe(203);
    expect(settings.textSize).toBe('normal');
    expect(settings.custom).toEqual({ width: 110, height: 30 });
  });

  it('uses the custom size when chosen', () => {
    const layout = resolveLabelLayout({ layout: 'custom', custom: { width: 45, height: 22 } });
    expect(layout).toMatchObject({ kind: 'roll', width: 45, height: 22, key: 'custom' });
  });

  it('draws A4 sheets finer than label rolls', () => {
    expect(labelDpi({ layout: 'roll-50x25', dpi: 203 })).toBe(203);
    expect(labelDpi({ layout: 'roll-50x25', dpi: 300 })).toBe(300);
    expect(labelDpi({ layout: 'a4-3x8', dpi: 203 })).toBe(300);
  });
});

describe('planLabelPages', () => {
  it('gives each roll label its own page of the exact size, copies included', () => {
    const pages = planLabelPages([3, 2], LABEL_ROLL);
    expect(pages).toHaveLength(5);
    expect(pages[0]).toEqual({ width: 50, height: 25, placements: [{ image: 0, x: 0, y: 0, w: 50, h: 25 }] });
    expect(pages[4].placements[0].image).toBe(1);
  });

  it('swaps width and height when rotated', () => {
    const [page] = planLabelPages([1], LABEL_ROLL, true);
    expect(page).toMatchObject({ width: 25, height: 50 });
  });

  it('fills A4 sheets 24 at a time, left to right', () => {
    const layout = resolveLabelLayout({ layout: 'a4-3x8' });
    const pages = planLabelPages([30], layout);
    expect(pages).toHaveLength(2);
    expect(pages[0].placements).toHaveLength(24);
    expect(pages[1].placements).toHaveLength(6);
    expect(pages[0].placements[1]).toMatchObject({ x: 7.2 + 63.5 + 2.5, y: 12.9 });
    expect(pages[0].placements[3]).toMatchObject({ x: 7.2, y: 12.9 + 33.9 });
  });
});

describe('buildLabelsDocument', () => {
  const rendered = (layout, counts, rotate = false) => ({
    layout,
    rotate,
    labels: counts.map((count) => ({ entry: { count } })),
  });

  it('prints each picture at its true size, one label per page', () => {
    const html = buildLabelsDocument(rendered(LABEL_ROLL, [3, 2]), ['blob:a', 'blob:b']);
    expect(html.match(/class="page"/g)).toHaveLength(5);
    expect(html).toContain('@page { size: 50mm 25mm; margin: 0; }');
    expect(html).toContain('src="blob:a" alt="" style="width:50mm;height:25mm"');
  });

  it('turns the page when the labels are rotated', () => {
    const html = buildLabelsDocument(rendered(LABEL_ROLL, [1], true), ['blob:a']);
    expect(html).toContain('@page { size: 25mm 50mm; margin: 0; }');
  });

  it('places labels on A4 sheets', () => {
    const html = buildLabelsDocument(rendered(resolveLabelLayout({ layout: 'a4-3x8' }), [30]), ['blob:a']);
    expect(html.match(/class="page"/g)).toHaveLength(2);
    expect(html).toContain('size: A4 portrait');
    expect(html).toContain('left:7.2mm;top:12.9mm;');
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
