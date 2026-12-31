import { Navigate } from 'react-router-dom';
import { useI18n } from '@/lib/i18n.jsx';
import { useGoldLoansModule } from './useGoldLoansModule';

/** Guard for /app/gold-loans/*: the add-on must be on and goldLoans: view given. */
export default function GoldLoansRoute({ children }) {
  const { t } = useI18n();
  const { enabled, canView } = useGoldLoansModule();

  if (!enabled) return <Navigate to="/app" replace />;
  if (canView) return children;

  return (
    <Navigate
      to="/app"
      replace
      state={{
        notice: {
          title: t('appAccess.permissionRedirectTitle'),
          description: t('appAccess.permissionRedirectDescription', { feature: t('goldLoans.title') }),
          tone: 'warn',
        },
      }}
    />
  );
}
