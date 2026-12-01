// Printable barcode labels: one self-contained page per print job, so label
// sizes don't fight with the app's invoice print styles.

import { barcodeSvg, canPrintBarcode } from '../inventory/barcodeSvg.js';
import { cleanBarcode } from '../inventory/barcode.js';
import { isMobileLike } from './print.js';

/** Label layouts. Roll sizes print one label per page, as label printers expect. */
export const LABEL_LAYOUTS = {
  'roll-50x25': { kind: 'roll', width: 50, height: 25 },
  'roll-38x25': { kind: 'roll', width: 38, height: 25 },
  'a4-3x8': {
    kind: 'sheet',
    width: 63.5,
    height: 33.9,
    columns: 3,
    rows: 8,
    marginTop: 12.9,
    marginSide: 7.2,
    gapX: 2.5,
  },
};

export const DEFAULT_LABEL_LAYOUT = 'roll-50x25';
export const MAX_LABELS_PER_PRINT = 3000;

/** How many labels a product gets for a quantity mode. */
export function labelCountFor(product, mode, customCount = 1) {
  if (mode === 'stock') {
    const stock = Number(product?.stockOnHand ?? product?.openingStock ?? 0);
    return Number.isFinite(stock) && stock > 0 ? Math.floor(stock) : 0;
  }
  if (mode === 'custom') {
    const count = Number(customCount);
    return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  }
  return 1;
}

// Every product of the shop, page by page (shops can have thousands). Works
// whether or not the server sends a total, and if it caps the page size.
export async function loadAllProducts(listProducts) {
  const all = [];
  const seen = new Set();
  const limit = 500;
  for (let round = 0; round < 200; round += 1) {
    const response = await listProducts({ limit, offset: all.length });
    const items = Array.isArray(response?.items) ? response.items : [];
    const fresh = items.filter((item) => item?.id && !seen.has(String(item.id)));
    // An empty page, or a page we've already seen (server ignoring offset), ends it.
    if (!fresh.length) break;
    fresh.forEach((item) => seen.add(String(item.id)));
    all.push(...fresh);
    // The api layer marks a made-up total (no total from the server) with totalKnown: false.
    const total = response?.totalKnown === false ? NaN : Number(response?.total);
    if (Number.isFinite(total) && total > 0 && all.length >= total) break;
  }
  return all.filter((product) => String(product.itemType || '').toLowerCase() !== 'service');
}

export function productLabelCode(product) {
  return cleanBarcode(product?.sku || product?.barcode || '');
}

export function isPrintableProduct(product) {
  return canPrintBarcode(productLabelCode(product));
}

export function labelPageCount(totalLabels, layoutKey) {
  const layout = LABEL_LAYOUTS[layoutKey] || LABEL_LAYOUTS[DEFAULT_LABEL_LAYOUT];
  if (!totalLabels) return 0;
  return layout.kind === 'sheet' ? Math.ceil(totalLabels / (layout.columns * layout.rows)) : totalLabels;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function labelHtml(entry, show) {
  return `<div class="label">${
    show.name ? `<div class="name">${escapeHtml(entry.name)}</div>` : ''
  }<div class="bars">${barcodeSvg(entry.code)}</div><div class="foot">${
    show.code ? `<span class="code">${escapeHtml(entry.code)}</span>` : '<span></span>'
  }${show.price && entry.price ? `<span class="price">${escapeHtml(entry.price)}</span>` : ''}</div></div>`;
}

function layoutCss(layout) {
  if (layout.kind === 'roll') {
    return `
@page { size: ${layout.width}mm ${layout.height}mm; margin: 0; }
.sheet { display: block; }
.label { width: ${layout.width}mm; height: ${layout.height}mm; page-break-after: always; break-after: page; }
.label:last-child { page-break-after: auto; break-after: auto; }`;
  }
  return `
@page { size: A4 portrait; margin: ${layout.marginTop}mm ${layout.marginSide}mm 0; }
.page { display: grid; grid-template-columns: repeat(${layout.columns}, ${layout.width}mm); grid-auto-rows: ${layout.height}mm; column-gap: ${layout.gapX}mm; page-break-after: always; break-after: page; }
.page:last-child { page-break-after: auto; break-after: auto; }
.label { width: ${layout.width}mm; height: ${layout.height}mm; }`;
}

/**
 * The whole print document. `entries` is a list of
 * `{ name, code, price, count }`; each is repeated `count` times.
 */
export function buildLabelsDocument(entries, { layout: layoutKey = DEFAULT_LABEL_LAYOUT, show = {}, title = 'Barcode labels' } = {}) {
  const layout = LABEL_LAYOUTS[layoutKey] || LABEL_LAYOUTS[DEFAULT_LABEL_LAYOUT];
  const visible = { name: show.name !== false, price: show.price !== false, code: show.code !== false };
  const labels = [];
  entries.forEach((entry) => {
    if (!canPrintBarcode(entry.code)) return;
    const single = labelHtml(entry, visible);
    for (let i = 0; i < entry.count; i += 1) labels.push(single);
  });

  let body;
  if (layout.kind === 'sheet') {
    const perPage = layout.columns * layout.rows;
    const pages = [];
    for (let i = 0; i < labels.length; i += perPage) {
      pages.push(`<div class="page">${labels.slice(i, i + perPage).join('')}</div>`);
    }
    body = pages.join('');
  } else {
    body = labels.join('');
  }

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(title)}</title><style>
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: ui-sans-serif, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
.label { display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; padding: 1.6mm 2.2mm 1.2mm; }
.name { font-size: 7.5pt; font-weight: 600; line-height: 1.15; max-height: 2.3em; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.bars { flex: 1 1 auto; min-height: 7mm; margin: 0.8mm 0; }
.bars svg { display: block; width: 100%; height: 100%; }
.foot { display: flex; align-items: baseline; justify-content: space-between; gap: 2mm; }
.code { font: 600 7pt ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: 0.04em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.price { font-size: 9pt; font-weight: 700; white-space: nowrap; }
@media screen { body { background: #eee; padding: 12px; } .label { background: #fff; outline: 1px dashed #bbb; } .sheet > .label { margin: 0 auto 8px; } .page { justify-content: center; margin-bottom: 16px; } }
${layoutCss(layout)}
</style></head><body><div class="sheet">${body}</div></body></html>`;
}

function waitAndPrint(targetWindow, cleanup) {
  const trigger = () => {
    try {
      targetWindow.focus();
      targetWindow.print();
    } finally {
      cleanup?.();
    }
  };
  if (targetWindow.document.readyState === 'complete') {
    targetWindow.setTimeout(trigger, 300);
  } else {
    targetWindow.addEventListener('load', () => targetWindow.setTimeout(trigger, 300), { once: true });
  }
}

/**
 * Opens a window for printing. Phones block windows that aren't opened
 * straight from a tap, so call this first thing in the click handler.
 */
export function openLabelPrintWindow() {
  if (!isMobileLike()) return null;
  try {
    return window.open('', '_blank');
  } catch {
    return null;
  }
}

/** Prints the labels document (the print dialog also offers Save as PDF). */
export function printLabelsDocument(html, preOpenedWindow = null) {
  if (preOpenedWindow && !preOpenedWindow.closed) {
    preOpenedWindow.document.open();
    preOpenedWindow.document.write(html);
    preOpenedWindow.document.close();
    waitAndPrint(preOpenedWindow);
    return;
  }

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:-1;opacity:0;pointer-events:none;';
  document.body.appendChild(iframe);
  const frameWindow = iframe.contentWindow;
  if (!frameWindow) {
    iframe.remove();
    return;
  }
  frameWindow.document.open();
  frameWindow.document.write(html);
  frameWindow.document.close();
  waitAndPrint(frameWindow, () => {
    window.setTimeout(() => iframe.remove(), 60000);
  });
}
