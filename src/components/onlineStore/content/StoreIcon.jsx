import {
  BadgeCheck,
  Banknote,
  Clock,
  Headphones,
  Laptop,
  Lock,
  MapPin,
  MessageCircle,
  Phone,
  Plug,
  QrCode,
  Receipt,
  RefreshCw,
  Ruler,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Tablet,
  Truck,
  Wallet,
  Watch,
  Wrench,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n.jsx';

/** The website's icon names, drawn with the closest icon from the app's set. */
export const STORE_ICONS = Object.freeze({
  truck: Truck,
  cash: Banknote,
  wallet: Wallet,
  qr: QrCode,
  shield: ShieldCheck,
  verified: BadgeCheck,
  refresh: RefreshCw,
  tools: Wrench,
  sparkle: Sparkles,
  clock: Clock,
  pin: MapPin,
  phone: Phone,
  chat: MessageCircle,
  bag: ShoppingBag,
  ruler: Ruler,
  device: Smartphone,
  headphones: Headphones,
  laptop: Laptop,
  watch: Watch,
  tablet: Tablet,
  plug: Plug,
  receipt: Receipt,
  lock: Lock,
});

export default function StoreIcon({ name, size = 18, className = '' }) {
  const Icon = STORE_ICONS[name] || Sparkles;
  return <Icon size={size} className={className} aria-hidden="true" />;
}

/** "Map pin" for "pin"; an icon the app does not know shows its own name. */
export function useIconName() {
  const { t } = useI18n();
  return (name) => {
    const key = `storefrontContent.icons.names.${name}`;
    const label = t(key);
    return label === key ? name : label;
  };
}

/** A grid of every icon the server allows, with its name under it. */
export function IconPicker({ id, icons = [], value, onChange, disabled = false, error = '' }) {
  const { t } = useI18n();
  const iconName = useIconName();
  return (
    <div className="min-w-0">
      <p className="label" id={`${id}-label`}>
        {t('storefrontContent.fields.icon')}
        <span className="ml-1 text-rose-500" aria-hidden="true">*</span>
      </p>
      <div
        id={id}
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        tabIndex={-1}
        className={`mt-1 grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1.5 rounded-xl border p-1.5 ${
          error ? 'border-rose-400' : 'border-secondary-200 dark:border-slate-700'
        }`}
      >
        {icons.map((name) => {
          const selected = value === name;
          return (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(name)}
              className={`flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] transition ${
                selected
                  ? 'bg-primary text-white'
                  : 'text-secondary-600 hover:bg-primary/10 dark:text-secondary-300'
              } disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <StoreIcon name={name} size={20} />
              <span className="w-full truncate text-center">{iconName(name)}</span>
            </button>
          );
        })}
      </div>
      {error ? <p className="mt-1 text-xs font-medium text-rose-600" role="alert">{error}</p> : null}
    </div>
  );
}
