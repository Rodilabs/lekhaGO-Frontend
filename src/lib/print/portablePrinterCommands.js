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

export const PORTABLE_LANGUAGES = ['deli', 'yxq', 'cpcl', 'deliframe'];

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

const YXQ_DENSITY = { light: 3, normal: 10, dark: 14 };

function adler32(data) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i += 1) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/**
 * A zlib stream these printers accept: they only take a 1 KB window (header
 * 0x28), so the data goes in stored (uncompressed) blocks, which inflate the
 * same with any window.
 */
export function zlibStored(data) {
  const parts = [bytes(0x28, 0x91)];
  const blockSize = 0xffff;
  if (!data.length) parts.push(bytes(0x01, 0x00, 0x00, 0xff, 0xff));
  for (let offset = 0; offset < data.length; offset += blockSize) {
    const block = data.subarray(offset, offset + blockSize);
    const last = offset + blockSize >= data.length ? 1 : 0;
    parts.push(bytes(last, ...le16(block.length), ...le16(~block.length & 0xffff)), block);
  }
  const check = adler32(data);
  parts.push(bytes((check >>> 24) & 0xff, (check >>> 16) & 0xff, (check >>> 8) & 0xff, check & 0xff));
  return joinBytes(parts);
}

export function yxqPieces(items, { options }) {
  const gapStock = options.gapMm > 0;
  const pieces = [{
    bytes: joinBytes([
      bytes(0x1f, 0x70, 0x01, YXQ_DENSITY[options.darkness] ?? 10),
      bytes(0x10, 0xff, 0xf1, 0x02),
    ]),
    pauseMs: 100,
    ...POCKET_PACKET,
  }];
  const total = items.reduce((sum, item) => sum + item.count, 0);
  let printed = 0;
  items.forEach(({ dots, count }) => {
    const packed = zlibStored(dots.black);
    const length = packed.length;
    const raster = joinBytes([
      bytes(0x1f, 0x10, ...be16(dots.rowBytes), ...be16(dots.height),
        (length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff),
      packed,
    ]);
    for (let copy = 0; copy < count; copy += 1) {
      printed += 1;
      // Gap stock moves to the next label; a continuous roll feeds once at the end.
      const advance = gapStock ? bytes(0x1d, 0x0c) : printed === total ? bytes(0x1b, 0x4a, 0x64) : new Uint8Array(0);
      pieces.push({ bytes: joinBytes([raster, advance]), pauseMs: printPause(dots), ...POCKET_PACKET });
    }
  });
  pieces.push({ bytes: bytes(0x10, 0xff, 0xf1, 0x45), pauseMs: 0, ...POCKET_PACKET });
  return pieces;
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

// ---------- Which pocket printer is which ----------

// Bluetooth names, as the printers advertise them. Only families someone has
// confirmed on a real printer are listed; others are found with the test label.
const NAME_RULES = [
  { pattern: /^XiangYinBao/i, language: 'deliframe', headDots: 384 },
  { pattern: /^Q1A/i, language: 'deli', headDots: 96 },
  { pattern: /^(S2|JAMMUK_S2|ETZ0535|M50_BY_S2)(\b|_|$)/i, language: 'yxq', headDots: 384 },
];

/** What we know about a Bluetooth printer from its name, or null. */
export function portablePrinterByName(name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  const rule = NAME_RULES.find((item) => item.pattern.test(clean));
  return rule ? { language: rule.language, headDots: rule.headDots } : null;
}

/** Head width these languages need when the printer did not tell us. */
export const PORTABLE_HEAD_DOTS = { deliframe: 384, yxq: 384 };

// Languages only spoken by 2-inch-or-narrower pocket printers.
export const POCKET_ONLY_LANGUAGES = ['deli', 'yxq', 'deliframe'];

export function buildPortablePieces(language, items, context) {
  if (language === 'deli') return deliPieces(items, context);
  if (language === 'yxq') return yxqPieces(items, context);
  if (language === 'cpcl') return cpclPieces(items, context);
  if (language === 'deliframe') return deliFramePieces(items, context);
  return null;
}
