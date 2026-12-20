// Print jobs for pocket Bluetooth label printers (Deli, Marklife, LuckPrinter,
// Phomemo-style rebrands, HPRT/Zicox mobile printers). These do not speak
// TSPL: each family has its own small language. Like the others, every label
// is sent as one black-and-white picture.
//
// Sources: the open reverse-engineering notes for the Deli Q1A
// (cuicui-V5/deli-q1a-printer), the Deli XiangYinBao X1
// (laishouchao/deli-xiangyinbao-x1-reverse) and the Marklife family
// (thermal-label/marklife, tomLadder/thermoprint).
//
// Every piece is `{ bytes, pauseMs, packetBytes?, packetPauseMs? }`. The last
// two ask a Bluetooth connection to send smaller packets more slowly: these
// printers have tiny buffers and silently drop data that comes too fast.

export const PORTABLE_LANGUAGES = ['deli', 'yxq', 'cpcl', 'deliframe', 'phomemo', 'yxq3', 'yxq5', 'yxq1', 'l11'];

// Pocket printers take about 90-byte Bluetooth packets; bigger ones print nothing.
const POCKET_PACKET = { packetBytes: 90, packetPauseMs: 20 };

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

const bytes = (...values) => new Uint8Array(values);
const be16 = (value) => [(value >> 8) & 0xff, value & 0xff];
const le16 = (value) => [value & 0xff, (value >> 8) & 0xff];

/** Time for a label to come out before the next one is sent (about 40 mm/s). */
const printPause = (dots) => Math.max(400, Math.round(dots.height * 4));

/** ESC/POS raster (GS v 0) for one whole label. 1 bits print. */
function rasterCommand(dots) {
  return joinBytes([
    bytes(0x1d, 0x76, 0x30, 0x00, ...le16(dots.rowBytes), ...le16(dots.height)),
    dots.black,
  ]);
}

// ---------- Deli / LuckPrinter / Marklife pocket printers ----------

// Density: 0 light, 1 normal, 2 dark.
const DELI_DENSITY = { light: 0, normal: 1, dark: 2 };

/**
 * The sequence the Deli app sends: wake up, enable, density, align to the
 * label top, then each label as a GS v 0 picture followed by "feed to the
 * gap", then leave label mode and finish.
 */
export function deliPieces(items, { options }) {
  const gapStock = options.gapMm > 0;
  const pieces = [{
    bytes: joinBytes([
      new Uint8Array(12),
      bytes(0x10, 0xff, 0xf1, 0x03),
      bytes(0x10, 0xff, 0x10, 0x00, DELI_DENSITY[options.darkness] ?? 1),
      gapStock ? bytes(0x1f, 0x11, 0x51) : new Uint8Array(0),
    ]),
    pauseMs: 100,
    ...POCKET_PACKET,
  }];
  items.forEach(({ dots, count }) => {
    const label = rasterCommand(dots);
    for (let copy = 0; copy < count; copy += 1) {
      pieces.push({
        bytes: joinBytes([label, gapStock ? bytes(0x1d, 0x0c) : new Uint8Array(0)]),
        pauseMs: printPause(dots),
        ...POCKET_PACKET,
      });
    }
  });
  pieces.push({
    bytes: joinBytes([
      gapStock ? bytes(0x1f, 0x11, 0x50) : bytes(0x1b, 0x4a, 0x64),
      bytes(0x10, 0xff, 0xf1, 0x45),
    ]),
    pauseMs: 0,
    ...POCKET_PACKET,
  });
  return pieces;
}

// ---------- Marklife YXQ (S2, M50, Jammuk and other 2" rebrands) ----------

function adler32(data) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i += 1) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

// ---------- zlib with a 1 KB window ----------

// Fixed-Huffman deflate (RFC 1951). Marklife printers only take a 1 KB
// window: a stream with the usual 32 KB window is accepted and thrown away.
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8];
const WINDOW = 1024;

function bitWriter() {
  const out = [];
  let buffer = 0;
  let count = 0;
  const put = (value, bits) => {
    buffer |= value << count;
    count += bits;
    while (count >= 8) {
      out.push(buffer & 0xff);
      buffer >>>= 8;
      count -= 8;
    }
  };
  // Huffman codes go most significant bit first.
  const code = (value, bits) => {
    let reversed = 0;
    for (let i = 0; i < bits; i += 1) reversed |= ((value >> i) & 1) << (bits - 1 - i);
    put(reversed, bits);
  };
  const finish = () => {
    if (count > 0) out.push(buffer & 0xff);
    return new Uint8Array(out);
  };
  return { put, code, finish };
}

function literalCode(writer, value) {
  if (value < 144) writer.code(0x30 + value, 8);
  else if (value < 256) writer.code(0x190 + value - 144, 9);
  else if (value < 280) writer.code(value - 256, 7);
  else writer.code(0xc0 + value - 280, 8);
}

function lastIndexAtMost(table, value) {
  let index = table.length - 1;
  while (table[index] > value) index -= 1;
  return index;
}

export function deflateSmallWindow(data) {
  const writer = bitWriter();
  writer.put(1, 1); // last block
  writer.put(1, 2); // fixed Huffman
  const head = new Int32Array(1 << 15).fill(-1);
  const previous = new Int32Array(data.length).fill(-1);
  const hash = (i) => ((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & 0x7fff;
  const remember = (i) => {
    if (i + 2 >= data.length) return;
    const key = hash(i);
    previous[i] = head[key];
    head[key] = i;
  };
  let i = 0;
  while (i < data.length) {
    let bestLength = 0;
    let bestDistance = 0;
    if (i + 2 < data.length) {
      let candidate = head[hash(i)];
      let tries = 64;
      while (candidate >= 0 && i - candidate <= WINDOW && tries > 0) {
        let length = 0;
        while (length < 258 && i + length < data.length && data[candidate + length] === data[i + length]) length += 1;
        if (length > bestLength) {
          bestLength = length;
          bestDistance = i - candidate;
          if (length === 258) break;
        }
        candidate = previous[candidate];
        tries -= 1;
      }
    }
    if (bestLength >= 3) {
      const lengthIndex = lastIndexAtMost(LENGTH_BASE, bestLength);
      literalCode(writer, 257 + lengthIndex);
      if (LENGTH_EXTRA[lengthIndex]) writer.put(bestLength - LENGTH_BASE[lengthIndex], LENGTH_EXTRA[lengthIndex]);
      const distIndex = lastIndexAtMost(DIST_BASE, bestDistance);
      writer.code(distIndex, 5);
      if (DIST_EXTRA[distIndex]) writer.put(bestDistance - DIST_BASE[distIndex], DIST_EXTRA[distIndex]);
      for (let k = 0; k < bestLength; k += 1) remember(i + k);
      i += bestLength;
    } else {
      literalCode(writer, data[i]);
      remember(i);
      i += 1;
    }
  }
  literalCode(writer, 256);
  return writer.finish();
}

/** zlib stream with a 1 KB window (header 28 91), as Marklife's own app makes. */
export function zlibSmallWindow(data) {
  const check = adler32(data);
  return joinBytes([
    bytes(0x28, 0x91),
    deflateSmallWindow(data),
    bytes((check >>> 24) & 0xff, (check >>> 16) & 0xff, (check >>> 8) & 0xff, check & 0xff),
  ]);
}

/** Compressed raster: 1F 10, row bytes and rows (BE16), length (BE32), zlib. */
function yxqRaster(dots) {
  const packed = zlibSmallWindow(dots.black);
  const length = packed.length;
  return joinBytes([
    bytes(0x1f, 0x10, ...be16(dots.rowBytes), ...be16(dots.height),
      (length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff),
    packed,
  ]);
}

const none = new Uint8Array(0);

/**
 * The Marklife/FeiOou family. Each variant is one "protocol id" from the
 * thermal-label notes; only S2 (yxq) is confirmed on a real printer.
 * `start` runs once, `label` per copy (gets gap stock and last-copy flags),
 * `finish` once.
 */
const MARKLIFE_VARIANTS = {
  // Id 2: S2, M50, Jammuk. Confirmed.
  yxq: {
    density: { light: 3, normal: 10, dark: 14 },
    start: ({ density }) => [bytes(0x1f, 0x70, 0x01, density), bytes(0x10, 0xff, 0xf1, 0x02)],
    label: ({ raster, gap, last }) => [raster, gap ? bytes(0x1d, 0x0c) : last ? bytes(0x1b, 0x4a, 0x64) : none],
    finish: () => [bytes(0x10, 0xff, 0xf1, 0x45)],
  },
  // Ids 3 and 8: P50, T2, X2 over Bluetooth LE.
  yxq3: {
    density: { light: 3, normal: 10, dark: 14 },
    start: ({ density, gap }) => [
      gap ? bytes(0x1f, 0x80, 0x02, 0x20) : none,
      bytes(0x1f, 0x70, 0x02, density),
      new Uint8Array(6),
      bytes(0x1f, 0xc0, 0x01, 0x00),
    ],
    label: ({ raster, gap }) => [
      gap ? bytes(0x1f, 0x11, 0x51) : bytes(0x1b, 0x4a, 0x64, 0x00, 0x00),
      raster,
      gap ? bytes(0x1f, 0x12, 0x20, 0x00) : bytes(0x1f, 0x12, 0x00, 0x00),
    ],
    finish: ({ gap }) => [bytes(0x1f, 0xc0, 0x01, 0x01), gap ? bytes(0x1f, 0x11, 0x50) : bytes(0x1f, 0x11, 0x00)],
  },
  // Id 5: D210 and other positioned printers.
  yxq5: {
    density: { light: 11, normal: 13, dark: 15 },
    start: ({ density, gap }) => [
      bytes(0x1f, 0x80, 0x01, gap ? 0x30 : 0x10),
      bytes(0x1f, 0x11, 0x51, 0x00, 0x00),
      bytes(0x10, 0xff, 0x10, 0x00, 0x02),
      bytes(0x1f, 0x70, 0x01, density),
      bytes(0x10, 0xff, 0xf1, 0x03),
    ],
    label: ({ raster, gap }) => [raster, gap ? bytes(0x1d, 0x0c) : bytes(0x1b, 0x4a, 0x3c, 0x00, 0x00)],
    finish: () => [bytes(0x1f, 0x11, 0x50), bytes(0x10, 0xff, 0xfe, 0x45)],
  },
  // Id 1: S8.
  yxq1: {
    density: { light: 12, normal: 13, dark: 14 },
    start: ({ density }) => [bytes(0x1f, 0x70, 0x01, density), new Uint8Array(15), bytes(0x10, 0xff, 0xf1, 0x03)],
    label: ({ raster, gap }) => [raster, gap ? bytes(0x1d, 0x0c) : bytes(0x1b, 0x4a, 0x46)],
    finish: () => [bytes(0x10, 0xff, 0xf1, 0x45)],
  },
  // L11: P12, P15 and other narrow tape printers. Plain GS v 0 rows.
  l11: {
    density: { light: 1, normal: 2, dark: 3 },
    plainRaster: true,
    start: ({ density }) => [bytes(0x1f, 0x70, 0x02, density), new Uint8Array(15), bytes(0x10, 0xff, 0xf1, 0x02)],
    label: ({ raster, gap }) => [raster, gap ? bytes(0x1d, 0x0c) : bytes(0x1b, 0x4a, 0x64)],
    finish: () => [bytes(0x10, 0xff, 0xf1, 0x45)],
  },
};

export const MARKLIFE_LANGUAGES = Object.keys(MARKLIFE_VARIANTS);

function marklifePieces(variant, items, { options }) {
  const gap = options.gapMm > 0;
  const density = variant.density[options.darkness] ?? variant.density.normal;
  const pieces = [{ bytes: joinBytes(variant.start({ density, gap })), pauseMs: 100, ...POCKET_PACKET }];
  const total = items.reduce((sum, item) => sum + item.count, 0);
  let printed = 0;
  items.forEach(({ dots, count }) => {
    const raster = variant.plainRaster ? rasterCommand(dots) : yxqRaster(dots);
    for (let copy = 0; copy < count; copy += 1) {
      printed += 1;
      pieces.push({
        bytes: joinBytes(variant.label({ raster, gap, last: printed === total })),
        pauseMs: printPause(dots),
        ...POCKET_PACKET,
      });
    }
  });
  pieces.push({ bytes: joinBytes(variant.finish({ gap })), pauseMs: 0, ...POCKET_PACKET });
  return pieces;
}

export function yxqPieces(items, context) {
  return marklifePieces(MARKLIFE_VARIANTS.yxq, items, context);
}

// ---------- CPCL (HPRT, Zicox, Xprinter and other mobile printers) ----------

const CPCL_CONTRAST = { light: 0, normal: 1, dark: 2 };

/**
 * One CPCL page per item, with the copies in the header. The picture goes in
 * a CG (binary graphics) command, 1 bits print. FORM moves to the next label.
 */
export function cpclPieces(items, { options }) {
  return items.map(({ dots, count }) => ({
    bytes: joinBytes([
      `! 0 200 200 ${dots.height} ${count}\r\n`,
      `PAGE-WIDTH ${dots.width}\r\n`,
      `CONTRAST ${CPCL_CONTRAST[options.darkness] ?? 1}\r\n`,
      options.flip ? 'PRINT-ROTATE 180\r\n' : '',
      `CG ${dots.rowBytes} ${dots.height} 0 0 `,
      dots.black,
      '\r\n',
      options.gapMm > 0 ? 'FORM\r\n' : '',
      'PRINT\r\n',
    ]),
    pauseMs: printPause(dots) * count,
    ...POCKET_PACKET,
  }));
}

// ---------- Deli framed (XiangYinBao X1 and Deli's own 2" printers) ----------

let crcTable = null;

export function crc32(data) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// The opening frame is fixed: its check uses a private key, so it is sent as captured.
export const DELI_FRAME_HELLO = bytes(0x02, 0x18, 0x00, 0x04, 0x00, 0x21, 0x95, 0x76, 0x35, 0x1c, 0xdf, 0x44, 0x21, 0x03);
const DELI_FRAME = { status: 0x04, startPrint: 0x0c, bitmap: 0x00, flush: 0x1a };
// The Deli app sends at most 30 rows a frame; 24 leaves room.
const DELI_FRAME_ROWS = 24;

/** `02, command, sequence, length (LE16), payload, CRC32 of payload (LE32), 03`. */
export function deliFrame(command, sequence, payload = []) {
  const data = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
  const check = crc32(data);
  return joinBytes([
    bytes(0x02, command, sequence & 0xff, ...le16(data.length)),
    data,
    bytes(check & 0xff, (check >>> 8) & 0xff, (check >>> 16) & 0xff, (check >>> 24) & 0xff, 0x03),
  ]);
}

/**
 * Hello, status, start, then each label in strips of 24 rows and a flush that
 * prints it and feeds 240 dots, as the Deli app does. The head is 384 dots,
 * so rows must already be 48 bytes wide.
 */
export function deliFramePieces(items) {
  // Sent with replies expected, so no packet override: the connection waits for each write.
  let sequence = 1;
  const next = () => {
    const value = sequence;
    sequence = (sequence + 1) & 0xff;
    return value;
  };
  const pieces = [
    { bytes: DELI_FRAME_HELLO, pauseMs: 500 },
    { bytes: deliFrame(DELI_FRAME.status, next(), [0x00]), pauseMs: 200 },
    { bytes: deliFrame(DELI_FRAME.startPrint, next(), [0x00]), pauseMs: 300 },
  ];
  items.forEach(({ dots, count }) => {
    for (let copy = 0; copy < count; copy += 1) {
      for (let top = 0; top < dots.height; top += DELI_FRAME_ROWS) {
        const rows = Math.min(DELI_FRAME_ROWS, dots.height - top);
        pieces.push({
          bytes: deliFrame(DELI_FRAME.bitmap, next(), dots.black.subarray(top * dots.rowBytes, (top + rows) * dots.rowBytes)),
          pauseMs: 30,
        });
      }
      pieces.push({ bytes: deliFrame(DELI_FRAME.flush, next(), [0xf0, 0x00]), pauseMs: printPause(dots) });
    }
  });
  return pieces;
}

// ---------- Phomemo-style label printers (M110, M120, M200, M220 and rebrands) ----------

const PHOMEMO_DENSITY = { light: 6, normal: 10, dark: 14 };

/**
 * Speed, density and paper type, then each label as GS v 0, then the two
 * "job done" commands, as the open-source phomemo-tools driver sends.
 */
export function phomemoPieces(items, { options }) {
  const pieces = [{
    bytes: bytes(
      0x1b, 0x4e, 0x0d, 0x05,
      0x1b, 0x4e, 0x04, PHOMEMO_DENSITY[options.darkness] ?? 10,
      // 0x0a: labels with gaps; 0x0b: continuous roll.
      0x1f, 0x11, options.gapMm > 0 ? 0x0a : 0x0b,
    ),
    pauseMs: 100,
    ...POCKET_PACKET,
  }];
  items.forEach(({ dots, count }) => {
    const label = rasterCommand(dots);
    for (let copy = 0; copy < count; copy += 1) {
      pieces.push({ bytes: label, pauseMs: printPause(dots), ...POCKET_PACKET });
    }
  });
  pieces.push({ bytes: bytes(0x1f, 0xf0, 0x05, 0x00, 0x1f, 0xf0, 0x03, 0x00), pauseMs: 0, ...POCKET_PACKET });
  return pieces;
}

// ---------- Which pocket printer is which ----------

// Bluetooth names, as the printers advertise them. Only families someone has
// confirmed on a real printer are listed; others are found with the test label.
const NAME_RULES = [
  { pattern: /^XiangYinBao/i, language: 'deliframe', headDots: 384 },
  { pattern: /^Q1A/i, language: 'deli', headDots: 96 },
  { pattern: /^(S2|JAMMUK_S2|ETZ0535|M50_BY_S2)(\b|_|$)/i, language: 'yxq', headDots: 384 },
  { pattern: /^(M110|M120|M200|M220|M221)(\b|_|-|$)/i, language: 'phomemo' },
];

/** What we know about a Bluetooth printer from its name, or null. */
export function portablePrinterByName(name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  const rule = NAME_RULES.find((item) => item.pattern.test(clean));
  return rule ? { language: rule.language, headDots: rule.headDots || 0 } : null;
}

/** Head width these languages need when the printer did not tell us. */
export const PORTABLE_HEAD_DOTS = { deliframe: 384, yxq: 384, yxq3: 384 };

// Languages only spoken by 2-inch-or-narrower pocket printers.
export const POCKET_ONLY_LANGUAGES = ['deli', 'yxq', 'yxq3', 'yxq1', 'l11', 'deliframe'];

export function buildPortablePieces(language, items, context) {
  if (language === 'deli') return deliPieces(items, context);
  if (MARKLIFE_VARIANTS[language]) return marklifePieces(MARKLIFE_VARIANTS[language], items, context);
  if (language === 'cpcl') return cpclPieces(items, context);
  if (language === 'deliframe') return deliFramePieces(items, context);
  if (language === 'phomemo') return phomemoPieces(items, context);
  return null;
}
