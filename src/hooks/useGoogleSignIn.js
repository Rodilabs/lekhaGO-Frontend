import { useCallback, useState } from 'react';
import { api } from '@/lib/api';
import { resolveGoogleAuthErrorMessage } from '@/lib/authFlow';
import { useI18n } from '@/lib/i18n.jsx';
import { useCompleteLogin } from '@/hooks/useCompleteLogin';

/**
 * Sends the Google ID token to the API.
 * - Known account: signs in like email login and goes to /app.
 * - New account: returns `signup` ({ signupToken, email, name, avatarUrl })
 *   so the page can ask the last sign-up questions.
 */
export function useGoogleSignIn() {
  const { t } = useI18n();
  const completeLogin = useCompleteLogin();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [signup, setSignup] = useState(null);

  const handleCredential = useCallback(
    async (credential) => {
      if (!credential) return;
      setBusy(true);
      setError('');
      try {
        const data = await api.google({ idToken: credential });
        if (data?.needsSignup) {
          setSignup({
            signupToken: data.signupToken,
            email: data.email || '',
            name: data.name || '',
            avatarUrl: data.avatarUrl || '',
          });
          return;
        }
        await completeLogin(data, { email: data?.user?.email || '' });
      } catch (err) {
        setError(resolveGoogleAuthErrorMessage(err, t));
      } finally {
        setBusy(false);
      }
    },
    [completeLogin, t]
  );

  /** Leave the sign-up step and show the Google button again. */
  const resetSignup = useCallback((message = '') => {
    setSignup(null);
    setError(message);
  }, []);

  return { busy, error, signup, handleCredential, resetSignup };
}
