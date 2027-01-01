import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import FlexibleDateInput from '@/components/form/FlexibleDateInput.jsx';
import Notice from '@/components/ui/Notice';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import useSubmitOnce from '@/hooks/useSubmitOnce';
import ItemsEditor, { draftProblem, draftToPayload, itemToDraft } from './ItemsEditor';
import { useGoldLoansModule } from './useGoldLoansModule';

/**
 * Details that move no money: the note, the due date and the pieces (edit a
 * piece, or add one to an active loan). PATCH /api/gold-loans/:id sends only
 * what changed.
 */
export default function EditLoanDialog({ isOpen, loan, onClose, onSaved }) {
  const { t } = useI18n();
  const { handleError } = useGoldLoansModule();
  const [runOnce, saving] = useSubmitOnce();
  const [note, setNote] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const canAddPieces = loan?.status === 'active';

  useEffect(() => {
    if (!isOpen || !loan) return;
    setNote(loan.note || '');
    setDueDate(loan.dueDate || '');
    setItems((loan.items || []).map(itemToDraft));
    setError('');
  }, [isOpen, loan]);

  const buildBody = () => {
    const body = {};
    if ((note || '') !== (loan.note || '')) body.note = note.trim() || null;
    if ((dueDate || '') !== (loan.dueDate || '')) body.dueDate = dueDate || null;
    const originals = new Map((loan.items || []).map((item) => [item.id, itemToDraft(item)]));
    const changed = items
      .map((draft) => {
        const payload = draftToPayload(draft);
        if (!draft.id) return payload;
        const before = originals.get(draft.id);
        if (before && JSON.stringify(draftToPayload(before)) === JSON.stringify(payload)) return null;
        // New weight or rate with the old value left as it was: let the
        // server work the value out again.
        const weightOrRateChanged = before
          && (before.netWeightGrams !== draft.netWeightGrams || before.ratePerTola !== draft.ratePerTola);
        if (weightOrRateChanged && before.value === draft.value) delete payload.value;
        return { id: draft.id, ...payload };
      })
      .filter(Boolean);
    if (changed.length) body.items = changed;
    return body;
  };

  const submit = (event) => {
    event.preventDefault();
    runOnce(async () => {
      for (const item of items) {
        const problem = draftProblem(item, t);
        if (problem) {
          setError(problem);
          return;
        }
      }
      const body = buildBody();
      if (!Object.keys(body).length) {
        onClose?.();
        return;
      }
      setError('');
      try {
        const updated = await api.updateGoldLoan(loan.id, body);
        onSaved?.(updated, t('goldLoans.edit.saved'));
        onClose?.();
      } catch (err) {
        const text = handleError(err);
        if (text) setError(text);
      }
    });
  };

  const close = () => {
    if (!saving) onClose?.();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={close}
      title={`${t('goldLoans.edit.title')} · ${loan?.loanNo || ''}`}
      size="xl"
      closeOnOverlayClick={false}
      footer={(
        <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:justify-end">
          <button type="button" className="btn-secondary min-h-[44px]" onClick={close} disabled={saving}>{t('goldLoans.form.cancel')}</button>
          <button type="submit" form="gold-loan-edit-form" className="btn-primary min-h-[44px] gap-2" disabled={saving}>
            {saving ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {saving ? t('goldLoans.form.saving') : t('goldLoans.form.save')}
          </button>
        </div>
      )}
    >
      <form id="gold-loan-edit-form" className="space-y-5" onSubmit={submit} noValidate>
        <p className="rounded-xl bg-secondary-50 px-3 py-2.5 text-sm text-secondary-600 dark:bg-slate-800/60">{t('goldLoans.edit.hint')}</p>
        {error ? <Notice tone="error" title={error} /> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="gl-edit-due">{t('goldLoans.detail.dueDate')}</label>
            <FlexibleDateInput id="gl-edit-due" value={dueDate} onChange={(event) => setDueDate(event.target.value)} disabled={saving} />
          </div>
          <div>
            <label className="label" htmlFor="gl-edit-note">{t('goldLoans.detail.note')}</label>
            <input id="gl-edit-note" className="input" maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} disabled={saving} />
          </div>
        </div>
        <div className="space-y-3">
          <p className="text-sm font-semibold text-ink">{t('goldLoans.items.title')}</p>
          <ItemsEditor
            items={items}
            onChange={setItems}
            disabled={saving}
            allowAdd={canAddPieces}
            showTotal={false}
          />
          {!canAddPieces ? null : (
            <p className="text-xs text-secondary-500">{t('goldLoans.edit.addPiece')}</p>
          )}
        </div>
      </form>
    </Dialog>
  );
}

