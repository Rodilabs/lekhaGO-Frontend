import { useEffect, useState } from 'react';
import { Dialog } from '../ui/Dialog.tsx';
import { useI18n } from '@/lib/i18n.jsx';
import { useReportFormat } from '@/lib/accounts/format.js';

/**
 * Lets the owner tick the expense categories that are "direct" costs. The
 * ticks start from the backend's `isDirect`, which reflects what was sent.
 */
export default function DirectExpensesDialog({ isOpen, onClose, categories = [], selected = [], onSave }) {
  const { t } = useI18n();
  const { money } = useReportFormat();
  const [ticked, setTicked] = useState(() => new Set());

  useEffect(() => {
    if (!isOpen) return;
    const chosen = new Set(selected.map((name) => String(name).toLowerCase()));
    categories.forEach((category) => {
      if (category?.isDirect) chosen.add(String(category.name).toLowerCase());
    });
    setTicked(chosen);
    // Start fresh each time it opens; later prop changes must not undo ticks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const toggle = (name) => {
    const key = String(name).toLowerCase();
    setTicked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSave = () => {
    const names = categories
      .filter((category) => ticked.has(String(category.name).toLowerCase()))
      .map((category) => category.name);
    // Keep earlier picks for categories with no spending in this period.
    const shown = new Set(categories.map((category) => String(category.name).toLowerCase()));
    const kept = selected.filter((name) => !shown.has(String(name).toLowerCase()));
    onSave([...kept, ...names]);
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={t('accounts.direct.title')}
      size="md"
      footer={(
        <>
          <button type="button" className="btn-secondary w-full sm:w-auto" onClick={onClose}>
            {t('accounts.direct.cancel')}
          </button>
          <button type="button" className="btn-primary w-full sm:w-auto" onClick={handleSave}>
            {t('accounts.direct.save')}
          </button>
        </>
      )}
    >
      <div className="space-y-4">
        <p className="text-sm text-secondary-600 dark:text-secondary-300">{t('accounts.direct.body')}</p>
        {categories.length === 0 ? (
          <p className="rounded-xl bg-mist px-3 py-4 text-center text-sm text-secondary-500 dark:bg-slate-900">
            {t('accounts.direct.empty')}
          </p>
        ) : (
          <ul className="divide-y divide-secondary-100 rounded-xl border border-secondary-200/80 dark:divide-slate-800 dark:border-slate-800">
            {categories.map((category) => {
              const key = String(category.name).toLowerCase();
              const id = `direct-expense-${category.key || key}`;
              return (
                <li key={category.key || key}>
                  <label htmlFor={id} className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 px-3 py-2">
                    <span className="flex items-center gap-3">
                      <input
                        id={id}
                        type="checkbox"
                        className="h-4 w-4 rounded border-secondary-300 text-primary focus:ring-primary"
                        checked={ticked.has(key)}
                        onChange={() => toggle(category.name)}
                      />
                      <span className="text-sm font-medium text-ink dark:text-slate-100">{category.name}</span>
                    </span>
                    <span className="text-sm tabular-nums text-secondary-600 dark:text-secondary-300">{money(category.amount)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-secondary-500">{t('accounts.direct.saved')}</p>
      </div>
    </Dialog>
  );
}
