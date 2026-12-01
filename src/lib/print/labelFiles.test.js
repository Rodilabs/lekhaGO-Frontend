import { describe, expect, it } from 'vitest';
import { buildLabelsPdf, crc32, safeFileName, setPngDpi } from './labelFiles';

const text = (bytes) => new TextDecoder('latin1').decode(bytes);

describe('buildLabelsPdf', () => {
  const image = { width: 16, height: 2, bits: new Uint8Array([0x0f, 0xff, 0xff, 0x00]) };

  it('makes pages the exact label size and stores each picture once', async () => {
    const pdf = text(await buildLabelsPdf({
      images: [image],
      pages: [
        { width: 50, height: 25, placements: [{ image: 0, x: 0, y: 0, w: 50, h: 25 }] },
        { width: 50, height: 25, placements: [{ image: 0, x: 0, y: 0, w: 50, h: 25 }] },
      ],
    }));
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdf.match(/\/Subtype \/Image/g)).toHaveLength(1);
    expect(pdf).toContain('/Count 2');
    // 50 mm = 141.732 pt, 25 mm = 70.866 pt
    expect(pdf.match(/\/MediaBox \[0 0 141\.732 70\.866\]/g)).toHaveLength(2);
    expect(pdf).toContain('/BitsPerComponent 1');
  });

  it('writes a cross-reference table that points at each object', async () => {
    const bytes = await buildLabelsPdf({ images: [image], pages: [{ width: 30, height: 20, placements: [{ image: 0, x: 0, y: 0, w: 30, h: 20 }] }] });
    const pdf = text(bytes);
    const xrefAt = Number(pdf.match(/startxref\n(\d+)/)[1]);
    expect(pdf.slice(xrefAt, xrefAt + 4)).toBe('xref');
    const offsets = [...pdf.slice(xrefAt).matchAll(/^(\d{10}) 00000 n $/gm)].map((match) => Number(match[1]));
    offsets.forEach((offset, index) => {
      expect(pdf.slice(offset, offset + 12)).toMatch(new RegExp(`^${index + 1} 0 obj`));
    });
  });

  it('places A4 labels from the top-left corner', async () => {
    const pdf = text(await buildLabelsPdf({
      images: [image],
      pages: [{ width: 210, height: 297, placements: [{ image: 0, x: 10, y: 20, w: 50, h: 25 }] }],
    }));
    // y from the bottom: 297 - 20 - 25 = 252 mm = 714.331 pt
    expect(pdf).toContain('q 141.732 0 0 70.866 28.346 714.331 cm /Im0 Do Q');
  });
});

describe('setPngDpi', () => {
  // The smallest PNG: signature + IHDR + IEND.
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0, 0x3a, 0x7e, 0x9b, 0x55,
    0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
  ]);

  it('adds a pHYs chunk right after the header', () => {
    const out = setPngDpi(png, 203);
    expect(out.length).toBe(png.length + 21);
    expect(text(out.subarray(37, 41))).toBe('pHYs');
    const view = new DataView(out.buffer);
    expect(view.getUint32(41)).toBe(7992); // 203 dpi in dots per metre
    expect(out[49]).toBe(1);
    expect(view.getUint32(50)).toBe(crc32(out.subarray(37, 50)));
  });

  it('leaves anything that is not a PNG alone', () => {
    const junk = new Uint8Array(40);
    expect(setPngDpi(junk, 203)).toEqual(junk);
  });
});

describe('crc32 and file names', () => {
  it('matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('keeps file names simple', () => {
    expect(safeFileName('ITEM/001 brake')).toBe('ITEM-001-brake');
    expect(safeFileName('')).toBe('label');
  });
});
