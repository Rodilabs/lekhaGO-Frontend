import { describe, expect, it } from 'vitest';
import { qrMatrix, qrSvg } from './qrCode';

function hasFinderAt(matrix, top, left) {
  // 7×7: dark ring, light ring, dark 3×3 centre.
  for (let y = 0; y < 7; y += 1) {
    for (let x = 0; x < 7; x += 1) {
      const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3));
      if (matrix[top + y][left + x] !== (ring !== 2)) return false;
    }
  }
  return true;
}

describe('qrMatrix', () => {
  it('picks the smallest version that fits', () => {
    expect(qrMatrix('A')).toHaveLength(21); // version 1
    expect(qrMatrix('https://pasalmanager.com/app/scanner?s=K7P2QX&b=1')).toHaveLength(33); // version 4
    expect(qrMatrix('x'.repeat(200))).toHaveLength(57); // version 10
  });

  it('draws the three finder patterns and timing lines', () => {
    const matrix = qrMatrix('https://pasalmanager.com/app/scanner?s=K7P2QX');
    const size = matrix.length;
    expect(hasFinderAt(matrix, 0, 0)).toBe(true);
    expect(hasFinderAt(matrix, 0, size - 7)).toBe(true);
    expect(hasFinderAt(matrix, size - 7, 0)).toBe(true);
    for (let i = 8; i < size - 8; i += 1) {
      expect(matrix[6][i]).toBe(i % 2 === 0);
      expect(matrix[i][6]).toBe(i % 2 === 0);
    }
    expect(matrix[size - 8][8]).toBe(true); // the dark module
  });

  it('refuses text that is too long', () => {
    expect(() => qrMatrix('x'.repeat(300))).toThrow();
  });

  it('draws an SVG with a quiet zone', () => {
    const svg = qrSvg('A');
    expect(svg).toContain('viewBox="0 0 29 29"');
    expect(svg.startsWith('<svg')).toBe(true);
  });
});
