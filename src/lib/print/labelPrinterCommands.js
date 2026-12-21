// Turns drawn labels into the commands a label printer understands, so the
// app can send them straight to the printer without a computer driver.
//
// TSPL is spoken by most low-cost label printers (Xprinter, HPRT, iDPRT,
// Gprinter, Munbyn and their rebrands). DeTong printers (LD0801, P1) speak
// their own LPAPI, which is sent as rows of the same black-and-white picture. ZPL covers Zebra and
// printers that copy it. ESC/POS covers receipt-style printers in label mode.
// Every label is sent as one black-and-white picture, so the printer needs no
// fonts or barcode support of its own, and what prints matches the preview.
// Pocket Bluetooth printers (Deli, Marklife, CPCL mobiles) are in
// portablePrinterCommands.js.

import {
  PORTABLE_HEAD_DOTS,
  PORTABLE_LANGUAGES,
  POCKET_ONLY_LANGUAGES,
  buildPortablePieces,
  portablePrinterByName,
} from './portablePrinterCommands.js';

export const PRINTER_LANGUAGES = ['tspl', 'zpl', 'escpos', 'lpapi', ...PORTABLE_LANGUAGES];

// Order the test label tries them in: pocket-printer languages first, as those
// are the printers that most often arrive without a working setup.
export const LANGUAGE_TRY_ORDER = [
  'jiazi', 'fangy', 'yxq', 'yxq3', 'deli', 'l11', 'yxq1', 'yxq5', 'phomemo', 'escpos', 'cpcl', 'tspl', 'deliframe', 'zpl', 'lpapi',
];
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

// ---------- Fitting a label to the print head ----------

/**
 * Lays each row out across the whole print head, centred, the way the label
 * sits in the printer. DeTong heads are 384 dots (48 mm) wide: a 50 mm label
 * drawn at 400 dots is wider than the head, and rows of the wrong width make
 * these printers feed a blank label. Wider labels lose a little at each edge.
 */
export function fitDotsToHead(dots, headDots) {
  const head = Math.floor(Number(headDots) || 0);
  if (!head || head === dots.width) return dots;
  const rowBytes = Math.ceil(head / 8);
  const black = new Uint8Array(rowBytes * dots.height);
  // Where the label's dot 0 lands on the head (negative: cropped on the left).
  const shift = Math.floor((head - dots.width) / 2);
  for (let y = 0; y < dots.height; y += 1) {
    for (let x = 0; x < dots.width; x += 1) {
      if (!(dots.black[y * dots.rowBytes + (x >> 3)] & (0x80 >> (x & 7)))) continue;
      const target = x + shift;
      if (target < 0 || target >= head) continue;
      black[y * rowBytes + (target >> 3)] |= 0x80 >> (target & 7);
    }
  }
  return { width: head, height: dots.height, rowBytes, black };
}

// ---------- ESC/POS ----------

// DeTong printers silently drop raster jobs bigger than about 25 KB, and big
// single images come out blank. Sending each label as strips of 64 rows, with
// a pause after each, is what the open-source DeTong drivers do.
export const ESCPOS_BAND_ROWS = 64;
const ESCPOS_BAND_PAUSE_MS = 400;

/**
 * ESC/POS raster (GS v 0), one command per strip of 64 rows. 1 bits print.
 * After each label, GS FF moves to the start of the next label on printers in
 * label mode; others just feed a bit.
 */
function escposPieces(items) {
  const pieces = [{ bytes: new Uint8Array([0x1b, 0x40]), pauseMs: 0 }];
  items.forEach(({ dots, count }) => {
    const bands = [];
    for (let top = 0; top < dots.height; top += ESCPOS_BAND_ROWS) {
      const rows = Math.min(ESCPOS_BAND_ROWS, dots.height - top);
      bands.push(joinBytes([
        new Uint8Array([
          0x1d, 0x76, 0x30, 0x00,
          dots.rowBytes & 0xff, (dots.rowBytes >> 8) & 0xff,
          rows & 0xff, (rows >> 8) & 0xff,
        ]),
        dots.black.subarray(top * dots.rowBytes, (top + rows) * dots.rowBytes),
      ]));
    }
    for (let copy = 0; copy < count; copy += 1) {
      bands.forEach((bytes) => pieces.push({ bytes, pauseMs: ESCPOS_BAND_PAUSE_MS }));
      pieces.push({ bytes: new Uint8Array([0x1d, 0x0c]), pauseMs: 300 });
    }
  });
  return pieces;
}

// ---------- LPAPI (DeTong's own language) ----------

// Frames are [0x1F, command, length, data…, 0x88]. Picture rows are sent
// unframed. Matches DeTong's own JavaScript SDK (lpapi-ble) and the
// open-source P1Label driver (USB 3533:5a11, the same id as the LD0801).
const LPAPI = {
  start: 0x1f,
  end: 0x88,
  pageStart: 0x20,
  pageWidth: 0x27,
  bitmapRow: 0x2b,
  repeatRow: 0x2e,
  gapType: 0x42,
  darkness: 0x43,
  printable: 0x70,
  dpi: 0x71,
  headWidth: 0x72,
  softwareVersion: 0x7c,
  control: 0x80,
  hardwareFlags: 0x84,
};

/** Printer status codes from the printable (0x70) reply, as DeTong's SDK names them. */
export const LPAPI_STATUS = {
  32: 'noHead',
  34: 'coverOpen',
  35: 'noPaper',
  40: 'labelError',
  41: 'labelError',
  42: 'labelError',
  43: 'labelError',
  44: 'labelError',
};

/**
 * What DeTong's own SDK sends before every print, then asks whether the
 * printer is ready. Without it some DeTong printers feed blank labels.
 */
export const LPAPI_PREPARE = [
  [0x80, [0x7f]],
  [0x84, [0x01]],
  [0x80, [0x00]],
];

export function lpapiQuery(command) {
  return lpapiFrame(command);
}

/** LPAPI's length encoding: one byte below 192, else two. */
export function lpapiLength(value) {
  return value >= 192 ? [((value >> 8) | 192) & 0xff, value & 0xff] : [value];
}

export function lpapiFrame(command, data = []) {
  return new Uint8Array([LPAPI.start, command, ...lpapiLength(data.length), ...data, LPAPI.end]);
}

/** The question that asks a DeTong printer how many dots wide its head is. */
export const LPAPI_HEAD_WIDTH_QUERY = lpapiFrame(LPAPI.headWidth);
export const LPAPI_COMMANDS = LPAPI;

/**
 * Every reply packet in bytes read from a DeTong printer, as
 * `{ command, data }`. Replies are [0x1F, command, length, data…, check].
 */
export function parseLpapiReplies(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const replies = [];
  let i = 0;
  while (i < data.length - 2) {
    if (data[i] !== LPAPI.start) {
      i += 1;
      continue;
    }
    const long = data[i + 2] >= 192;
    const length = long ? ((data[i + 2] & 0x3f) << 8) | data[i + 3] : data[i + 2];
    const body = i + (long ? 4 : 3);
    if (body + length > data.length) break;
    replies.push({ command: data[i + 1], data: data.slice(body, body + length) });
    i = body + length + 1;
  }
  return replies;
}

/** A big-endian number from a reply's first bytes. */
export function lpapiNumber(data, bytes = 2) {
  let value = 0;
  for (let i = 0; i < Math.min(bytes, data?.length || 0); i += 1) value = (value << 8) | data[i];
  return value;
}

/** Reads the answer to LPAPI_HEAD_WIDTH_QUERY, or null. */
export function parseLpapiHeadWidth(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const at = data.indexOf(LPAPI.start);
  if (at < 0 || data[at + 1] !== LPAPI.headWidth) return null;
  const long = data[at + 2] >= 192;
  const length = long ? ((data[at + 2] & 0x3f) << 8) | data[at + 3] : data[at + 2];
  const body = at + (long ? 4 : 3);
  if (length < 1 || data.length < body + length) return null;
  let width = 0;
  for (let i = 0; i < Math.min(length, 2); i += 1) width = (width << 8) | data[body + i];
  return width >= 96 && width <= 2400 ? width : null;
}

/** One label as an LPAPI page: start, width, rows, then 0x0C to print it. */
function lpapiPage(dots, pageKey, options) {
  // Same order as DeTong's SDK: page start, width, gap type, darkness, rows, 0x0C.
  const parts = [
    lpapiFrame(LPAPI.pageStart, [(pageKey >> 8) & 0xff, pageKey & 0xff]),
    lpapiFrame(LPAPI.pageWidth, lpapiLength(dots.rowBytes)),
    lpapiFrame(LPAPI.gapType, [options.gapMm > 0 ? 2 : 0]),
    lpapiFrame(LPAPI.darkness, [Math.min(14, PRINT_DARKNESS[options.darkness] - 1)]),
  ];
  let blankRun = 0;
  const flushBlank = () => {
    while (blankRun > 0) {
      const step = Math.min(255, blankRun);
      parts.push(new Uint8Array([0x1b, 0x4a, step]));
      blankRun -= step;
    }
  };
  let previous = null;
  let repeats = 0;
  const flushRepeats = () => {
    // The repeat command carries (extra rows - 1).
    while (repeats > 0) {
      const step = Math.min(256, repeats);
      parts.push(new Uint8Array([LPAPI.start, LPAPI.repeatRow, ...lpapiLength(step - 1)]));
      repeats -= step;
    }
  };
  for (let y = 0; y < dots.height; y += 1) {
    const row = dots.black.subarray(y * dots.rowBytes, (y + 1) * dots.rowBytes);
    let length = row.length;
    while (length > 0 && row[length - 1] === 0) length -= 1;
    if (!length) {
      flushRepeats();
      previous = null;
      blankRun += 1;
      continue;
    }
    flushBlank();
    const trimmed = row.subarray(0, length);
    if (previous && previous.length === trimmed.length && previous.every((byte, i) => byte === trimmed[i])) {
      repeats += 1;
      continue;
    }
    flushRepeats();
    parts.push(new Uint8Array([LPAPI.start, LPAPI.bitmapRow, 0, ...lpapiLength(length)]), trimmed);
    previous = trimmed;
  }
  flushRepeats();
  flushBlank();
  parts.push(new Uint8Array([0x0c]));
  return joinBytes(parts);
}

function lpapiPieces(items, { options }) {
  const pieces = [];
  let pageKey = 1;
  items.forEach(({ dots, count }) => {
    for (let copy = 0; copy < count; copy += 1) {
      const bytes = lpapiPage(dots, pageKey, options);
      pageKey = (pageKey % 0xfffe) + 1;
      // Room to print the label before the next one arrives.
      pieces.push({ bytes, pauseMs: Math.max(500, Math.round(dots.height * 5)) });
    }
  });
  return pieces;
}

// ---------- Which language for which printer ----------

const DETONG_HEAD_DOTS = 384;

// USB makers whose printers speak DeTong's own LPAPI. 0x3533 is DeTong
// (Dothan): the LD0801 / P1 / DP27 report "CMD:LPAPI" and ignore TSPL.
const LPAPI_USB_VENDORS = new Set([0x3533]);

export function isDetongPrinter(info) {
  return info?.type === 'usb' && LPAPI_USB_VENDORS.has(Number(info.vendorId));
}

function pocketPrinter(info) {
  return info?.type === 'bluetooth' ? portablePrinterByName(info.name) : null;
}

/** The printer language to use for a connected printer, or null if unknown. */
export function languageForPrinter(info) {
  if (isDetongPrinter(info)) return 'lpapi';
  return pocketPrinter(info)?.language || null;
}

/** How many dots wide the printer's head is, when we know or can safely assume it. */
export function headDotsForPrinter(info) {
  const reported = Number(info?.headDots);
  if (reported > 0) return reported;
  if (isDetongPrinter(info)) return DETONG_HEAD_DOTS;
  return pocketPrinter(info)?.headDots || 0;
}

// 2-inch pocket printers have 384-dot (48 mm) heads; a wider picture prints blank.
const POCKET_HEAD_DOTS = 384;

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
export function buildPrinterJobPieces(rendered, printerOptions = {}, { headDots = 0 } = {}) {
  return buildPiecesFromDots(itemsFrom(rendered), { ...sizeFrom(rendered), options: printerOptions, headDots });
}

/** The whole print job as one block of bytes. */
export function buildPrinterJob(rendered, printerOptions = {}) {
  return joinBytes(buildPrinterJobPieces(rendered, printerOptions).map((piece) => piece.bytes));
}

/** As buildPrinterJobPieces, from dots already made. Pure, so it can be tested. */
export function buildPiecesFromDots(items, { widthMm, heightMm, options: rawOptions = {}, headDots = 0 }) {
  const options = normalizePrinterOptions(rawOptions);
  const context = { widthMm, heightMm, options };
  if (PORTABLE_LANGUAGES.includes(options.language)) {
    const head = headDots || PORTABLE_HEAD_DOTS[options.language] || 0;
    const fitted = items.map((item) => {
      if (head) return { ...item, dots: fitDotsToHead(item.dots, head) };
      // Head not known: only a label wider than a 2-inch head is trimmed to it.
      const tooWide = POCKET_ONLY_LANGUAGES.includes(options.language) && item.dots.width > POCKET_HEAD_DOTS;
      return tooWide ? { ...item, dots: fitDotsToHead(item.dots, POCKET_HEAD_DOTS) } : item;
    });
    return buildPortablePieces(options.language, fitted, context);
  }
  // Raster languages send whole head-wide rows; TSPL and ZPL place the picture themselves.
  const raster = options.language === 'lpapi' || options.language === 'escpos';
  // LPAPI is only spoken by DeTong printers, whose heads are 384 dots unless they told us otherwise.
  const head = headDots || (options.language === 'lpapi' ? DETONG_HEAD_DOTS : 0);
  const fitted = raster && head
    ? items.map((item) => ({ ...item, dots: fitDotsToHead(item.dots, head) }))
    : items;
  if (options.language === 'lpapi') return lpapiPieces(fitted, context);
  if (options.language === 'escpos') return escposPieces(fitted, context);
  const bytes = options.language === 'zpl' ? zplJob(items, context) : tsplJob(items, context);
  return [{ bytes, pauseMs: 0 }];
}

/** As buildPrinterJob, from dots already made. */
export function buildJobFromDots(items, size) {
  return joinBytes(buildPiecesFromDots(items, size).map((piece) => piece.bytes));
}
