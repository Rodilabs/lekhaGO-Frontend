import { useSyncExternalStore } from 'react';
import { useBusinessSettings } from '@/lib/business/businessSettings';
import {
  getGoldLoansAddonVersion,
  hasGoldLoansAddon,
  subscribeGoldLoansAddon,
} from './access.js';

/** Re-renders when the add-on is found switched off (403 ADDON_REQUIRED). */
export function useGoldLoansAddonVersion() {
  return useSyncExternalStore(subscribeGoldLoansAddon, getGoldLoansAddonVersion, getGoldLoansAddonVersion);
}

/** Whether this business has the Gold loans add-on right now. */
export function useGoldLoansEnabled() {
  useGoldLoansAddonVersion();
  const { businessProfile } = useBusinessSettings();
  return hasGoldLoansAddon(businessProfile);
}
