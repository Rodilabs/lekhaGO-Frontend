import { formatRupees } from '@/lib/money/priceCheck.js';

/**
 * The typed price as rupees with Nepali grouping ("Rs 2,00,000"), shown
 * under a price box while typing so a missing zero is easy to spot.
 */
export default function RupeeHint({ value, paisa = false, id, className = '' }) {
  const text = formatRupees(value, { paisa });
  if (!text) return null;
  return (
    <p id={id} className={`mt-1 text-[11px] font-semibold tabular-nums text-secondary-600 dark:text-secondary-300 ${className}`} aria-live="polite">
      {text}
    </p>
  );
}
