// Prints thermal receipts straight to a receipt printer (Epson TM-T20III and
// other ESC/POS printers) with no print window. The receipt on screen is
// drawn into a picture, turned into black dots and sent over USB or a serial
// / COM port using the same browser link as the label printer.
//
// When no receipt printer is connected, or sending fails, it falls back to
// the browser's print window, exactly as before.

import {
  connectLabelPrinter,
  forgetLabelPrinter,
  printerSupport,
  readSavedPrinter,
  reconnectLabelPrinter,
} from './labelPrinterConnection.js';
import { printThermalReceipt } from './print.js';

export const RECEIPT_PRINTER_KEY = 'mms_receipt_printer';
const PAPER_KEY = 'mms_receipt_paper';

// Printable dots across the paper at 203 dpi.
export const PAPER_DOTS = { 80: 576, 58: 384 };
// Width the receipt is laid out at before it is scaled to the paper.
const LAYOUT_WIDTH_PX = 288;
const BAND_ROWS = 128;

const savedOptions = { savedKey: RECEIPT_PRINTER_KEY };

// ---------- ESC/POS bytes (pure, tested) ----------

const ESC = 0x1b;
const GS = 0x1d;

/**
 * Turns RGBA pixels into rows of bits, 1 = black, 8 dots per byte, the way
 * ESC/POS raster images want them. Blank rows at the bottom are dropped.
 */
export function packPixels(data, width, height, threshold = 160) {
  const rowBytes = Math.ceil(width / 8);
  const bits = new Uint8Array(rowBytes * height);
  let lastInked = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const alpha = data[offset + 3];
      // Transparent counts as paper (white).
      const light = alpha < 128
        ? 255
        : (data[offset] * 299 + data[offset + 1] * 587 + data[offset + 2] * 114) / 1000;
      if (light < threshold) {
        bits[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
        lastInked = y;
      }
    }
  }
  const rows = lastInked + 1;
  return { rowBytes, height: rows, bits: bits.subarray(0, rowBytes * rows) };
}

/**
 * Builds a whole receipt job: reset, the picture in bands (GS v 0), a short
 * feed and a partial cut (GS V 66).
 */
export function buildRasterJob({ rowBytes, height, bits }, { bandRows = BAND_ROWS, cut = true } = {}) {
  const parts = [Uint8Array.of(ESC, 0x40)];
  for (let top = 0; top < height; top += bandRows) {
    const rows = Math.min(bandRows, height - top);
    parts.push(Uint8Array.of(GS, 0x76, 0x30, 0x00, rowBytes & 0xff, rowBytes >> 8, rows & 0xff, rows >> 8));
    parts.push(bits.subarray(top * rowBytes, (top + rows) * rowBytes));
  }
  // Feed a little so the last line clears the print head, then cut.
  parts.push(Uint8Array.of(ESC, 0x64, 0x02));
  if (cut) parts.push(Uint8Array.of(GS, 0x56, 0x42, 0x00));
  return joinBytes(parts);
}

/** A short plain-text test slip, so the person can see the printer answers. */
export function buildTestJob(lines = []) {
  const encoder = new TextEncoder();
  const text = lines.map((line) => String(line).replace(/[^\x20-\x7e]/g, '?')).join('\n');
  return joinBytes([
    Uint8Array.of(ESC, 0x40),
    Uint8Array.of(ESC, 0x61, 0x01), // centre
    encoder.encode(`${text}\n`),
    Uint8Array.of(ESC, 0x61, 0x00),
    Uint8Array.of(ESC, 0x64, 0x03),
    Uint8Array.of(GS, 0x56, 0x42, 0x00),
  ]);
}

function joinBytes(parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  parts.forEach((part) => {
    out.set(part, offset);
    offset += part.length;
  });
  return out;
}

// ---------- Settings ----------

export function readReceiptPaper() {
  try {
    return window.localStorage.getItem(PAPER_KEY) === '58' ? 58 : 80;
  } catch {
    return 80;
  }
}

export function saveReceiptPaper(paper) {
  try {
    window.localStorage.setItem(PAPER_KEY, String(paper === 58 ? 58 : 80));
  } catch {
    // Optional.
  }
}

export function savedReceiptPrinter() {
  if (typeof window === 'undefined') return null;
  return readSavedPrinter(savedOptions);
}

export function canUseReceiptPrinter() {
  const support = printerSupport();
  return support.usb || support.serial;
}

// ---------- Drawing the receipt ----------

function inlineComputedStyles(root) {
  const nodes = [root, ...root.querySelectorAll('*')];
  // Read every style first, then write, so the page is laid out only once.
  const styles = nodes.map((node) => {
    const computed = window.getComputedStyle(node);
    let text = '';
    for (let index = 0; index < computed.length; index += 1) {
      const prop = computed[index];
      text += `${prop}:${computed.getPropertyValue(prop)};`;
    }
    return text;
  });
  nodes.forEach((node, index) => {
    // Thermal paper prints black only: grey text would vanish or speckle.
    node.setAttribute('style', `${styles[index]}color:#000;-webkit-text-fill-color:#000;`);
    node.removeAttribute('class');
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('receiptDrawFailed'));
    image.src = src;
  });
}

/** Draws the receipt element into a canvas `dots` wide. */
export async function drawReceipt(source, { dots = PAPER_DOTS[80], prepareClone } = {}) {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${LAYOUT_WIDTH_PX}px;background:#fff;color:#000;pointer-events:none;`;
  const clone = source.cloneNode(true);
  clone.style.cssText = 'display:block;width:100%;margin:0;padding:0;background:#fff;color:#000;';
  if (prepareClone) prepareClone(clone);
  host.appendChild(clone);
  document.body.appendChild(host);
  try {
    if (document.fonts?.ready) await document.fonts.ready.catch(() => undefined);
    const heightPx = Math.max(1, Math.ceil(clone.getBoundingClientRect().height));
    inlineComputedStyles(clone);
    const xhtml = new XMLSerializer().serializeToString(clone);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${LAYOUT_WIDTH_PX}" height="${heightPx}"><foreignObject x="0" y="0" width="100%" height="100%">${xhtml}</foreignObject></svg>`;
    const image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    const scale = dots / LAYOUT_WIDTH_PX;
    const canvas = document.createElement('canvas');
    canvas.width = dots;
    canvas.height = Math.ceil(heightPx * scale);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    host.remove();
  }
}

// ---------- Connection ----------

let connection = null;
let queue = Promise.resolve();

async function currentConnection() {
  if (!connection) connection = await reconnectLabelPrinter(savedOptions);
  return connection;
}

async function dropConnection() {
  const old = connection;
  connection = null;
  try {
    await old?.close?.();
  } catch {
    // Already gone.
  }
}

/** Asks the person to pick the printer. Must run straight from a click. */
export async function connectReceiptPrinter(type = 'usb') {
  await dropConnection();
  connection = await connectLabelPrinter(type, savedOptions);
  return connection;
}

export async function forgetReceiptPrinter() {
  const old = connection;
  connection = null;
  await forgetLabelPrinter(old, savedOptions);
}

async function writeJob(bytes) {
  let link = await currentConnection();
  if (!link) {
    const error = new Error('notConnected');
    error.code = 'notConnected';
    throw error;
  }
  try {
    await link.write(bytes);
  } catch {
    // The printer may have been switched off and on: open it again once.
    await dropConnection();
    link = await currentConnection();
    if (!link) {
      const error = new Error('notConnected');
      error.code = 'notConnected';
      throw error;
    }
    await link.write(bytes);
  }
}

function runInTurn(task) {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
}

export function printTestSlip(lines) {
  return runInTurn(() => writeJob(buildTestJob(lines)));
}

/** Sends the receipt element to the connected receipt printer. */
export function sendReceiptToPrinter(source, options = {}) {
  return runInTurn(async () => {
    const dots = PAPER_DOTS[readReceiptPaper()];
    const canvas = await drawReceipt(source, { dots, prepareClone: options.prepareClone });
    const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
    const packed = packPixels(data, canvas.width, canvas.height);
    if (!packed.height) throw new Error('receiptEmpty');
    await writeJob(buildRasterJob(packed));
  });
}

/**
 * Prints a thermal receipt: straight to the receipt printer when one is
 * connected, otherwise (or if that fails) through the print window.
 * Resolves to `{ mode: 'direct' | 'browser', error? }`.
 */
export async function printReceipt(source, options = {}) {
  if (source && savedReceiptPrinter() && canUseReceiptPrinter()) {
    try {
      await sendReceiptToPrinter(source, options);
      return { mode: 'direct' };
    } catch (error) {
      await printThermalReceipt(source, options);
      return { mode: 'browser', error };
    }
  }
  await printThermalReceipt(source, options);
  return { mode: 'browser' };
}
