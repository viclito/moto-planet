import { config } from './config.js';
import { HttpError } from './types.js';

export interface GoogleIdentity {
  sub: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
}

export async function verifyGoogleIdToken(idToken: string | undefined | null): Promise<GoogleIdentity> {
  if (!config.googleClientId) {
    throw new HttpError(503, 'Google Sign-In is not configured on this server.');
  }
  const clean = typeof idToken === 'string' ? idToken.trim() : '';
  if (!clean) {
    throw new HttpError(400, 'Google ID token is required.');
  }

  let response: Response;
  try {
    response = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(clean)}`,
      { method: 'GET', signal: AbortSignal.timeout(10_000) }
    );
  } catch {
    throw new HttpError(502, 'Failed to verify Google Sign-In token.');
  }

  if (!response.ok) {
    throw new HttpError(401, 'Invalid Google ID token.');
  }

  const json = (await response.json()) as Record<string, unknown>;
  const aud = String(json.aud ?? '');
  if (aud !== config.googleClientId) {
    throw new HttpError(401, 'Google token audience mismatch.');
  }

  const sub = String(json.sub ?? '');
  const email = String(json.email ?? '');
  const name = String(json.name ?? email);
  const picture = typeof json.picture === 'string' && json.picture.trim() ? json.picture : null;
  const emailVerified = String(json.email_verified ?? 'true').toLowerCase() === 'true';

  if (!sub || !email) {
    throw new HttpError(401, 'Google token missing required claims.');
  }
  if (!emailVerified) {
    throw new HttpError(401, 'Google email address is not verified.');
  }

  return {
    sub,
    email,
    displayName: name.trim() || email,
    avatarUrl: picture,
  };
}

export async function exchangeGoogleAuthCode(
  code: string | undefined | null,
  redirectUri: string | undefined | null,
  codeVerifier?: string | null
): Promise<GoogleIdentity> {
  if (!config.googleClientId || !config.googleClientSecret) {
    throw new HttpError(503, 'Google OAuth code exchange is not configured on this server.');
  }
  const cleanCode = typeof code === 'string' ? code.trim() : '';
  const cleanRedirect = typeof redirectUri === 'string' ? redirectUri.trim() : '';
  if (!cleanCode || !cleanRedirect) {
    throw new HttpError(400, 'Authorization code and redirect URI are required.');
  }

  const form = new URLSearchParams({
    code: cleanCode,
    client_id: config.googleClientId,
    client_secret: config.googleClientSecret,
    redirect_uri: cleanRedirect,
    grant_type: 'authorization_code',
  });
  if (typeof codeVerifier === 'string' && codeVerifier.trim()) {
    form.set('code_verifier', codeVerifier.trim());
  }

  let response: Response;
  try {
    response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new HttpError(502, 'Failed to exchange Google authorization code.');
  }

  if (!response.ok) {
    throw new HttpError(401, 'Failed to exchange Google authorization code.');
  }

  const json = (await response.json()) as Record<string, unknown>;
  const idToken = typeof json.id_token === 'string' ? json.id_token : '';
  if (!idToken) {
    throw new HttpError(401, 'Google token response missing id_token.');
  }
  return verifyGoogleIdToken(idToken);
}
