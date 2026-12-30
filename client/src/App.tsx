import { useEffect, useState } from 'react';
import { SignInScreen } from './components/SignInScreen';
import { Dashboard } from './components/Dashboard';
import {
  clearAuthSession,
  fetchCurrentUser,
  loadSavedAuthSession,
  saveAuthSession,
  type AuthSession,
} from './net/motoNet';
import { signOutGoogleNative } from './net/googleAuth';

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadSavedAuthSession());

  useEffect(() => {
    if (!session) return;
    let active = true;
    fetchCurrentUser(session.accessToken)
      .then((freshUser) => {
        if (!active) return;
        setSession((prev) => {
          if (!prev) return prev;
          const updated: AuthSession = { ...prev, user: freshUser };
          const remembered = Boolean(window.localStorage.getItem('app_auth_session'));
          saveAuthSession(updated, remembered);
          return updated;
        });
      })
      .catch(() => {
        if (!active) return;
        clearAuthSession();
        void signOutGoogleNative();
        setSession(null);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.accessToken]);

  function handleAuthenticated(nextSession: AuthSession, rememberMe: boolean) {
    saveAuthSession(nextSession, rememberMe);
    setSession(nextSession);
  }

  function handleSignOut() {
    clearAuthSession();
    void signOutGoogleNative();
    setSession(null);
  }

  if (!session) {
    return <SignInScreen onAuthenticated={handleAuthenticated} />;
  }

  return <Dashboard session={session} onSignOut={handleSignOut} />;
}
