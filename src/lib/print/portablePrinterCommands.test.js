import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { canPrintBarcode } from '../inventory/barcodeSvg';
import {
  LANGUAGE_TRY_ORDER,
  PRINTER_LANGUAGES,
  buildPiecesFromDots,
  headDotsForPrinter,
  languageForPrinter,
  normalizePrinterOptions,
} from './labelPrinterCommands';
import {
  DELI_FRAME_HELLO,
  FANGY_STOP,
  FEED_TESTS,
  FANGY_TABLE,
  crc32,
  deliFrame,
  fangyCompress,
  portablePrinterByName,
  zlibSmallWindow,
} from './portablePrinterCommands';

const join = (pieces) => {
  const out = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.bytes.length, 0));
  let offset = 0;
  pieces.forEach((piece) => {
    out.set(piece.bytes, offset);
    offset += piece.bytes.length;
  });
  return out;
};
const hex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join(' ');
const indexOf = (haystack, needle) => {
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    if (needle.every((byte, j) => haystack[i + j] === byte)) return i;
  }
  return -1;
};

const dots = { width: 16, height: 2, rowBytes: 2, black: new Uint8Array([0xff, 0x00, 0x0f, 0xf0]) };
const size = (options) => ({ widthMm: 50, heightMm: 25, options });

describe('printer languages', () => {
  it('keeps the old languages first and TSPL as the default', () => {
    expect(PRINTER_LANGUAGES.slice(0, 4)).toEqual(['tspl', 'zpl', 'escpos', 'lpapi']);
    expect(normalizePrinterOptions({}).language).toBe('tspl');
    expect(normalizePrinterOptions({ language: 'deli' }).language).toBe('deli');
  });

  it('tries every language exactly once in the test', () => {
    expect([...LANGUAGE_TRY_ORDER].sort()).toEqual([...PRINTER_LANGUAGES].sort());
  });

  it('can draw the test label code', () => {
    expect(canPrintBarcode('TEST1')).toBe(true);
  });
});

describe('Deli pocket language', () => {
  const pieces = buildPiecesFromDots([{ dots, count: 2 }], size({ language: 'deli' }));
  const job = join(pieces);

  it('wakes, enables and sets density before printing', () => {
    expect(hex(job.slice(0, 12))).toBe(hex(new Uint8Array(12)));
    expect(hex(job.slice(12, 21))).toBe('10 ff f1 03 10 ff 10 00 01');
  });

  it('sends each copy as GS v 0 and feeds to the gap', () => {
    const raster = [0x1d, 0x76, 0x30, 0x00, 2, 0, 2, 0, 0xff, 0x00, 0x0f, 0xf0, 0x1d, 0x0c];
    expect(pieces).toHaveLength(4);
    expect(hex(pieces[1].bytes)).toBe(hex(raster));
    expect(hex(pieces[2].bytes)).toBe(hex(raster));
  });

  it('finishes the job and asks for small Bluetooth packets', () => {
    expect(hex(job.slice(-4))).toBe('10 ff f1 45');
    expect(pieces.every((piece) => piece.packetBytes === 90)).toBe(true);
  });

  it('trims a label wider than a 2-inch head', () => {
    const wide = { width: 400, height: 1, rowBytes: 50, black: new Uint8Array(50).fill(0xff) };
    const out = buildPiecesFromDots([{ dots: wide, count: 1 }], size({ language: 'deli' }));
    expect([...out[1].bytes.slice(4, 6)]).toEqual([48, 0]);
  });
});

describe('Marklife YXQ language', () => {
  it('sends density, enable, compressed raster, feed and stop', () => {
    const pieces = buildPiecesFromDots([{ dots, count: 1 }], size({ language: 'yxq' }));
    expect(hex(pieces[0].bytes)).toBe('1f 70 01 0a 10 ff f1 02');
    const raster = pieces[1].bytes;
    // Rows are fitted to the 384-dot head: 48 bytes wide, 2 rows.
    expect(hex(raster.slice(0, 6))).toBe('1f 10 00 30 00 02');
    const length = (raster[6] << 24) | (raster[7] << 16) | (raster[8] << 8) | raster[9];
    const packed = raster.slice(10, 10 + length);
    expect(packed[0]).toBe(0x28);
    const rows = inflateSync(packed);
    expect(rows.length).toBe(96);
    expect(hex(raster.slice(-2))).toBe('1d 0c');
    expect(hex(pieces.at(-1).bytes)).toBe('10 ff f1 45');
  });

  it('compresses with a 1 KB window that inflates back exactly', () => {
    const label = new Uint8Array(48 * 240);
    for (let y = 40; y < 200; y += 1) for (let x = 4; x < 44; x += 1) label[y * 48 + x] = (x * 7 + (y >> 3)) % 3 ? 0xff : 0x0f;
    const packed = zlibSmallWindow(label);
    expect([packed[0], packed[1]]).toEqual([0x28, 0x91]);
    // windowBits 10 rejects any back-reference further than 1 KB.
    expect(Buffer.compare(inflateSync(packed, { windowBits: 10 }), Buffer.from(label))).toBe(0);
    expect(packed.length).toBeLessThan(label.length / 4);
    const noisy = new Uint8Array(5000).map((_, i) => (i * 2654435761) >>> 24);
    expect(Buffer.compare(inflateSync(zlibSmallWindow(noisy), { windowBits: 10 }), Buffer.from(noisy))).toBe(0);
    expect(inflateSync(zlibSmallWindow(new Uint8Array(0))).length).toBe(0);
  });
});

describe('other Marklife variants', () => {
  const first = (language, options = {}) => buildPiecesFromDots([{ dots, count: 1 }], size({ language, ...options }));

  it('positioned printers start, seek the gap, print, and stop with 1F C0', () => {
    const pieces = first('yxq3');
    expect(hex(pieces[0].bytes)).toBe('1f 80 02 20 1f 70 02 0a 00 00 00 00 00 00 1f c0 01 00');
    expect(hex(pieces[1].bytes.slice(0, 5))).toBe('1f 11 51 1f 10');
    expect(hex(pieces[1].bytes.slice(-4))).toBe('1f 12 20 00');
    expect(hex(pieces.at(-1).bytes)).toBe('1f c0 01 01 1f 11 50');
  });

  it('D210-style printers set paper, retract and stop with 10 FF FE 45', () => {
    const pieces = first('yxq5');
    expect(hex(pieces[0].bytes)).toBe('1f 80 01 30 1f 11 51 00 00 10 ff 10 00 02 1f 70 01 0d 10 ff f1 03');
    expect(hex(pieces.at(-1).bytes)).toBe('1f 11 50 10 ff fe 45');
  });

  it('tape printers send plain GS v 0 rows', () => {
    const pieces = first('l11', { gapMm: 0 });
    expect(hex(pieces[0].bytes.slice(0, 4))).toBe('1f 70 02 02');
    expect(hex(pieces[0].bytes.slice(-4))).toBe('10 ff f1 02');
    expect(hex(pieces[1].bytes.slice(0, 4))).toBe('1d 76 30 00');
    expect(hex(pieces[1].bytes.slice(-3))).toBe('1b 4a 64');
  });
});

describe('Phomemo-style language', () => {
  it('sets speed, density and paper, prints GS v 0 and ends the job', () => {
    const pieces = buildPiecesFromDots([{ dots, count: 1 }], size({ language: 'phomemo' }));
    expect(hex(pieces[0].bytes)).toBe('1b 4e 0d 05 1b 4e 04 0a 1f 11 0a');
    expect(hex(pieces[1].bytes.slice(0, 8))).toBe('1d 76 30 00 02 00 02 00');
    expect(hex(pieces.at(-1).bytes)).toBe('1f f0 05 00 1f f0 03 00');
  });
});

describe('CPCL language', () => {
  it('writes one page per item with copies and a binary picture', () => {
    const pieces = buildPiecesFromDots([{ dots, count: 3 }], size({ language: 'cpcl' }));
    const text = new TextDecoder('latin1').decode(pieces[0].bytes);
    expect(text.startsWith('! 0 200 200 2 3\r\nPAGE-WIDTH 16\r\n')).toBe(true);
    expect(text).toContain('CG 2 2 0 0 ');
    expect(text.endsWith('\r\nFORM\r\nPRINT\r\n')).toBe(true);
    expect(indexOf(pieces[0].bytes, [0xff, 0x00, 0x0f, 0xf0])).toBeGreaterThan(0);
  });
});

describe('Deli framed language', () => {
  it('uses standard CRC32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('frames as 02, command, sequence, length, payload, CRC32, 03', () => {
    const frame = deliFrame(0x0c, 5, [0x00]);
    const check = crc32(new Uint8Array([0]));
    expect([...frame]).toEqual([
      0x02, 0x0c, 0x05, 0x01, 0x00, 0x00,
      check & 0xff, (check >>> 8) & 0xff, (check >>> 16) & 0xff, check >>> 24, 0x03,
    ]);
  });

  it('says hello, starts, sends 48-byte rows in strips and flushes each label', () => {
    const tall = { width: 384, height: 50, rowBytes: 48, black: new Uint8Array(48 * 50) };
    const pieces = buildPiecesFromDots([{ dots: tall, count: 1 }], size({ language: 'deliframe' }));
    expect(hex(pieces[0].bytes)).toBe(hex(DELI_FRAME_HELLO));
    expect(pieces[2].bytes[1]).toBe(0x0c);
    // 50 rows: strips of 24, 24 and 2.
    const strips = pieces.slice(3, -1);
    expect(strips.map((piece) => piece.bytes[3] | (piece.bytes[4] << 8))).toEqual([24 * 48, 24 * 48, 2 * 48]);
    expect(pieces.at(-1).bytes[1]).toBe(0x1a);
    expect(pieces.map((piece) => piece.bytes[2]).slice(1)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('Printy Bunny (FANGY) language', () => {
  const label = { width: 384, height: 3, rowBytes: 48, black: new Uint8Array(48 * 3).map((_, i) => (i * 37) & 0xff) };

  it('uses a table that swaps every byte for a different one, as the app does', () => {
    expect(FANGY_TABLE.length).toBe(256);
    expect(new Set(FANGY_TABLE).size).toBe(256);
    expect([FANGY_TABLE[0x00], FANGY_TABLE[0xff], FANGY_TABLE[0x80]]).toEqual([0xc2, 0xb8, 0x03]);
  });

  it('swaps the picture through the table, then compresses with a 1 KB window', () => {
    const packed = fangyCompress(label.black);
    expect(hex(packed.slice(0, 2))).toBe('28 91');
    const unpacked = inflateSync(packed);
    expect([...unpacked]).toEqual([...label.black].map((byte) => FANGY_TABLE[byte]));
  });

  it('wakes alone, sets density, starts the job and sends each copy, then always stops', () => {
    const pieces = buildPiecesFromDots([{ dots: label, count: 2 }], size({ language: 'fangy', gapMm: 2 }));
    expect(hex(pieces[0].bytes)).toBe(hex(new Uint8Array(12)));
    expect(pieces[0].pauseMs).toBeGreaterThanOrEqual(300);
    expect(hex(pieces[1].bytes)).toBe('10 ff 10 00 01');
    expect(hex(pieces[2].bytes)).toBe('10 ff f1 01 1f 80 01 10');
    const copies = pieces.slice(3, -1);
    expect(copies).toHaveLength(2);
    const copy = copies[0].bytes;
    const packed = fangyCompress(label.black);
    expect(hex(copy.slice(0, 15))).toBe(hex([0x1f, 0x11, 0x51, 0x1f, 0x10, 0, 48, 0, 3, 0, 0, 0, packed.length, ...packed.slice(0, 2)]));
    expect(hex(copy.slice(-5))).toBe('1d 0c 1f 11 50');
    expect(hex(pieces.at(-1).bytes)).toBe(hex(FANGY_STOP));
    expect(pieces.at(-1).always).toBe(true);
  });

  it('feeds 120 dots on a continuous roll and centres a narrow label on the 384-dot head', () => {
    const pieces = buildPiecesFromDots([{ dots, count: 1 }], size({ language: 'fangy', gapMm: 0, darkness: 'dark' }));
    expect(hex(pieces[1].bytes)).toBe('10 ff 10 00 02');
    const copy = pieces[3].bytes;
    expect(hex(copy.slice(5, 9))).toBe('00 30 00 02');
    expect(hex(copy.slice(-6))).toBe('1b 4a 78 1f 11 50');
  });
});

describe('knowing a pocket printer by its Bluetooth name', () => {
  it('recognises confirmed families', () => {
    expect(portablePrinterByName('XiangYinBao_X1_7B02')).toEqual({ language: 'deliframe', headDots: 384 });
    expect(portablePrinterByName('Q1A_SS_A21E')).toEqual({ language: 'deli', headDots: 96 });
    expect(portablePrinterByName('S2_1234')?.language).toBe('yxq');
    expect(portablePrinterByName('S441')).toEqual({ language: 'jiazi', headDots: 384 });
    expect(portablePrinterByName('Deli-ES441-A1B2')?.language).toBe('jiazi');
    expect(portablePrinterByName('AZ5004_1A2B')?.language).toBe('jiazi');
    expect(portablePrinterByName('')).toBeNull();
  });

  it('only uses the name for Bluetooth printers', () => {
    expect(languageForPrinter({ type: 'bluetooth', name: 'Q1A_SS_A21E' })).toBe('deli');
    expect(headDotsForPrinter({ type: 'bluetooth', name: 'Q1A_SS_A21E' })).toBe(96);
    expect(languageForPrinter({ type: 'serial', name: 'Q1A_SS_A21E' })).toBeNull();
    expect(languageForPrinter({ type: 'bluetooth', name: 'Printer001' })).toBeNull();
  });
});

describe('paper feed test', () => {
  it('has one small job per family, each naming a real language', () => {
    expect(new Set(FEED_TESTS.map((test) => test.id)).size).toBe(FEED_TESTS.length);
    FEED_TESTS.forEach((test) => {
      expect(PRINTER_LANGUAGES).toContain(test.language);
      expect(test.pieces.reduce((sum, piece) => sum + piece.bytes.length, 0)).toBeLessThan(80);
    });
  });

  it('closes the Printy Bunny job even if sending fails', () => {
    const fangy = FEED_TESTS.find((test) => test.id === 'fangy');
    expect(hex(fangy.pieces.at(-1).bytes)).toBe(hex(FANGY_STOP));
    expect(fangy.pieces.at(-1).always).toBe(true);
  });
});
