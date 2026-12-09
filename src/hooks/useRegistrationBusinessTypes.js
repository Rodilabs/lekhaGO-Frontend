import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { getFallbackBusinessTypes } from '@/lib/business/businessProfile';

export function getRegistrationBusinessTypes(items) {
  return Array.isArray(items)
    ? items.filter((item) => String(item?.value || '').toLowerCase() !== 'personal')
    : [];
}

/** Business types offered when creating a business workspace (never "personal"). */
export function useRegistrationBusinessTypes() {
  const [businessTypes, setBusinessTypes] = useState(() => getRegistrationBusinessTypes(getFallbackBusinessTypes()));

  useEffect(() => {
    let active = true;

    api.getBusinessTypes()
      .then((data) => {
        if (!active) return;
        const remoteItems = getRegistrationBusinessTypes(data?.items);
        setBusinessTypes(remoteItems.length ? remoteItems : getRegistrationBusinessTypes(getFallbackBusinessTypes()));
      })
      .catch(() => {
        if (!active) return;
        setBusinessTypes(getRegistrationBusinessTypes(getFallbackBusinessTypes()));
      });

    return () => {
      active = false;
    };
  }, []);

  return businessTypes;
}
