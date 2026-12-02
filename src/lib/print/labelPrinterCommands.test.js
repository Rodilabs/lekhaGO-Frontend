import { describe, expect, it } from 'vitest';
import {
  buildJobFromDots,
  buildPiecesFromDots,
  languageForPrinter,
  normalizePrinterOptions,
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

  it('writes ESC/POS raster once per copy', () => {
    const job = buildJobFromDots([{ dots, count: 2 }], { widthMm: 50, heightMm: 25, options: { language: 'escpos' } });
    expect([...job.slice(0, 10)]).toEqual([0x1b, 0x40, 0x1d, 0x76, 0x30, 0x00, 2, 0, 2, 0]);
    // init + 2 × (8 header + 4 picture + 2 next label)
    expect(job.length).toBe(2 + 2 * 14);
  });

  it('sends ESC/POS one label at a time with a pause, so small printers keep up', () => {
    const tall = { width: 16, height: 200, rowBytes: 2, black: new Uint8Array(400) };
    const pieces = buildPiecesFromDots([{ dots: tall, count: 3 }], { widthMm: 50, heightMm: 25, options: { language: 'escpos' } });
    expect(pieces).toHaveLength(4);
    expect([...pieces[0].bytes]).toEqual([0x1b, 0x40]);
    expect(pieces[1].bytes.length).toBe(8 + 400 + 2);
    expect(pieces[1].pauseMs).toBeGreaterThanOrEqual(1000);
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
  it('uses ESC/POS for DeTong USB printers such as the LD0801', () => {
    expect(languageForPrinter({ type: 'usb', vendorId: 0x3533, productId: 0x5a11 })).toBe('escpos');
  });

  it('leaves other printers on the chosen language', () => {
    expect(languageForPrinter({ type: 'usb', vendorId: 0x0fe6 })).toBeNull();
    expect(languageForPrinter({ type: 'bluetooth', id: 'x' })).toBeNull();
    expect(languageForPrinter(null)).toBeNull();
  });
});
