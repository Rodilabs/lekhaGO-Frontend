import { useEffect, useState } from 'react';
import { IdCard, Pencil } from 'lucide-react';
import Notice from '@/components/ui/Notice';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { useOptionalSnackbar } from '@/lib/snackbar.jsx';
import useSubmitOnce from '@/hooks/useSubmitOnce';
import { ID_TYPES, compact } from '@/lib/goldLoans/format';
import PhotosField, { PhotoStrip } from './PhotosField';
import { LoanDate } from './LoanBits';
import { useGoldLoansModule } from './useGoldLoansModule';

const FIELDS = ['idType', 'idNumber', 'issuedPlace', 'issuedDate', 'fatherName', 'grandfatherName', 'note'];

function toForm(kyc) {
  const source = kyc || {};
  return {
    ...Object.fromEntries(FIELDS.map((field) => [field, source[field] || ''])),
    photos: Array.isArray(source.photos) ? source.photos : [],
  };
}

/**
 * A client's ID record (citizenship, passport, licence…). Shows what is saved
 * and, for those who may manage gold loans, edits it with
 * PUT /api/gold-loans/clients/:partyId/kyc.
 */
export default function KycCard({ partyId, kyc, onSaved, compactView = false }) {
  const { t } = useI18n();
  const snackbar = useOptionalSnackbar();
  const { canManage, handleError } = useGoldLoansModule({ leaveOnAddonGone: false });
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(() => toForm(kyc));
  const [error, setError] = useState('');
  const [runOnce, saving] = useSubmitOnce();

  useEffect(() => {
    if (!editing) setForm(toForm(kyc));
  }, [kyc, editing]);

  const update = (patch) => setForm((current) => ({ ...current, ...patch }));

  const save = (event) => {
    event.preventDefault();
    runOnce(async () => {
      setError('');
      try {
        const body = compact({
          ...Object.fromEntries(FIELDS.map((field) => [field, String(form[field] || '').trim()])),
        });
        if (form.photos.length) body.photos = form.photos;
        const result = await api.saveGoldLoanClientKyc(partyId, body);
        setEditing(false);
        snackbar?.showSuccess?.(t('goldLoans.kyc.saved'));
        onSaved?.(result?.kyc ?? body);
      } catch (err) {
        const text = handleError(err);
        if (text) setError(text);
      }
    });
  };

  const hasRecord = Boolean(kyc && (kyc.idNumber || kyc.idType || kyc.fatherName || kyc.photos?.length));

  return (
    <section className="rounded-2xl border border-secondary-200/70 bg-white/80 p-4 dark:border-slate-800/60 dark:bg-slate-950/40">
      <div className="flex items-center justify-between gap-3">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <IdCard size={16} className="text-primary" aria-hidden />
          {t('goldLoans.kyc.title')}
        </h4>
        {canManage && partyId && !editing ? (
          <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setEditing(true)}>
            <Pencil size={13} />
            {hasRecord ? t('goldLoans.kyc.edit') : t('goldLoans.kyc.add')}
          </button>
        ) : null}
      </div>

      {editing ? (
        <form className="mt-3 space-y-3" onSubmit={save}>
          {error ? <Notice tone="error" title={error} /> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="kyc-id-type">{t('goldLoans.kyc.idType')}</label>
              <select id="kyc-id-type" className="input" value={form.idType} onChange={(event) => update({ idType: event.target.value })}>
                <option value="">—</option>
                {ID_TYPES.map((type) => <option key={type} value={type}>{t(`goldLoans.kyc.idTypes.${type}`)}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="kyc-id-number">{t('goldLoans.kyc.idNumber')}</label>
              <input id="kyc-id-number" className="input" maxLength={120} value={form.idNumber} onChange={(event) => update({ idNumber: event.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="kyc-issued-place">{t('goldLoans.kyc.issuedPlace')}</label>
              <input id="kyc-issued-place" className="input" maxLength={120} value={form.issuedPlace} onChange={(event) => update({ issuedPlace: event.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="kyc-issued-date">{t('goldLoans.kyc.issuedDate')}</label>
              <input id="kyc-issued-date" type="date" className="input" value={form.issuedDate} onChange={(event) => update({ issuedDate: event.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="kyc-father">{t('goldLoans.kyc.fatherName')}</label>
              <input id="kyc-father" className="input" maxLength={120} value={form.fatherName} onChange={(event) => update({ fatherName: event.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="kyc-grandfather">{t('goldLoans.kyc.grandfatherName')}</label>
              <input id="kyc-grandfather" className="input" maxLength={120} value={form.grandfatherName} onChange={(event) => update({ grandfatherName: event.target.value })} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="kyc-note">{t('goldLoans.kyc.note')}</label>
            <input id="kyc-note" className="input" maxLength={500} value={form.note} onChange={(event) => update({ note: event.target.value })} />
          </div>
          <PhotosField id="kyc-photos" label={t('goldLoans.kyc.photos')} value={form.photos} onChange={(photos) => update({ photos })} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setEditing(false)} disabled={saving}>{t('goldLoans.form.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('goldLoans.form.saving') : t('goldLoans.form.save')}</button>
          </div>
        </form>
      ) : hasRecord ? (
        <dl className={`mt-3 grid gap-x-4 gap-y-2 text-sm ${compactView ? 'grid-cols-2' : 'sm:grid-cols-3'}`}>
          {kyc.idType ? (
            <div><dt className="text-[11px] uppercase text-secondary-500">{t('goldLoans.kyc.idType')}</dt><dd className="font-medium text-ink">{t(`goldLoans.kyc.idTypes.${kyc.idType}`)}</dd></div>
          ) : null}
          {kyc.idNumber ? (
            <div><dt className="text-[11px] uppercase text-secondary-500">{t('goldLoans.kyc.idNumber')}</dt><dd className="font-medium text-ink">{kyc.idNumber}</dd></div>
          ) : null}
          {kyc.issuedPlace ? (
            <div><dt className="text-[11px] uppercase text-secondary-500">{t('goldLoans.kyc.issuedPlace')}</dt><dd className="text-ink">{kyc.issuedPlace}</dd></div>
          ) : null}
          {kyc.issuedDate ? (
            <div><dt className="text-[11px] uppercase text-secondary-500">{t('goldLoans.kyc.issuedDate')}</dt><dd className="text-ink"><LoanDate date={kyc.issuedDate} /></dd></div>
          ) : null}
          {kyc.fatherName ? (
            <div><dt className="text-[11px] uppercase text-secondary-500">{t('goldLoans.kyc.fatherName')}</dt><dd className="text-ink">{kyc.fatherName}</dd></div>
          ) : null}
          {kyc.grandfatherName ? (
            <div><dt className="text-[11px] uppercase text-secondary-500">{t('goldLoans.kyc.grandfatherName')}</dt><dd className="text-ink">{kyc.grandfatherName}</dd></div>
          ) : null}
          {kyc.note ? (
            <div className="col-span-full"><dt className="text-[11px] uppercase text-secondary-500">{t('goldLoans.kyc.note')}</dt><dd className="text-ink">{kyc.note}</dd></div>
          ) : null}
          {kyc.photos?.length ? <div className="col-span-full"><PhotoStrip photos={kyc.photos} /></div> : null}
        </dl>
      ) : (
        <p className="mt-2 text-sm text-secondary-500">{t('goldLoans.kyc.empty')}</p>
      )}
    </section>
  );
}
