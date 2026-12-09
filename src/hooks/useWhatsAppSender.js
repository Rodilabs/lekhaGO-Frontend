import { useMemo } from 'react';
import { useAuth } from '@/lib/auth';
import { useBusinessSettings } from '@/lib/business/businessSettings';
import { getWhatsAppSender } from '@/lib/integrations/whatsapp.js';

// Shop name and owner name for the business picked in the Topbar.
export function useWhatsAppSender() {
  const { business, user } = useAuth();
  const { settings } = useBusinessSettings();
  return useMemo(
    () => getWhatsAppSender({ business, settings, user }),
    [business, settings, user],
  );
}
