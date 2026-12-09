import { describe, expect, it } from 'vitest';
import {
  LPAPI_HEAD_WIDTH_QUERY,
  LPAPI_PREPARE,
  buildJobFromDots,
  buildPiecesFromDots,
  fitDotsToHead,
  headDotsForPrinter,
  languageForPrinter,
  lpapiFrame,
  lpapiLength,
  lpapiNumber,
  normalizePrinterOptions,
  parseLpapiReplies,
  parseLpapiHeadWidth,
  pixelsToDots,
} from './labelPrinterCommands';

// RGBA pixels from rows of '#' (black) and '.' (white).
function pixels(rows) {
  const width = rows[0].length;
  const data = new Uint8ClampedArray(width * rows.length * 4);
  rows.forEach((row, y) => {
    [...row].forEach((char, x) => {
      const value = char === '#' ? 0 : 255;
      data.set([value, value, value, 255], (y * width + x) * 4);
    });
  });
  return { data, width };
}

const text = (bytes) => new TextDecoder('latin1').decode(bytes);

describe('pixelsToDots', () => {
  it('packs 8 dots to a byte with black as 1', () => {
    const { data, width } = pixels(['#.......#.', '..........']);
    const dots = pixelsToDots(data, width, 10, 2, 1);
    expect(dots.rowBytes).toBe(2);
    expect([...dots.black]).toEqual([0b10000000, 0b10000000, 0, 0]);
  });

  it('shrinks a sharper picture back to printer dots', () => {
    // 3 pixels per dot: a fully black block, then a block with 1 of 9 black.
    const { data, width } = pixels([
      '####.....',
      '###......',
      '###......',
    ]);
    const dots = pixelsToDots(data, width, 3, 1, 3);
    expect(dots.width).toBe(3);
    expect(dots.black[0]).toBe(0b10000000);
    // 4 of 9 is enough for a dot: thermal heads print a little thin.
    const bolder = pixels(['######...', '####.....', '###......']);
    expect(pixelsToDots(bolder.data, bolder.width, 3, 1, 3).black[0]).toBe(0b11000000);
  });
});

describe('buildJobFromDots', () => {
  const dots = { width: 16, height: 2, rowBytes: 2, black: new Uint8Array([0xff, 0x00, 0x0f, 0xf0]) };

  it('writes a TSPL job with the label size, gap and copies', () => {
    const job = buildJobFromDots([{ dots, count: 3 }], { widthMm: 50, heightMm: 25, options: {} });
    const out = text(job);
    expect(out.startsWith('SIZE 50 mm,25 mm\r\nGAP 2 mm,0 mm\r\n')).toBe(true);
    expect(out).toContain('DENSITY 10\r\n');
    expect(out).toContain('BITMAP 0,0,2,2,0,');
    expect(out).toContain('PRINT 1,3\r\n');
    // TSPL burns 0 bits, so the picture is sent inverted.
    const start = out.indexOf('BITMAP 0,0,2,2,0,') + 'BITMAP 0,0,2,2,0,'.length;
    expect([...job.slice(start, start + 4)]).toEqual([0x00, 0xff, 0xf0, 0x0f]);
  });

  it('prints each item with its own copies', () => {
    const out = text(buildJobFromDots(
      [{ dots, count: 1 }, { dots, count: 5 }],
      { widthMm: 40, heightMm: 30, options: { gapMm: 3, darkness: 'dark', flip: true } },
    ));
    expect(out.match(/CLS/g)).toHaveLength(2);
    expect(out).toContain('PRINT 1,1\r\n');
    expect(out).toContain('PRINT 1,5\r\n');
    expect(out).toContain('GAP 3 mm,0 mm');
    expect(out).toContain('DIRECTION 0,0');
    expect(out).toContain('DENSITY 14');
  });

  it('writes ZPL with the picture as hex', () => {
    const out = text(buildJobFromDots([{ dots, count: 2 }], { widthMm: 50, heightMm: 25, options: { language: 'zpl' } }));
    expect(out).toContain('^PW16^LL2');
    expect(out).toContain('^GFA,4,4,2,FF000FF0^FS');
    expect(out).toContain('^PQ2^XZ');
  });

  it('writes ESC/POS raster in strips of 64 rows, then feeds to the next label', () => {
    const job = buildJobFromDots([{ dots, count: 2 }], { widthMm: 50, heightMm: 25, options: { language: 'escpos' } });
    expect([...job.slice(0, 10)]).toEqual([0x1b, 0x40, 0x1d, 0x76, 0x30, 0x00, 2, 0, 2, 0]);
    // init + 2 × (8 header + 4 picture + 2 next label)
    expect(job.length).toBe(2 + 2 * 14);
  });

  it('never sends a DeTong printer one big picture', () => {
    const tall = { width: 16, height: 200, rowBytes: 2, black: new Uint8Array(400) };
    const pieces = buildPiecesFromDots([{ dots: tall, count: 1 }], { widthMm: 50, heightMm: 25, options: { language: 'escpos' } });
    // init, 4 strips (64+64+64+8 rows), next label
    expect(pieces).toHaveLength(6);
    expect([...pieces[1].bytes.slice(0, 8)]).toEqual([0x1d, 0x76, 0x30, 0x00, 2, 0, 64, 0]);
    expect([...pieces[4].bytes.slice(0, 8)]).toEqual([0x1d, 0x76, 0x30, 0x00, 2, 0, 8, 0]);
    expect(pieces.slice(1, 5).every((piece) => piece.pauseMs >= 300)).toBe(true);
  });

  it('sends TSPL as one piece', () => {
    expect(buildPiecesFromDots([{ dots, count: 50 }], { widthMm: 50, heightMm: 25, options: {} })).toHaveLength(1);
  });
});

describe('normalizePrinterOptions', () => {
  it('falls back to safe values', () => {
    expect(normalizePrinterOptions({ language: 'x', gapMm: 9, darkness: 'max' })).toEqual({
      language: 'tspl',
      gapMm: 2,
      darkness: 'normal',
      flip: false,
    });
  });
});

describe('languageForPrinter', () => {
  it("uses DeTong's own LPAPI for DeTong USB printers such as the LD0801", () => {
    expect(languageForPrinter({ type: 'usb', vendorId: 0x3533, productId: 0x5a11 })).toBe('lpapi');
  });

  it('leaves other printers on the chosen language', () => {
    expect(languageForPrinter({ type: 'usb', vendorId: 0x0fe6 })).toBeNull();
    expect(languageForPrinter({ type: 'bluetooth', id: 'x' })).toBeNull();
    expect(languageForPrinter(null)).toBeNull();
  });
});

describe('fitDotsToHead', () => {
  // One row, 16 dots: dot 0 and dot 15 black.
  const row = { width: 16, height: 1, rowBytes: 2, black: new Uint8Array([0x80, 0x01]) };

  it('centres a narrow label on a wider head', () => {
    const fitted = fitDotsToHead(row, 32);
    expect(fitted.rowBytes).toBe(4);
    // shift 8: dot 0 → 8, dot 15 → 23
    expect([...fitted.black]).toEqual([0x00, 0x80, 0x01, 0x00]);
  });

  it('crops a label wider than the head evenly from both sides', () => {
    const fitted = fitDotsToHead(row, 8);
    expect(fitted.rowBytes).toBe(1);
    // shift -4: dots 4..11 kept, both black edge dots dropped
    expect([...fitted.black]).toEqual([0x00]);
  });

  it('leaves a label alone when it already matches', () => {
    expect(fitDotsToHead(row, 16)).toBe(row);
    expect(fitDotsToHead(row, 0)).toBe(row);
  });
});

describe('LPAPI (DeTong)', () => {
  it('frames commands as 1F, command, length, data, 88', () => {
    expect([...lpapiFrame(32, [0x00, 0x7b])]).toEqual([0x1f, 0x20, 0x02, 0x00, 0x7b, 0x88]);
    expect([...LPAPI_HEAD_WIDTH_QUERY]).toEqual([0x1f, 0x72, 0x00, 0x88]);
    expect(lpapiLength(48)).toEqual([48]);
    expect(lpapiLength(400)).toEqual([0xc1, 0x90]);
  });

  it('reads the head width the printer reports', () => {
    expect(parseLpapiHeadWidth(new Uint8Array([0x1f, 0x72, 0x02, 0x01, 0x80, 0x00]))).toBe(384);
    expect(parseLpapiHeadWidth(new Uint8Array([0x00, 0x1f, 0x72, 0x02, 0x02, 0x40, 0x00]))).toBe(576);
    expect(parseLpapiHeadWidth(new Uint8Array([0x1f, 0x71, 0x02, 0x00, 0xcb]))).toBeNull();
    expect(parseLpapiHeadWidth(new Uint8Array([]))).toBeNull();
  });

  it("sends one page per label in DeTong's own order: start, width, gap, darkness, rows, 0x0C", () => {
    // 16 dots × 4 rows: a row, the same row again, a blank row, another row.
    const dots = { width: 16, height: 4, rowBytes: 2, black: new Uint8Array([0xf0, 0x00, 0xf0, 0x00, 0, 0, 0x0f, 0x0f]) };
    const pieces = buildPiecesFromDots([{ dots, count: 2 }], {
      widthMm: 50, heightMm: 25, headDots: 16, options: { language: 'lpapi', gapMm: 2, darkness: 'normal' },
    });
    expect(pieces).toHaveLength(2);
    expect([...pieces[0].bytes]).toEqual([
      0x1f, 0x20, 0x02, 0x00, 0x01, 0x88, // page start, key 1
      0x1f, 0x27, 0x01, 0x02, 0x88, // 2 bytes a row
      0x1f, 0x42, 0x01, 0x02, 0x88, // die-cut labels with a gap
      0x1f, 0x43, 0x01, 0x09, 0x88, // darkness (SDK sends level - 1)
      0x1f, 0x2b, 0x00, 0x01, 0xf0, // row, trailing zero byte trimmed
      0x1f, 0x2e, 0x00, // same row once more
      0x1b, 0x4a, 0x01, // one blank row
      0x1f, 0x2b, 0x00, 0x02, 0x0f, 0x0f, // last row
      0x0c, // print the page
    ]);
    expect(pieces[1].bytes[4]).toBe(0x02); // the next page has its own key
    expect(pieces[0].pauseMs).toBeGreaterThanOrEqual(500);
  });

  it('fits DeTong labels to a 384-dot head when the printer did not say', () => {
    const wide = { width: 400, height: 1, rowBytes: 50, black: new Uint8Array(50) };
    const [page] = buildPiecesFromDots([{ dots: wide, count: 1 }], { widthMm: 50, heightMm: 25, options: { language: 'lpapi' } });
    // page width frame says 48 bytes a row
    expect([...page.bytes.slice(6, 11)]).toEqual([0x1f, 0x27, 0x01, 48, 0x88]);
  });

  it('reads every reply packet the printer sends back', () => {
    const replies = parseLpapiReplies(new Uint8Array([
      0x1f, 0x70, 0x01, 0x00, 0x88, // printable: ready
      0x1f, 0x72, 0x02, 0x01, 0x80, 0x5c, // head width 384, computed check byte
    ]));
    expect(replies.map((reply) => reply.command)).toEqual([0x70, 0x72]);
    expect(lpapiNumber(replies[1].data)).toBe(384);
  });

  it('starts with the same exchange as DeTong\'s own SDK', () => {
    expect(LPAPI_PREPARE).toEqual([[0x80, [0x7f]], [0x84, [0x01]], [0x80, [0x00]]]);
  });

  it('knows the head width of a DeTong printer', () => {
    expect(headDotsForPrinter({ type: 'usb', vendorId: 0x3533 })).toBe(384);
    expect(headDotsForPrinter({ type: 'usb', vendorId: 0x3533, headDots: 576 })).toBe(576);
    expect(headDotsForPrinter({ type: 'usb', vendorId: 0x0fe6 })).toBe(0);
  });
});
