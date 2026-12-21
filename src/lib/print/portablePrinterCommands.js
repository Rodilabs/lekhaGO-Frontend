// Print jobs for pocket Bluetooth label printers (Deli, Marklife, LuckPrinter,
// Phomemo-style rebrands, HPRT/Zicox mobile printers). These do not speak
// TSPL: each family has its own small language. Like the others, every label
// is sent as one black-and-white picture.
//
// Sources: the open reverse-engineering notes for the F2 Pro / FANGY apps
// (kmakkar20213/f2print), the Deli Q1A
// (cuicui-V5/deli-q1a-printer), the Deli XiangYinBao X1
// (laishouchao/deli-xiangyinbao-x1-reverse) and the Marklife family
// (thermal-label/marklife, tomLadder/thermoprint).
//
// Every piece is `{ bytes, pauseMs, packetBytes?, packetPauseMs? }`. The last
// two ask a Bluetooth connection to send smaller packets more slowly: these
// printers have tiny buffers and silently drop data that comes too fast.

import { JIAZI_HEAD_DOTS, jiaziFeedPieces, jiaziPieces } from './jiaziPrinterCommands.js';

export const PORTABLE_LANGUAGES = ['jiazi', 'fangy', 'deli', 'yxq', 'cpcl', 'deliframe', 'phomemo', 'yxq3', 'yxq5', 'yxq1', 'l11'];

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

// ---------- Printy Bunny (FANGY: Deli S441, F2 Pro and other rebrands) ----------

// Printers set up with FANGY's apps (Printy Bunny, FxPrint, sharpfox) only take
// a label picture whose bytes have first been swapped through this fixed
// table, then compressed with a 1 KB window. The same picture without the swap
// prints stripes or nothing, and the printer answers "ER". Table and command
// order from kmakkar20213/f2print, checked on a real F2 Pro.
export const FANGY_TABLE = new Uint8Array([
  0xc2, 0x4a, 0xdd, 0x80, 0x97, 0xf7, 0x0f, 0x88, 0x5b, 0x57, 0x37, 0xec, 0x4b, 0x86, 0x6d, 0x06,
  0x3a, 0xfa, 0x18, 0x29, 0xbf, 0x28, 0x1e, 0x73, 0x12, 0xdb, 0x60, 0xb2, 0x51, 0x64, 0x16, 0xda,
  0x7d, 0xfd, 0xad, 0x3d, 0x62, 0xfb, 0x6f, 0x70, 0x15, 0x13, 0x90, 0xf6, 0xa3, 0xcb, 0xa2, 0x9e,
  0xee, 0x4c, 0x61, 0x59, 0xc8, 0x69, 0xa5, 0x0a, 0x8f, 0x96, 0x10, 0xc4, 0xd6, 0x23, 0xf2, 0x8c,
  0xbd, 0xb6, 0x50, 0xe3, 0xe5, 0x7e, 0x76, 0xca, 0x79, 0xb5, 0x01, 0x0c, 0x31, 0xd1, 0x98, 0xd2,
  0x42, 0x1c, 0xaa, 0xe4, 0x67, 0x5c, 0xe1, 0x09, 0xc5, 0x33, 0x7c, 0x08, 0x55, 0xc9, 0xe8, 0xac,
  0x1a, 0x32, 0x24, 0x68, 0x1d, 0xd9, 0xd8, 0x54, 0x63, 0x35, 0xa8, 0x74, 0xab, 0x0e, 0xcf, 0x26,
  0x27, 0xcc, 0xbb, 0x17, 0x6b, 0x87, 0x46, 0x8b, 0xc6, 0x48, 0xb4, 0xea, 0x5a, 0x20, 0x45, 0xe7,
  0x03, 0xb3, 0xa9, 0xc3, 0xce, 0x8d, 0x0d, 0x75, 0x07, 0xfc, 0x9d, 0x77, 0x3f, 0x85, 0x91, 0x38,
  0x2a, 0x8e, 0xe0, 0xc0, 0xfe, 0xed, 0x39, 0x04, 0x4e, 0xeb, 0xf3, 0xa7, 0xa6, 0x8a, 0x2f, 0xb0,
  0xf1, 0xae, 0x2e, 0x2c, 0xd4, 0x36, 0x9c, 0x9b, 0x6a, 0x82, 0x52, 0x6c, 0x5f, 0x22, 0xa1, 0xe9,
  0x9f, 0xef, 0x1b, 0x81, 0x7a, 0x49, 0x41, 0xb9, 0xff, 0xb7, 0xc1, 0x72, 0xf5, 0x40, 0xd7, 0x14,
  0x93, 0xba, 0x00, 0x83, 0x3b, 0x58, 0x78, 0xd0, 0x34, 0x5d, 0x47, 0x2d, 0x71, 0xf4, 0x84, 0x6e,
  0xc7, 0x4d, 0x4f, 0xe6, 0xa4, 0xf9, 0x3c, 0xbe, 0x66, 0x65, 0x1f, 0x19, 0xf8, 0x02, 0xdf, 0xde,
  0x92, 0x56, 0xf0, 0x43, 0x53, 0x44, 0xd3, 0x7f, 0x5e, 0xaf, 0x7b, 0x99, 0x0b, 0x95, 0x30, 0xb1,
  0xe2, 0xa0, 0x3e, 0x9a, 0xcd, 0xbc, 0x2b, 0x05, 0xdc, 0xd5, 0x11, 0x25, 0x89, 0x21, 0x94, 0xb8,
]);

/** Swaps every byte through FANGY_TABLE, then zlib with a 1 KB window. */
export function fangyCompress(data) {
  const swapped = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 1) swapped[i] = FANGY_TABLE[data[i]];
  return zlibSmallWindow(swapped);
}

const FANGY_DENSITY = { light: 0, normal: 1, dark: 2 };
// Always sent last, even after a failed send: a job left open makes the printer stop listening.
export const FANGY_STOP = bytes(0x10, 0xff, 0xf1, 0x45);

/**
 * Wake (on its own, then a pause), density, start job, paper type, then each
 * label as "align, 1F 10 picture, feed, align", then stop job. Labels with
 * gaps feed to the next gap; a continuous roll feeds 120 dots.
 */
export function fangyPieces(items, { options }) {
  const gap = options.gapMm > 0;
  const pieces = [
    { bytes: new Uint8Array(12), pauseMs: 300, ...POCKET_PACKET },
    { bytes: bytes(0x10, 0xff, 0x10, 0x00, FANGY_DENSITY[options.darkness] ?? 1), pauseMs: 300, ...POCKET_PACKET },
    { bytes: bytes(0x10, 0xff, 0xf1, 0x01, 0x1f, 0x80, 0x01, 0x10), pauseMs: 100, ...POCKET_PACKET },
  ];
  items.forEach(({ dots, count }) => {
    const packed = fangyCompress(dots.black);
    const length = packed.length;
    const label = joinBytes([
      bytes(0x1f, 0x11, 0x51),
      bytes(0x1f, 0x10, ...be16(dots.rowBytes), ...be16(dots.height),
        (length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff),
      packed,
      gap ? bytes(0x1d, 0x0c) : bytes(0x1b, 0x4a, 0x78),
      bytes(0x1f, 0x11, 0x50),
    ]);
    for (let copy = 0; copy < count; copy += 1) {
      pieces.push({ bytes: label, pauseMs: printPause(dots), ...POCKET_PACKET });
    }
  });
  pieces.push({ bytes: FANGY_STOP, pauseMs: 0, always: true, ...POCKET_PACKET });
  return pieces;
}

// ---------- Which pocket printer is which ----------

// Bluetooth names, as the printers advertise them. Only families someone has
// confirmed on a real printer are listed; others are found with the test label.
const NAME_RULES = [
  // Deli S441 / ES441 ("Ethereal") and AZ5004: Printy Bunny drives these with
  // the CPrinterSdk kit (handshake, framed commands), read from the app itself.
  { pattern: /E?S441|AZ5004/i, language: 'jiazi', headDots: JIAZI_HEAD_DOTS },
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
export const PORTABLE_HEAD_DOTS = { jiazi: JIAZI_HEAD_DOTS, fangy: 384, deliframe: 384, yxq: 384, yxq3: 384 };

// Languages only spoken by 2-inch-or-narrower pocket printers.
export const POCKET_ONLY_LANGUAGES = ['jiazi', 'fangy', 'deli', 'yxq', 'yxq3', 'yxq1', 'l11', 'deliframe'];

export function buildPortablePieces(language, items, context) {
  if (language === 'jiazi') return jiaziPieces(items, context);
  if (language === 'fangy') return fangyPieces(items, context);
  if (language === 'deli') return deliPieces(items, context);
  if (MARKLIFE_VARIANTS[language]) return marklifePieces(MARKLIFE_VARIANTS[language], items, context);
  if (language === 'cpcl') return cpclPieces(items, context);
  if (language === 'deliframe') return deliFramePieces(items, context);
  if (language === 'phomemo') return phomemoPieces(items, context);
  return null;
}

// ---------- Paper feed test ----------

/**
 * Tiny jobs that only move the paper, one per printer family. A printer that
 * prints nothing can be tried with each in turn: the one that moves the paper
 * shows the channel works and which language to pick. No labels are used.
 */
export const FEED_TESTS = [
  {
    // Deli S441 / Printy Bunny: handshake, then "feed 80 dots".
    id: 'jiazi',
    language: 'jiazi',
    pieces: jiaziFeedPieces(),
  },
  {
    id: 'fangy',
    language: 'fangy',
    pieces: [
      { bytes: new Uint8Array(12), pauseMs: 300 },
      { bytes: bytes(0x10, 0xff, 0xf1, 0x01, 0x1b, 0x4a, 0x78), pauseMs: 300 },
      { bytes: FANGY_STOP, pauseMs: 0, always: true },
    ],
  },
  {
    id: 'marklife',
    language: 'yxq',
    pieces: [
      { bytes: new Uint8Array(12), pauseMs: 300 },
      { bytes: bytes(0x10, 0xff, 0xf1, 0x03, 0x1b, 0x4a, 0x78), pauseMs: 300 },
      { bytes: bytes(0x10, 0xff, 0xf1, 0x45), pauseMs: 0, always: true },
    ],
  },
  { id: 'escpos', language: 'escpos', pieces: [{ bytes: bytes(0x1b, 0x40, 0x1b, 0x4a, 0x78), pauseMs: 0 }] },
  { id: 'gap', language: 'deli', pieces: [{ bytes: bytes(0x1d, 0x0c), pauseMs: 0 }] },
  { id: 'tspl', language: 'tspl', pieces: [{ bytes: encoder.encode('SIZE 40 mm,30 mm\r\nGAP 2 mm,0 mm\r\nFORMFEED\r\n'), pauseMs: 0 }] },
  { id: 'cpcl', language: 'cpcl', pieces: [{ bytes: encoder.encode('! 0 200 200 240 1\r\nFORM\r\nPRINT\r\n'), pauseMs: 0 }] },
  // FANGY self-test: prints the printer's own settings page on some models.
  {
    id: 'selfTest',
    language: 'fangy',
    pieces: [{ bytes: new Uint8Array(12), pauseMs: 300 }, { bytes: bytes(0x10, 0xff, 0xf9), pauseMs: 0 }],
  },
];
