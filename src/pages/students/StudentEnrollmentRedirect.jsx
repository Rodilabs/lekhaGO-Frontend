import { useCallback, useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import StudentsErrorNotice from '@/components/students/StudentsErrorNotice.jsx';
import { useStudentsModule } from '@/components/students/useStudentsModule';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';

/** A course-fee bill only knows its enrollment; find the student and open them. */
export default function StudentEnrollmentRedirect() {
  const { enrollmentId } = useParams();
  const { t } = useI18n();
  const { handleError } = useStudentsModule();
  const [target, setTarget] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const payload = await api.getStudentEnrollment(enrollmentId);
      const enrollment = payload?.enrollment || payload;
      const studentId = enrollment?.studentId || enrollment?.student?.id;
      if (studentId) setTarget(`/app/students/${studentId}`);
      else setError(t('students.detail.notFound'));
    } catch (err) {
      const message = handleError(err, t('students.detail.notFound'));
      if (message) setError(message);
    } finally {
      setLoading(false);
    }
  }, [enrollmentId, handleError, t]);

  useEffect(() => {
    load();
  }, [load]);

  if (target) return <Navigate to={target} replace />;
  if (error) return <StudentsErrorNotice title={error} onRetry={load} disabled={loading} />;
  return <p className="py-16 text-center text-sm text-secondary-500">{t('common.loading')}</p>;
}
