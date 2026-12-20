import Notice from '@/components/ui/Notice';
import { useI18n } from '@/lib/i18n.jsx';

export default function StudentsErrorNotice({ title, onRetry, disabled = false }) {
  const { t } = useI18n();

  return (
    <div className="space-y-3" role="alert">
      <Notice tone="error" title={title} />
      {onRetry ? (
        <button type="button" className="btn-secondary" onClick={onRetry} disabled={disabled}>
          {t('students.retry')}
        </button>
      ) : null}
    </div>
  );
}
