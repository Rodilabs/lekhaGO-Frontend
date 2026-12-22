import { AlertTriangle } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import { useI18n } from '@/lib/i18n.jsx';
import { formatRupees } from '@/lib/money/priceCheck.js';

/** One line per problem: "Sale price for 'Black / 256GB' was Rs 2,00,000, now Rs 2,000". */
export function priceProblemText(problem, t) {
  const vars = {
    field: t(`priceCheck.fields.${problem.field}`),
    name: problem.label,
    before: formatRupees(problem.before),
    after: formatRupees(problem.after),
  };
  const key = problem.kind === 'compareAt' ? 'compareAt' : 'drop';
  return t(`priceCheck.${problem.label ? key : `${key}NoName`}`, vars);
}

/**
 * Asks before saving prices that look like typos. Never blocks: "Save anyway"
 * saves exactly what was typed.
 */
export default function PriceCheckDialog({ problems = [], onGoBack, onSaveAnyway }) {
  const { t } = useI18n();
  return (
    <Dialog
      isOpen={problems.length > 0}
      onClose={onGoBack}
      title={t('priceCheck.title')}
      size="sm"
      footer={(
        <>
          <button id="price-check-go-back" type="button" className="btn-secondary w-full sm:w-auto" onClick={onGoBack}>
            {t('priceCheck.goBack')}
          </button>
          <button id="price-check-save-anyway" type="button" className="btn-primary w-full sm:w-auto" onClick={onSaveAnyway}>
            {t('priceCheck.saveAnyway')}
          </button>
        </>
      )}
    >
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
          <AlertTriangle size={18} />
        </div>
        <div className="min-w-0 flex-1 space-y-2 pt-1 text-sm leading-6 text-secondary-700 dark:text-secondary-200">
          <p>{t('priceCheck.intro')}</p>
          <ul className="list-disc space-y-1 pl-5">
            {problems.map((problem, index) => (
              <li key={`${problem.field}-${problem.label}-${index}`}>{priceProblemText(problem, t)}</li>
            ))}
          </ul>
        </div>
      </div>
    </Dialog>
  );
}
