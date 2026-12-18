import { useI18n } from '@/lib/i18n.jsx';
import { useBusinessSettings } from '@/lib/business/businessSettings.jsx';
import { todayISODate } from '@/lib/dates/datetime';
import { useReportFormat } from '@/lib/accounts/format.js';

/**
 * Business name, PAN, the report title and period: printed at the top of the
 * paper and hidden on screen, where the page header already says all this.
 */
export default function ReportPrintHeader({ title, period }) {
  const { t } = useI18n();
  const { settings } = useBusinessSettings();
  const { date } = useReportFormat();
  return (
    <div className="hidden border-b-2 border-black pb-3 text-black print:block">
      <p className="text-xl font-bold">{settings?.companyName || 'PasalManager'}</p>
      {settings?.address ? <p className="text-xs">{settings.address}</p> : null}
      {settings?.panVat ? <p className="text-xs font-semibold">{t('accounts.common.pan', { pan: settings.panVat })}</p> : null}
      <p className="mt-2 text-base font-bold">{title}</p>
      {period ? <p className="text-xs">{period}</p> : null}
      <p className="mt-1 text-[10px]">{t('accounts.common.preparedOn', { date: date(todayISODate()) })}</p>
    </div>
  );
}
