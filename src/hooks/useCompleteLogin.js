import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { hasUnverifiedEmail } from '@/lib/authFlow';
import { useAuth } from '@/lib/auth';
import {
  buildAppRedirectPath,
  consumeDemoIntent,
  isMarketingHost,
  setBridgeSession,
} from '@/lib/sessionBridge';
import { getBusinessId, setPendingEmailVerification } from '@/lib/storage';
import { takePairLink } from '@/lib/remoteScanner/relay';
import { findWorkspace, normalizeWorkspacePayload } from '@/lib/business/workspaces';

/**
 * Turns a login session payload (email login or a known Google account) into
 * a signed-in app session and moves the user on. Shared by Login and the
 * Google button so both paths store the same session.
 */
export function useCompleteLogin() {
  const navigate = useNavigate();
  const { setSession, switchWorkspace } = useAuth();

  return useCallback(
    async (data, { email = '', preferredBusinessId = '' } = {}) => {
      const workspaces = normalizeWorkspacePayload(data).items;
      const preferredId = preferredBusinessId || getBusinessId();
      const preferred = findWorkspace(workspaces, preferredId);
      const loginBusinessId = data.business?.id || '';
      const resolvedBusinessId = preferred?.id || loginBusinessId;
      const resolvedRole = data.role || data.user?.role || '';
      setSession(
        data.token,
        data.user,
        loginBusinessId || resolvedBusinessId,
        resolvedRole,
        data.subscription || null,
        data.business || null,
        data.businessProfile || null,
        data.accessControl || data.user?.accessControl || null,
        data
      );
      // A stale business id left over from a previous (possibly demo)
      // session must never silently hijack a fresh login into the wrong
      // workspace. Only honour the stored preference when it is one of the
      // signed-in user's own workspaces.
      if (preferred?.id && preferred.id !== loginBusinessId && typeof switchWorkspace === 'function') {
        await switchWorkspace(preferred.id);
      }
      if (hasUnverifiedEmail(data.user)) {
        setPendingEmailVerification({
          email: data.user?.email || email,
          source: 'login',
          requestOtpOnOpen: true,
          resendAvailableAt: 0,
        });
        if (resolvedRole === 'staff') {
          navigate('/app/activate-account');
          return;
        }
      }
      // Demo intent (user clicked "See demo workspace" on the landing page)
      // keeps the session on the marketing host instead of bridging to the
      // app subdomain.
      const isDemoIntent = consumeDemoIntent();
      if (isMarketingHost() && !isDemoIntent) {
        setBridgeSession({
          token: data.token,
          user: data.user,
          role: resolvedRole,
          businessId: preferred?.id || loginBusinessId || resolvedBusinessId,
          business: data.business || null,
          businessProfile: data.businessProfile || null,
          subscription: data.subscription || null,
          accessControl: data.accessControl || data.user?.accessControl || null,
          workspaces: { items: workspaces },
        });
        window.location.assign(buildAppRedirectPath(takePairLink() || '/app'));
        return;
      }
      navigate(takePairLink() || '/app');
    },
    [navigate, setSession, switchWorkspace]
  );
}
