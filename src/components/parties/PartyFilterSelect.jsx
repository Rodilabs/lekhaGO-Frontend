import AsyncSearchableSelect from '../form/AsyncSearchableSelect.jsx';
import Avatar from '../ui/Avatar.jsx';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n.jsx';
import { toPartyLookupOption } from '../../lib/lookups.js';

export default function PartyFilterSelect({
  value = '',
  selectedOption = null,
  onChange,
  className = '',
  type = 'both',
  placeholder,
  searchPlaceholder,
  showPhone = true,
  ariaLabel,
}) {
  const { t } = useI18n();
  const normalizedType = type && type !== 'both' ? type : undefined;

  const mapPartyOptions = (items = []) => items
    .map((party) => {
      const option = toPartyLookupOption(party);
      const name = option?.entity?.name || option?.label || '';

      return showPhone ? option : { ...option, label: name };
    })
    .filter((option) => option?.value)
    .sort((left, right) => left.label.localeCompare(right.label));

  const loadPartyOptions = async (search) => {
    const normalizedSearch = String(search || '').trim();

    if (!normalizedSearch) {
      const list = await api.listParties({
        ...(normalizedType ? { type: normalizedType } : {}),
      });
      const listItems = Array.isArray(list?.items) ? list.items : [];

      if (listItems.length > 0 || !normalizedType) {
        return mapPartyOptions(listItems);
      }

      const fallbackList = await api.listParties();
      return mapPartyOptions(Array.isArray(fallbackList?.items) ? fallbackList.items : []);
    }

    const primary = await api.lookupParties({
      search: normalizedSearch,
      ...(normalizedType ? { type: normalizedType } : {}),
      limit: 10,
    });
    const primaryItems = Array.isArray(primary?.items) ? primary.items : [];

    if (primaryItems.length > 0 || !normalizedType) {
      return mapPartyOptions(primaryItems);
    }

    const fallback = await api.lookupParties({ search: normalizedSearch, limit: 10 });
    return mapPartyOptions(Array.isArray(fallback?.items) ? fallback.items : []);
  };

  const renderPartyOption = (option) => {
    const party = option?.entity || {};
    const name = party.name || option.label;
    const phone = party.phone || '';

    return (
      <div className="flex min-w-0 items-center gap-2">
        <Avatar
          src={party.avatarUrl}
          name={name}
          size="sm"
          className="rounded-lg"
          fallbackClassName="bg-secondary-100 text-secondary-600"
        />
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{name}</p>
          {showPhone && phone ? <p className="truncate text-xs text-secondary-500">{phone}</p> : null}
        </div>
      </div>
    );
  };

  return (
    <AsyncSearchableSelect
      className={className}
      value={value}
      selectedOption={selectedOption}
      onChange={onChange}
      loadOptions={loadPartyOptions}
      placeholder={placeholder || t('services.allParties')}
      searchPlaceholder={searchPlaceholder || t('parties.searchPlaceholder')}
      noResultsLabel={t('common.noData')}
      loadingLabel={t('common.loading')}
      minQueryLength={0}
      dropdownMinWidth={320}
      renderOption={renderPartyOption}
      ariaLabel={ariaLabel || placeholder || t('services.allParties')}
    />
  );
}
