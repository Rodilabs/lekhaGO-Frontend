import { NavLink } from 'react-router-dom';
import { BookOpenCheck, ClipboardList, Landmark, Scale, Table2, WalletCards } from 'lucide-react';
import { useI18n } from '@/lib/i18n.jsx';
import { useAccountsReportAccess } from '@/lib/accounts/access.js';

export const ACCOUNTS_REPORT_ROUTES = [
  { key: 'trading', path: '/app/reports/trading-account', labelKey: 'accounts.menu.tradingAccount', icon: BookOpenCheck, need: 'statements' },
  { key: 'profitLoss', path: '/app/reports/profit-loss', labelKey: 'accounts.menu.profitLoss', icon: Scale, need: 'statements' },
  { key: 'balanceSheet', path: '/app/reports/balance-sheet', labelKey: 'accounts.menu.balanceSheet', icon: Landmark, need: 'statements' },
  { key: 'itemParty', path: '/app/reports/item-party', labelKey: 'accounts.menu.itemParty', icon: Table2, need: 'itemParty' },
  { key: 'payments', path: '/app/reports/bill-payments', labelKey: 'accounts.menu.paymentRegister', icon: WalletCards, need: 'payments' },
];

export function useVisibleAccountsRoutes() {
  const access = useAccountsReportAccess();
  return ACCOUNTS_REPORT_ROUTES.filter((route) => access[route.need]);
}

/**
 * The "Accounts" group of the Reports menu. Each report shows only to people
 * allowed to see it; with nothing to show, the group is left out entirely.
 */
export default function AccountsReportLinks({ className = '', statementSearch = '' }) {
  const { t } = useI18n();
  const routes = useVisibleAccountsRoutes();
  if (!routes.length) return null;

  return (
    <nav aria-label={t('accounts.group')} className={`flex flex-wrap items-center gap-2 print:hidden ${className}`.trim()}>
      <span className="inline-flex items-center gap-1.5 pr-1 text-[11px] font-bold uppercase tracking-[0.16em] text-secondary-400">
        <ClipboardList size={13} aria-hidden />
        {t('accounts.group')}
      </span>
      {routes.map(({ key, path, labelKey, icon: Icon, need }) => (
        <NavLink
          key={key}
          // The three statements share one period, so moving between them keeps it.
          to={need === 'statements' && statementSearch ? `${path}${statementSearch}` : path}
          className={({ isActive }) => `inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
            isActive
              ? 'border-primary bg-primary text-white shadow-sm'
              : 'border-secondary-200 bg-white text-secondary-700 hover:border-primary/50 hover:text-primary dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          <Icon size={14} aria-hidden />
          {t(labelKey)}
        </NavLink>
      ))}
    </nav>
  );
}
