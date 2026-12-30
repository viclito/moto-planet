import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Wrench, X } from 'lucide-react';
import {
  apiUrl,
  loginWithGoogleIdToken,
  loginWithPassword,
  registerWithPassword,
  type AuthSession,
} from '../net/motoNet';
import { requestGoogleIdToken } from '../net/googleAuth';

interface SignInScreenProps {
  onAuthenticated: (session: AuthSession, rememberMe: boolean) => void;
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3.01h3.88c2.27-2.09 3.58-5.17 3.58-8.84z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.94-2.89l-3.88-3.01c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.11A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.29 14.3a7.21 7.21 0 0 1 0-4.6V6.59H1.28a12 12 0 0 0 0 10.82l4.01-3.11z" />
      <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.59l4.01 3.11c.94-2.84 3.59-4.95 6.71-4.95z" />
    </svg>
  );
}

export function SignInScreen({ onAuthenticated }: SignInScreenProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [busy, setBusy] = useState(false);
  const [activeError, setActiveError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setActiveError(null);
    if (mode === 'signup') {
      if (username.trim().toLowerCase().length < 3) return setActiveError('Username must be at least 3 characters.');
      if (!email.trim().includes('@')) return setActiveError('Enter a valid email address.');
      if (password.length < 6) return setActiveError('Password must be at least 6 characters.');
    } else if (!identifier.trim() || !password) {
      return setActiveError('Enter your email or username and password.');
    }

    setBusy(true);
    try {
      const session =
        mode === 'signup'
          ? await registerWithPassword({ username: username.trim().toLowerCase(), email: email.trim(), password, displayName: username.trim() })
          : await loginWithPassword(identifier.trim(), password);
      onAuthenticated(session, rememberMe);
    } catch (err) {
      setActiveError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleSignIn() {
    setActiveError(null);
    setBusy(true);
    try {
      const idToken = await requestGoogleIdToken();
      onAuthenticated(await loginWithGoogleIdToken(idToken), rememberMe);
    } catch (err) {
      setActiveError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="brand-mark">
            <Wrench size={24} strokeWidth={2.4} />
          </div>
          <h1>Moto Planet</h1>
          <p>Work &amp; Service · Keezh Pammam, Marthandam</p>
        </div>

        {activeError && (
          <div className="error-banner" role="alert">
            <span>{activeError}</span>
            <button type="button" onClick={() => setActiveError(null)} aria-label="Dismiss error">
              <X size={16} />
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
          {mode === 'signup' ? (
            <>
              <input className="pill-input" type="text" placeholder="Username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />
              <input className="pill-input" type="email" placeholder="Email address" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </>
          ) : (
            <input className="pill-input" type="text" placeholder="Email or Username" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
          )}

          <div className="pill-input-wrap">
            <input
              className="pill-input has-icon-right"
              type={showPassword ? 'text' : 'password'}
              placeholder="Password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button type="button" className="eye-toggle" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>

          <div className="remember-row">
            <label>
              <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
              Remember me
            </label>
          </div>

          <button className="btn-primary" style={{ width: '100%' }} type="submit" disabled={busy}>
            {busy ? 'Please wait...' : mode === 'login' ? 'Log In' : 'Create Shop Account'}
          </button>
        </form>

        <div className="or-divider">OR</div>

        <button type="button" className="google-btn" onClick={handleGoogleSignIn} disabled={busy}>
          <GoogleIcon />
          Continue with Google
        </button>

        <div className="auth-footer-switch">
          {mode === 'login' ? 'First time setting up? ' : 'Already have an account? '}
          <button type="button" className="link-btn" onClick={() => { setActiveError(null); setMode((m) => (m === 'login' ? 'signup' : 'login')); }}>
            {mode === 'login' ? 'Sign Up' : 'Log In'}
          </button>
        </div>

        <div className="auth-compliance">
          <a href={apiUrl('/privacy')} target="_blank" rel="noreferrer">Privacy Policy</a>
          <span>·</span>
          <a href={apiUrl('/delete-account')} target="_blank" rel="noreferrer">Delete Account</a>
        </div>
      </div>
    </div>
  );
}
