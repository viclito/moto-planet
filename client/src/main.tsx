import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Wrench } from 'lucide-react';
import './index.css';
import App from './App';
import { ensureGoogleAuthInitialized } from './net/googleAuth';

function isOAuthPopupCallback(): boolean {
  if (!window.opener) return false;
  const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash;
  const hashParams = new URLSearchParams(hash);
  const searchParams = new URLSearchParams(window.location.search);
  const state = hashParams.get('state') ?? searchParams.get('state');
  const hasPayload =
    hashParams.has('id_token') ||
    hashParams.has('access_token') ||
    hashParams.has('error') ||
    searchParams.has('code') ||
    searchParams.has('error');
  return state === 'popup' && hasPayload;
}

function OAuthPopupCallback() {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ensureGoogleAuthInitialized().catch((err) => {
      setError(err instanceof Error ? err.message : 'Unable to finish Google Sign-In.');
    });
  }, []);

  return (
    <div className="auth-screen">
      <div className="auth-card" style={{ textAlign: 'center' }}>
        <div className="auth-brand" style={{ marginBottom: error ? 16 : 0 }}>
          <div className="brand-mark">
            <Wrench size={24} strokeWidth={2.4} />
          </div>
          <h1>Moto Planet</h1>
          <p>{error ?? 'Completing Google Sign-In...'}</p>
        </div>
        {error && (
          <button type="button" className="btn-primary" onClick={() => window.close()}>
            Close Window
          </button>
        )}
      </div>
    </div>
  );
}

const isPopupCallback = isOAuthPopupCallback();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isPopupCallback ? <OAuthPopupCallback /> : <App />}
  </StrictMode>
);
