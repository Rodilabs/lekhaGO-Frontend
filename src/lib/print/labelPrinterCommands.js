// Turns drawn labels into the commands a label printer understands, so the
// app can send them straight to the printer without a computer driver.
//
// TSPL is spoken by most low-cost label printers (Xprinter, HPRT, iDPRT,
// Gprinter, DeTong / LD0801, Munbyn and their rebrands). ZPL covers Zebra and
// printers that copy it. ESC/POS covers receipt-style printers in label mode.
// Every label is sent as one black-and-white picture, so the printer needs no
// fonts or barcode support of its own, and what prints matches the preview.

export const PRINTER_LANGUAGES = ['tspl', 'zpl', 'escpos'];
export const LABEL_GAPS_MM = [0, 2, 3];
export const PRINT_DARKNESS = { light: 6, normal: 10, dark: 14 };

export const DEFAULT_PRINTER_OPTIONS = {
  language: 'tspl',
  gapMm: 2,
  darkness: 'normal',
  flip: false,
};

/** Saved printer options made safe: unknown values fall back to the defaults. */
export function normalizePrinterOptions(saved = {}) {
  const defaults = DEFAULT_PRINTER_OPTIONS;
  const gap = Number(saved.gapMm);
  return {
    language: PRINTER_LANGUAGES.includes(saved.language) ? saved.language : defaults.language,
    gapMm: LABEL_GAPS_MM.includes(gap) ? gap : defaults.gapMm,
    darkness: PRINT_DARKNESS[saved.darkness] ? saved.darkness : defaults.darkness,
    flip: saved.flip === true,
  };
}

/**
 * The label as printer dots, 8 dots to a byte, left to right, top to bottom.
 * `black` is 1 where the head should burn a dot. The picture is drawn several
 * pixels per dot; a dot is black when enough of its pixels are, which keeps
 * the bars exact and the letters smooth.
 */
export function canvasToDots(canvas, pixelScale = 1) {
  const scale = Math.max(1, Math.round(Number(pixelScale) || 1));
  const width = Math.floor(canvas.width / scale);
  const height = Math.floor(canvas.height / scale);
  const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
  return pixelsToDots(data, canvas.width, width, height, scale);
}

/** As canvasToDots, from raw RGBA pixels. Pure, so it can be tested. */
export function pixelsToDots(data, pixelWidth, width, height, scale = 1) {
  const rowBytes = Math.ceil(width / 8);
  const black = new Uint8Array(rowBytes * height);
  const block = scale * scale;
  // Thermal heads print a touch thin, so a dot that is a little under half
  // covered still prints.
  const needed = Math.max(1, Math.floor(block * 0.45));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let dark = 0;
      for (let dy = 0; dy < scale; dy += 1) {
        let offset = ((y * scale + dy) * pixelWidth + x * scale) * 4;
        for (let dx = 0; dx < scale; dx += 1, offset += 4) {
          if (data[offset] < 128) dark += 1;
        }
      }
      if (dark >= needed) black[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { width, height, rowBytes, black };
}

const encoder = new TextEncoder();

function joinBytes(parts) {
  const chunks = parts.map((part) => (typeof part === 'string' ? encoder.encode(part) : part));
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  chunks.forEach((chunk) => {
    out.set(chunk, offset);
    offset += chunk.length;
  });
  return out;
}

function round1(value) {
  return Math.round(Number(value) * 10) / 10;
}

function invert(bytes) {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) out[i] = ~bytes[i] & 0xff;
  return out;
}

function toHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) hex += bytes[i].toString(16).padStart(2, '0');
  return hex.toUpperCase();
}

/**
 * TSPL: one SIZE/GAP header, then for each item its picture and how many
 * copies. In TSPL's BITMAP a 0 bit prints, so the picture is inverted.
 */
function tsplJob(items, { widthMm, heightMm, options }) {
  const parts = [
    `SIZE ${round1(widthMm)} mm,${round1(heightMm)} mm\r\n`,
    options.gapMm > 0 ? `GAP ${options.gapMm} mm,0 mm\r\n` : 'GAP 0 mm,0 mm\r\n',
    `DIRECTION ${options.flip ? 0 : 1},0\r\n`,
    'REFERENCE 0,0\r\n',
    'OFFSET 0 mm\r\n',
    `DENSITY ${PRINT_DARKNESS[options.darkness]}\r\n`,
    'SET TEAR ON\r\n',
  ];
  items.forEach(({ dots, count }) => {
    parts.push(
      'CLS\r\n',
      `BITMAP 0,0,${dots.rowBytes},${dots.height},0,`,
      invert(dots.black),
      '\r\n',
      `PRINT 1,${count}\r\n`,
    );
  });
  return joinBytes(parts);
}

/** ZPL: one ^XA…^XZ block per item, ^PQ sets the copies. 1 bits print. */
function zplJob(items, { options }) {
  const darkness = Math.round((PRINT_DARKNESS[options.darkness] / 15) * 30);
  const parts = items.map(({ dots, count }) => {
    const total = dots.black.length;
    return `^XA^MNY^PW${dots.width}^LL${dots.height}^LH0,0^MD${darkness - 15}${options.flip ? '^POI' : '^PON'}`
      + `^FO0,0^GFA,${total},${total},${dots.rowBytes},${toHex(dots.black)}^FS^PQ${count}^XZ\n`;
  });
  return joinBytes(parts);
}

/**
 * ESC/POS raster (GS v 0). 1 bits print. After each label, GS FF moves to the
 * start of the next label on printers in label mode; others just feed a bit.
 * Each label is its own piece with a pause after it: small printers such as
 * DeTong's drop data that arrives faster than they print (about 6 ms a row,
 * from the open-source DeTong driver's timing).
 */
function escposPieces(items) {
  const pieces = [{ bytes: new Uint8Array([0x1b, 0x40]), pauseMs: 0 }];
  items.forEach(({ dots, count }) => {
    const label = joinBytes([
      new Uint8Array([
        0x1d, 0x76, 0x30, 0x00,
        dots.rowBytes & 0xff, (dots.rowBytes >> 8) & 0xff,
        dots.height & 0xff, (dots.height >> 8) & 0xff,
      ]),
      dots.black,
      new Uint8Array([0x1d, 0x0c]),
    ]);
    const pauseMs = Math.max(600, Math.round(dots.height * ESCPOS_MS_PER_ROW));
    for (let copy = 0; copy < count; copy += 1) pieces.push({ bytes: label, pauseMs });
  });
  return pieces;
}

const ESCPOS_MS_PER_ROW = 7;

// USB makers whose label printers print ESC/POS raster but not TSPL.
// 0x3533 is DeTong (Dothan): the LD0801 / DP27 reports "LPAPI", ignores TSPL
// and prints ESC/POS raster correctly (checked on a real LD0801).
const ESCPOS_USB_VENDORS = new Set([0x3533]);

/** The printer language to use for a connected printer, or null if unknown. */
export function languageForPrinter(info) {
  if (info?.type === 'usb' && ESCPOS_USB_VENDORS.has(Number(info.vendorId))) return 'escpos';
  return null;
}

function itemsFrom(rendered) {
  const scale = rendered.pixelScale || 1;
  return rendered.labels
    .filter((label) => label.entry.count > 0)
    .map((label) => ({ dots: canvasToDots(label.canvas, scale), count: Math.floor(label.entry.count) }));
}

function sizeFrom(rendered) {
  return {
    widthMm: rendered.rotate ? rendered.layout.height : rendered.layout.width,
    heightMm: rendered.rotate ? rendered.layout.width : rendered.layout.height,
  };
}

/**
 * The print job as pieces to send in order, each `{ bytes, pauseMs }` with a
 * wait after it. `rendered` comes from renderLabels; each item prints
 * `entry.count` copies. The label size is the drawn picture's size, so
 * Rotate 90° works the same as it does for the PDF.
 */
export function buildPrinterJobPieces(rendered, printerOptions = {}) {
  return buildPiecesFromDots(itemsFrom(rendered), { ...sizeFrom(rendered), options: printerOptions });
}

/** The whole print job as one block of bytes. */
export function buildPrinterJob(rendered, printerOptions = {}) {
  return joinBytes(buildPrinterJobPieces(rendered, printerOptions).map((piece) => piece.bytes));
}

/** As buildPrinterJobPieces, from dots already made. Pure, so it can be tested. */
export function buildPiecesFromDots(items, { widthMm, heightMm, options: rawOptions = {} }) {
  const options = normalizePrinterOptions(rawOptions);
  const context = { widthMm, heightMm, options };
  if (options.language === 'escpos') return escposPieces(items, context);
  const bytes = options.language === 'zpl' ? zplJob(items, context) : tsplJob(items, context);
  return [{ bytes, pauseMs: 0 }];
}

/** As buildPrinterJob, from dots already made. */
export function buildJobFromDots(items, size) {
  return joinBytes(buildPiecesFromDots(items, size).map((piece) => piece.bytes));
}
