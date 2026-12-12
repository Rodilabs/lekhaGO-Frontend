import { Check } from 'lucide-react';

/**
 * Numbered steps across the top of a long form. Every step can be opened at
 * any time (a form, not a locked wizard); a step marked `error` shows red so
 * the person can see where to look.
 *
 * steps: [{ id, title, hint?, done?, error? }]
 */
export default function Stepper({ steps = [], current, onSelect, label }) {
  const currentIndex = Math.max(0, steps.findIndex((step) => step.id === current));
  return (
    <nav aria-label={label} className="-mx-1 overflow-x-auto px-1 pb-1">
      <ol className="flex min-w-max items-stretch gap-1.5 sm:min-w-0">
        {steps.map((step, index) => {
          const active = step.id === current;
          const passed = index < currentIndex || step.done;
          const tone = step.error
            ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300'
            : active
              ? 'border-primary bg-primary/10 text-ink ring-1 ring-primary/30'
              : 'border-secondary-200 bg-white text-secondary-600 hover:border-primary/50 dark:border-slate-800 dark:bg-slate-900/40';
          const badge = step.error
            ? 'bg-rose-600 text-white'
            : active
              ? 'bg-primary text-white'
              : passed
                ? 'bg-emerald-600 text-white'
                : 'bg-secondary-100 text-secondary-600 dark:bg-slate-800 dark:text-secondary-300';
          return (
            <li key={step.id} className="flex-1 sm:min-w-0">
              <button
                id={`stepper-${step.id}`}
                type="button"
                aria-current={active ? 'step' : undefined}
                onClick={() => onSelect?.(step.id)}
                className={`flex h-full w-full items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition ${tone}`}
              >
                <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${badge}`}>
                  {passed && !active && !step.error ? <Check size={14} /> : index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{step.title}</span>
                  {step.hint ? (
                    <span className="block truncate text-[11px] text-secondary-500">{step.hint}</span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
