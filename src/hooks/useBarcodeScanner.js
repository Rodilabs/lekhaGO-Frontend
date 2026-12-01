import { useEffect, useRef } from 'react';
import { cleanBarcode } from '@/lib/inventory/barcode';

// A USB or Bluetooth barcode scanner behaves like a very fast keyboard: it
// types the whole code in a few milliseconds and presses Enter. People never
// type that fast, so a burst of keys ending in Enter is taken as a scan.
export const SCANNER_MAX_KEY_GAP_MS = 60;
export const SCANNER_MIN_LENGTH = 4;

const TERMINATOR_KEYS = new Set(['Enter', 'Tab']);

function isEditable(element) {
  if (!element || element === document.body) return false;
  if (element.isContentEditable) return true;
  const tag = element.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = String(element.type || 'text').toLowerCase();
  return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file', 'image'].includes(type);
}

/** Fields marked with data-barcode-input accept scans as well as typing. */
function acceptsScans(element) {
  return Boolean(element?.closest?.('[data-barcode-input]'));
}

/**
 * A small state machine that tells scanner bursts apart from typing.
 * Exported for tests; screens use the hook below.
 */
export function createScanDetector({
  maxGapMs = SCANNER_MAX_KEY_GAP_MS,
  minLength = SCANNER_MIN_LENGTH,
} = {}) {
  let buffer = '';
  let lastAt = 0;

  return {
    /** Returns the scanned code when this key ends a scan, otherwise null. */
    push(key, at) {
      const gap = at - lastAt;
      if (TERMINATOR_KEYS.has(key)) {
        const code = buffer;
        const fast = lastAt > 0 && gap <= maxGapMs * 2;
        buffer = '';
        lastAt = 0;
        return fast && code.length >= minLength ? code : null;
      }
      if (typeof key !== 'string' || key.length !== 1) return null;
      buffer = lastAt > 0 && gap <= maxGapMs ? buffer + key : key;
      lastAt = at;
      return null;
    },
    reset() {
      buffer = '';
      lastAt = 0;
    },
  };
}

/**
 * Calls `onScan(code)` when a hardware scanner scans a barcode on this screen.
 *
 * Scans are picked up when nothing is focused, or when the focused field has
 * `data-barcode-input` (e.g. the POS search box). Ordinary fields such as a
 * customer name are left alone, so a scan can never type into them by
 * mistake.
 */
export default function useBarcodeScanner(onScan, { enabled = true } = {}) {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;
    const detector = createScanDetector();

    const handleKeyDown = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        detector.reset();
        return;
      }
      const target = event.target;
      if (isEditable(target) && !acceptsScans(target)) {
        detector.reset();
        return;
      }
      const code = detector.push(event.key, event.timeStamp || performance.now());
      if (code === null) return;
      const clean = cleanBarcode(code);
      if (!clean) return;
      // Stop the Enter from also pressing whatever button has focus.
      event.preventDefault();
      event.stopPropagation();
      onScanRef.current?.(clean, { source: 'scanner', target });
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [enabled]);
}
