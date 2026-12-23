import { describe, expect, it } from 'vitest';
import { buildRasterJob, buildTestJob, packPixels } from './receiptPrinter.js';

function pixels(width, height, blackAt = []) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  blackAt.forEach(([x, y]) => {
    const offset = (y * width + x) * 4;
    data[offset] = 0;
    data[offset + 1] = 0;
    data[offset + 2] = 0;
  });
  return data;
}

describe('packPixels', () => {
  it('sets 1 for black dots, most significant bit first', () => {
    const packed = packPixels(pixels(10, 2, [[0, 0], [9, 0], [1, 1]]), 10, 2);
    expect(packed.rowBytes).toBe(2);
    expect(packed.height).toBe(2);
    expect(Array.from(packed.bits)).toEqual([0x80, 0x40, 0x40, 0x00]);
  });

  it('drops blank rows at the bottom', () => {
    const packed = packPixels(pixels(8, 5, [[3, 1]]), 8, 5);
    expect(packed.height).toBe(2);
    expect(Array.from(packed.bits)).toEqual([0x00, 0x10]);
  });

  it('treats transparent pixels as paper', () => {
    const data = new Uint8ClampedArray(8 * 1 * 4); // all zero = transparent black
    expect(packPixels(data, 8, 1).height).toBe(0);
  });
});

describe('buildRasterJob', () => {
  it('resets, sends GS v 0 bands, feeds and cuts', () => {
    const bits = new Uint8Array(2 * 3).fill(0xff);
    const job = Array.from(buildRasterJob({ rowBytes: 2, height: 3, bits }, { bandRows: 2 }));
    expect(job.slice(0, 2)).toEqual([0x1b, 0x40]);
    // First band: 2 rows.
    expect(job.slice(2, 10)).toEqual([0x1d, 0x76, 0x30, 0x00, 2, 0, 2, 0]);
    expect(job.slice(10, 14)).toEqual([0xff, 0xff, 0xff, 0xff]);
    // Second band: 1 row.
    expect(job.slice(14, 22)).toEqual([0x1d, 0x76, 0x30, 0x00, 2, 0, 1, 0]);
    expect(job.slice(22, 24)).toEqual([0xff, 0xff]);
    expect(job.slice(-7)).toEqual([0x1b, 0x64, 0x02, 0x1d, 0x56, 0x42, 0x00]);
  });

  it('leaves out the cut when asked', () => {
    const job = Array.from(buildRasterJob({ rowBytes: 1, height: 1, bits: Uint8Array.of(1) }, { cut: false }));
    expect(job.slice(-3)).toEqual([0x1b, 0x64, 0x02]);
  });
});

describe('buildTestJob', () => {
  it('prints plain text and cuts, replacing characters the printer lacks', () => {
    const job = buildTestJob(['Hi', 'नमस्ते']);
    const text = new TextDecoder().decode(job.slice(5, -10));
    expect(text.startsWith('Hi\n')).toBe(true);
    expect(text).not.toMatch(/[^\x00-\x7f]/);
    expect(Array.from(job.slice(-4))).toEqual([0x1d, 0x56, 0x42, 0x00]);
  });
});
