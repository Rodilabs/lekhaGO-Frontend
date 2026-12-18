import { useState } from 'react';
import { ChevronDown, Table2 } from 'lucide-react';
import ItemPartyMiniReport from './ItemPartyMiniReport.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import { useAccountsReportAccess } from '@/lib/accounts/access.js';

/**
 * "Items bought" on the party screen: every item on this party's bills. Folded
 * until opened, so the party screen loads exactly as before.
 * Suppliers show what they sold the shop (needs purchase-price access).
 */
export default function PartyItemsSection({ party }) {
  const { t } = useI18n();
  const access = useAccountsReportAccess();
  const [open, setOpen] = useState(false);
  const type = String(party?.type || '').toLowerCase();
  const canPurchases = access.itemPartyPurchases;
  const defaultSide = type === 'supplier' && canPurchases ? 'purchases' : 'sales';
  const [side, setSide] = useState(defaultSide);

  if (!party?.id || !access.itemParty) return null;
  const activeSide = side === 'purchases' && !canPurchases ? 'sales' : side;
  const showSideSwitch = type !== 'supplier' && type !== 'customer' && canPurchases;

  return (
    <section className="rounded-2xl border border-secondary-200/70 bg-white/80 dark:border-slate-800/60 dark:bg-slate-950/40" key={party.id}>
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="flex items-center gap-2">
          <Table2 size={16} className="text-primary" aria-hidden />
          <span className="text-sm font-semibold text-ink dark:text-slate-100">
            {activeSide === 'purchases' ? t('accounts.itemParty.partyTabTitleSupplier') : t('accounts.itemParty.partyTabTitle')}
          </span>
          <span className="hidden text-xs text-secondary-400 sm:inline">{t('accounts.itemParty.partyTabHint')}</span>
        </span>
        <ChevronDown size={16} className={`shrink-0 text-secondary-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open ? (
        <div className="space-y-3 border-t border-secondary-200/70 px-4 py-3 dark:border-slate-800/60">
          {showSideSwitch ? (
            <div className="flex w-fit gap-1 rounded-xl bg-secondary-100/80 p-1 dark:bg-slate-900/80">
              {['sales', 'purchases'].map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={activeSide === value}
                  onClick={() => setSide(value)}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                    activeSide === value ? 'bg-white text-ink shadow-sm dark:bg-slate-800 dark:text-white' : 'text-secondary-500'
                  }`}
                >
                  {value === 'sales' ? t('accounts.itemParty.sideSales') : t('accounts.itemParty.sidePurchases')}
                </button>
              ))}
            </div>
          ) : null}
          <ItemPartyMiniReport
            key={`${party.id}-${activeSide}`}
            side={activeSide}
            groupBy="item"
            partyId={party.id}
            partyLabel={party.name}
          />
        </div>
      ) : null}
    </section>
  );
}
