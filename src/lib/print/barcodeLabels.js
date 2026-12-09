// Barcode labels: pick a label size, draw each label as a printer-exact
// picture (see labelRaster.js), then print it, save a PDF, or save PNGs for a
// label printer's own phone app.

import { canPrintBarcode } from '../inventory/barcodeSvg.js';
import { cleanBarcode } from '../inventory/barcode.js';
import { TEXT_SIZES, canvasToBits, renderLabelCanvas } from './labelRaster.js';
import { buildLabelsPdf, safeFileName, setPngDpi } from './labelFiles.js';

/**
 * Label sizes. Roll sizes print one label per page, as label printers expect;
 * the list covers the common rolls for 2-inch (15–50 mm) Bluetooth printers.
 */
export const LABEL_LAYOUTS = {
  'roll-50x30': { kind: 'roll', width: 50, height: 30 },
  'roll-50x25': { kind: 'roll', width: 50, height: 25 },
  'roll-40x30': { kind: 'roll', width: 40, height: 30 },
  'roll-40x20': { kind: 'roll', width: 40, height: 20 },
  'roll-38x25': { kind: 'roll', width: 38, height: 25 },
  'roll-30x20': { kind: 'roll', width: 30, height: 20 },
  'roll-30x15': { kind: 'roll', width: 30, height: 15 },
  custom: { kind: 'roll', width: 50, height: 30 },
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
export const PRINTER_DPIS = [203, 300];
export const CUSTOM_LIMITS = { minWidth: 15, maxWidth: 110, minHeight: 10, maxHeight: 150 };
// Office printers get a finer picture than label printers.
const SHEET_DPI = 300;
// Extra pixels per printer dot. The label stays the same size in millimetres;
// the PNG and the print just have enough pixels that the words survive.
export const LABEL_PIXEL_SCALE = 3;

export const DEFAULT_LABEL_SETTINGS = {
  layout: DEFAULT_LABEL_LAYOUT,
  custom: { width: 50, height: 30 },
  dpi: 203,
  rotate: false,
  textSize: 'normal',
  show: { name: true, price: true, code: true },
};

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

/** Saved settings made safe: unknown values fall back to the defaults. */
export function normalizeLabelSettings(saved = {}) {
  const defaults = DEFAULT_LABEL_SETTINGS;
  return {
    layout: LABEL_LAYOUTS[saved.layout] ? saved.layout : defaults.layout,
    custom: {
      width: clampNumber(saved.custom?.width, CUSTOM_LIMITS.minWidth, CUSTOM_LIMITS.maxWidth, defaults.custom.width),
      height: clampNumber(saved.custom?.height, CUSTOM_LIMITS.minHeight, CUSTOM_LIMITS.maxHeight, defaults.custom.height),
    },
    dpi: PRINTER_DPIS.includes(Number(saved.dpi)) ? Number(saved.dpi) : defaults.dpi,
    rotate: saved.rotate === true,
    textSize: TEXT_SIZES[saved.textSize] ? saved.textSize : defaults.textSize,
    show: { name: saved.show?.name !== false, price: saved.show?.price !== false, code: saved.show?.code !== false },
  };
}

/** The label size in use, with a custom size filled in. */
export function resolveLabelLayout(settings = DEFAULT_LABEL_SETTINGS) {
  const key = LABEL_LAYOUTS[settings.layout] ? settings.layout : DEFAULT_LABEL_LAYOUT;
  const layout = { ...LABEL_LAYOUTS[key], key };
  if (key === 'custom') {
    const custom = normalizeLabelSettings({ custom: settings.custom }).custom;
    layout.width = custom.width;
    layout.height = custom.height;
  }
  return layout;
}

/** Dots per inch the labels are drawn at. */
export function labelDpi(settings, layout = resolveLabelLayout(settings)) {
  return layout.kind === 'sheet' ? SHEET_DPI : normalizeLabelSettings(settings).dpi;
}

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
  const layout = typeof layoutKey === 'object' && layoutKey
    ? layoutKey
    : LABEL_LAYOUTS[layoutKey] || LABEL_LAYOUTS[DEFAULT_LABEL_LAYOUT];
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

/**
 * Draws one picture per item (copies reuse it). `entries` is a list of
 * `{ name, code, price, count }`. Returns
 * `{ layout, dpi, pixelScale, rotate, labels: [{ entry, canvas, warnings }] }`.
 */
export function renderLabels(entries, settings) {
  const normalized = normalizeLabelSettings(settings);
  const layout = resolveLabelLayout(normalized);
  const dpi = labelDpi(normalized, layout);
  // Sheets never rotate: the office printer lays them out itself.
  const rotate = layout.kind === 'roll' && normalized.rotate;
  const labels = entries
    .filter((entry) => canPrintBarcode(entry.code) && entry.count > 0)
    .map((entry) => {
      const { canvas, warnings } = renderLabelCanvas(entry, layout, {
        dpi,
        rotate,
        pixelScale: LABEL_PIXEL_SCALE,
        textScale: TEXT_SIZES[normalized.textSize],
        show: normalized.show,
      });
      return { entry, canvas, warnings };
    });
  return { layout, dpi, pixelScale: LABEL_PIXEL_SCALE, rotate, labels };
}

/** Where each label sits on its page, in mm. Pure, so it's easy to test. */
export function planLabelPages(counts, layout, rotate = false) {
  const pages = [];
  if (layout.kind === 'sheet') {
    const perPage = layout.columns * layout.rows;
    let slot = 0;
    counts.forEach((count, image) => {
      for (let copy = 0; copy < count; copy += 1) {
        if (slot % perPage === 0) pages.push({ width: 210, height: 297, placements: [] });
        const index = slot % perPage;
        const column = index % layout.columns;
        const row = Math.floor(index / layout.columns);
        pages[pages.length - 1].placements.push({
          image,
          x: layout.marginSide + column * (layout.width + (layout.gapX || 0)),
          y: layout.marginTop + row * (layout.height + (layout.gapY || 0)),
          w: layout.width,
          h: layout.height,
        });
        slot += 1;
      }
    });
    return pages;
  }
  const width = rotate ? layout.height : layout.width;
  const height = rotate ? layout.width : layout.height;
  counts.forEach((count, image) => {
    for (let copy = 0; copy < count; copy += 1) {
      pages.push({ width, height, placements: [{ image, x: 0, y: 0, w: width, h: height }] });
    }
  });
  return pages;
}

function sizeTag(rendered) {
  const { layout, rotate } = rendered;
  if (layout.kind === 'sheet') return 'A4';
  return rotate ? `${layout.height}x${layout.width}mm` : `${layout.width}x${layout.height}mm`;
}

/** A PDF with one page per label (or A4 sheets), each page the exact label size. */
export async function labelsPdfFile(rendered, title = 'Barcode labels') {
  const images = rendered.labels.map((label) => canvasToBits(label.canvas));
  const pages = planLabelPages(rendered.labels.map((label) => label.entry.count), rendered.layout, rendered.rotate);
  const bytes = await buildLabelsPdf({ images, pages, title });
  const name = `barcode-labels-${sizeTag(rendered)}.pdf`;
  return new File([bytes], name, { type: 'application/pdf' });
}

function canvasToPngBytes(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error('Could not make the picture'));
        return;
      }
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, 'image/png');
  });
}

/** One PNG per item, tagged with the printer's dpi. Copies are set in the printer app. */
export async function labelPngFiles(rendered) {
  const used = new Map();
  return Promise.all(
    rendered.labels.map(async ({ entry, canvas }) => {
      let base = `${safeFileName(entry.code)}-${sizeTag(rendered)}`;
      const seen = used.get(base) || 0;
      used.set(base, seen + 1);
      if (seen) base = `${base}-${seen + 1}`;
      const bytes = setPngDpi(await canvasToPngBytes(canvas), rendered.dpi * (rendered.pixelScale || 1));
      return new File([bytes], `${base}.png`, { type: 'image/png' });
    }),
  );
}

/**
 * The print document: the label pictures placed at their true size in mm.
 * `imageUrls[i]` is the picture of `rendered.labels[i]`.
 */
export function buildLabelsDocument(rendered, imageUrls, { title = 'Barcode labels' } = {}) {
  const { layout } = rendered;
  const pages = planLabelPages(rendered.labels.map((label) => label.entry.count), layout, rendered.rotate);
  const img = (placement) =>
    `<img class="label" decoding="sync" src="${escapeHtml(imageUrls[placement.image])}" alt="" style="width:${placement.w}mm;height:${placement.h}mm">`;

  let pageCss;
  let body;
  if (layout.kind === 'sheet') {
    pageCss = `@page { size: A4 portrait; margin: 0; }
.page { position: relative; width: 210mm; height: 297mm; overflow: visible; page-break-after: always; break-after: page; }
.page .label { position: absolute; }`;
    body = pages
      .map((page) => `<div class="page">${page.placements
        .map((placement) => img(placement).replace('style="', `style="left:${placement.x}mm;top:${placement.y}mm;`))
        .join('')}</div>`)
      .join('');
  } else {
    const { width, height } = pages[0] || { width: layout.width, height: layout.height };
    pageCss = `@page { size: ${width}mm ${height}mm; margin: 0; }
html, body { width: ${width}mm; }
.page { width: ${width}mm; height: ${height}mm; overflow: visible; page-break-after: always; break-after: page; }`;
    body = pages.map((page) => `<div class="page">${img(page.placements[0])}</div>`).join('');
  }

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(title)}</title><style>
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.label { display: block; max-width: none; image-rendering: pixelated; image-rendering: crisp-edges; }
.page:last-child { page-break-after: auto; break-after: auto; }
@media screen { body { width: auto; background: #eee; padding: 12px; } .page { background: #fff; margin: 0 auto 8px; outline: 1px dashed #bbb; } }
@media print {
  html, body, .page, .label { visibility: visible !important; opacity: 1 !important; }
  .label { display: block !important; }
}
${pageCss}
</style></head><body>${body}</body></html>`;
}

function canvasToPngUrl(canvas) {
  return canvas.toDataURL('image/png');
}

function waitAndPrint(targetWindow, cleanup) {
  let started = false;
  const trigger = () => {
    if (started || !targetWindow || targetWindow.closed) return;
    started = true;
    try {
      targetWindow.focus();
      targetWindow.print();
    } finally {
      cleanup?.();
    }
  };
  const whenImagesReady = () => {
    const images = [...(targetWindow.document?.images || [])];
    const pending = images.filter((image) => !image.complete);
    Promise.all(pending.map((image) => new Promise((resolve) => {
      image.addEventListener('load', resolve, { once: true });
      image.addEventListener('error', resolve, { once: true });
    }))).then(() => targetWindow.setTimeout(trigger, 300));
  };
  if (targetWindow.document.readyState === 'complete') whenImagesReady();
  else targetWindow.addEventListener('load', whenImagesReady, { once: true });
  // If the load event never comes, still open the print window.
  targetWindow.setTimeout(() => {
    if (!started) whenImagesReady();
  }, 1200);
}

/**
 * Opens the print window straight from the click. Call this first in the
 * click handler, before any slow work, or the browser will block it.
 * A hidden frame on this page prints blank: the app's print rules hide every
 * direct child of the page, and a see-through frame is not drawn.
 */
export function openLabelPrintWindow() {
  try {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return null;
    printWindow.document.write('<!doctype html><title>Labels</title><p style="font:14px sans-serif;padding:24px;color:#111">Preparing labels…</p>');
    printWindow.document.close();
    return printWindow;
  } catch {
    return null;
  }
}

/**
 * Prints on this page when a separate window is blocked. The labels sit in a
 * block the print rules are allowed to show. An invisible frame is not used.
 */
function printLabelsOnThisPage(html) {
  const styleText = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] || '';
  const body = html.match(/<body>([\s\S]*?)<\/body>/)?.[1] || '';
  const pageRule = styleText.match(/@page\s*\{[^}]+\}/)?.[0] || '@page { margin: 0; }';
  const forcedPage = pageRule
    .replace('margin: 0', 'margin: 0 !important')
    .replace(/size:\s*([^;!}]+);/, 'size: $1 !important;');
  const style = document.createElement('style');
  style.id = 'barcode-label-page-style';
  // The rest of the app forces A4. This page size has to win, or a label
  // sits as a speck on a blank sheet.
  style.textContent = `${forcedPage}\n@media print { ${styleText} }`;
  document.head.appendChild(style);

  const host = document.createElement('div');
  host.className = 'barcode-print-clone';
  host.innerHTML = body;
  document.body.classList.add('barcode-printing');
  document.body.appendChild(host);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    style.remove();
    host.remove();
    document.body.classList.remove('barcode-printing');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.setTimeout(() => {
    try {
      window.print();
    } finally {
      window.setTimeout(cleanup, 60000);
    }
  }, 300);
}

/** Prints the labels through the browser's print window. */
export function printLabels(rendered, { title, preOpenedWindow = null } = {}) {
  // The picture is part of the page (a data URL), so the print window does
  // not depend on a blob address that some browsers leave blank.
  // Above this many copies the address is shared, or the page would be huge.
  const copies = rendered.labels.reduce((sum, label) => sum + (label.entry.count || 0), 0);
  const dataUrls = rendered.labels.map((label) => canvasToPngUrl(label.canvas));
  const blobUrls = copies > 80
    ? dataUrls.map((dataUrl) => {
      const [, base64] = dataUrl.split(',');
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    })
    : null;
  const urls = blobUrls || dataUrls;
  const release = () => {
    if (!blobUrls) return;
    window.setTimeout(() => blobUrls.forEach((url) => URL.revokeObjectURL(url)), 10 * 60 * 1000);
  };
  const html = buildLabelsDocument(rendered, urls, { title });
  const printWindow = preOpenedWindow && !preOpenedWindow.closed ? preOpenedWindow : null;

  if (printWindow) {
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    waitAndPrint(printWindow, release);
    return;
  }

  release();
  printLabelsOnThisPage(html);
}
