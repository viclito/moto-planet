import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';

let initialized = false;

export async function ensureGoogleAuthInitialized(): Promise<void> {
  if (initialized) return;
  const webClientId = (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined)?.trim();
  if (!webClientId || webClientId.startsWith('your-google-')) {
    throw new Error('Google Sign-In is not configured. Set VITE_GOOGLE_WEB_CLIENT_ID.');
  }
  await SocialLogin.initialize({
    google: {
      webClientId,
      mode: 'online',
      redirectUrl: `${window.location.origin}/`,
      skipAuthOnlyAuthorizationAfterSignIn: true,
    } as Record<string, unknown>,
  });
  initialized = true;
}

export async function requestGoogleIdToken(): Promise<string> {
  await ensureGoogleAuthInitialized();
  const options = Capacitor.isNativePlatform() ? {} : { scopes: ['email', 'profile'] };
  const response = await SocialLogin.login({
    provider: 'google',
    options,
  });
  const result = response?.result as { idToken?: string } | undefined;
  if (!result?.idToken) {
    throw new Error('Google Sign-In did not return an ID token.');
  }
  return result.idToken;
}

export async function signOutGoogleNative(): Promise<void> {
  try {
    await SocialLogin.logout({ provider: 'google' });
  } catch {
    // Ignore on platforms where Google Sign-In was not active.
  }
}
