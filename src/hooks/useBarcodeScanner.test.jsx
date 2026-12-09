import { describe, expect, it, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import useBarcodeScanner, { createScanDetector } from './useBarcodeScanner';

function typeKeys(target, keys, gapMs) {
  let at = 1000;
  keys.forEach((key) => {
    at += gapMs;
    fireEvent.keyDown(target, { key, timeStamp: at });
  });
}

describe('createScanDetector', () => {
  it('reads a fast burst ending in Enter as a scan', () => {
    const detector = createScanDetector();
    let at = 0;
    let result = null;
    for (const key of [...'8901234567892', 'Enter']) {
      at += 8;
      result = detector.push(key, at);
    }
    expect(result).toBe('8901234567892');
  });

  it('ignores normal typing', () => {
    const detector = createScanDetector();
    let at = 0;
    let result = null;
    for (const key of [...'ITEM', 'Enter']) {
      at += 180;
      result = detector.push(key, at);
    }
    expect(result).toBeNull();
  });

  it('ignores codes that are too short', () => {
    const detector = createScanDetector();
    expect(detector.push('1', 5)).toBeNull();
    expect(detector.push('2', 10)).toBeNull();
    expect(detector.push('Enter', 15)).toBeNull();
  });

  it('starts over after a pause in the middle', () => {
    const detector = createScanDetector();
    detector.push('9', 5);
    detector.push('9', 10);
    // A long pause, then a real scan.
    let at = 2000;
    let result = null;
    for (const key of [...'ABCD1234', 'Enter']) {
      at += 10;
      result = detector.push(key, at);
    }
    expect(result).toBe('ABCD1234');
  });
});

function Harness({ onScan }) {
  useBarcodeScanner(onScan);
  return (
    <div>
      <input aria-label="name" />
      <input aria-label="search" data-barcode-input />
    </div>
  );
}

describe('useBarcodeScanner', () => {
  it('calls onScan when nothing is focused', () => {
    const onScan = vi.fn();
    render(<Harness onScan={onScan} />);
    typeKeys(document.body, [...'ITEM-001', 'Enter'], 10);
    expect(onScan).toHaveBeenCalledWith('ITEM-001', expect.objectContaining({ source: 'scanner' }));
  });

  it('accepts scans in a field marked for barcodes', () => {
    const onScan = vi.fn();
    const { getByLabelText } = render(<Harness onScan={onScan} />);
    typeKeys(getByLabelText('search'), [...'4006381333931', 'Enter'], 10);
    expect(onScan).toHaveBeenCalledWith('4006381333931', expect.anything());
  });

  it('leaves ordinary text fields alone', () => {
    const onScan = vi.fn();
    const { getByLabelText } = render(<Harness onScan={onScan} />);
    typeKeys(getByLabelText('name'), [...'4006381333931', 'Enter'], 10);
    expect(onScan).not.toHaveBeenCalled();
  });
});
