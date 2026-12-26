import { formatMaybeDateTime } from '@/lib/dates/datetime';
import { useI18n } from '@/lib/i18n.jsx';
import { formatGb, formatGbLimit, usageBarPercent, usageTone } from '@/lib/onlineStore/storage.js';

const countFormat = new Intl.NumberFormat('en-IN');

const BAR = {
  normal: 'bg-primary',
  near: 'bg-amber-500',
  over: 'bg-rose-600',
};

/**
 * "1.2 GB of 10 GB free", a bar, the file count and when it was counted.
 * Every number comes from the server; this only formats it. Usage never
 * blocks uploads, so this is information only.
 */
export default function StorageUsage({ usage, complete = null }) {
  const { t } = useI18n();
  if (!usage) return null;
  const tone = usageTone(usage);
  const partial = complete === false;
  const used = formatGb(usage.usedBytes);
  const free = formatGbLimit(usage.freeTierBytes);
  const count = countFormat.format(Number(usage.objectCount) || 0);
  const percent = usageBarPercent(usage);

  return (
    <div className="space-y-2" id="store-storage-usage">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <p className={`font-semibold ${tone === 'over' ? 'text-rose-600 dark:text-rose-300' : 'text-ink'}`}>
          {t(partial ? 'storeStorage.usage.atLeastOfFree' : 'storeStorage.usage.ofFree', { used, free })}
        </p>
        <p className="text-xs text-secondary-500">
          {t(partial ? 'storeStorage.usage.atLeastFiles' : 'storeStorage.usage.files', { count })}
        </p>
      </div>
      <div
        className="h-2.5 w-full overflow-hidden rounded-full bg-secondary-100 dark:bg-slate-800"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
        aria-label={t('storeStorage.usage.title')}
      >
        <div className={`h-full rounded-full transition-all ${BAR[tone]}`} style={{ width: `${percent}%` }} />
      </div>
      <p className="text-xs text-secondary-500">
        {usage.checkedAt
          ? t('storeStorage.usage.counted', { when: formatMaybeDateTime(usage.checkedAt) })
          : t('storeStorage.usage.countedFromUploads')}
      </p>
      {partial ? <p className="text-xs text-secondary-500">{t('storeStorage.usage.partial')}</p> : null}
      {tone === 'near' ? <p className="text-xs font-medium text-amber-700 dark:text-amber-300">{t('storeStorage.usage.near')}</p> : null}
      {tone === 'over' ? <p className="text-xs font-medium text-rose-600 dark:text-rose-300">{t('storeStorage.usage.over')}</p> : null}
    </div>
  );
}
