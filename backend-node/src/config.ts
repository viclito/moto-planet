import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Load ../.env first (shared with Java backend), then local .env override if present
const rootEnv = path.resolve(process.cwd(), '../.env');
const localEnv = path.resolve(process.cwd(), '.env');
if (fs.existsSync(rootEnv)) dotenv.config({ path: rootEnv, override: false });
if (fs.existsSync(localEnv)) dotenv.config({ path: localEnv, override: true });

const DEFAULT_ORIGIN_PATTERNS = [
  'http://localhost',
  'http://localhost:*',
  'https://localhost',
  'https://localhost:*',
  'http://127.0.0.1:*',
  'capacitor://localhost',
  'ionic://localhost',
];

function resolveOrigins(extraCsv: string | undefined): string[] {
  const out = [...DEFAULT_ORIGIN_PATTERNS];
  if (extraCsv && extraCsv.trim()) {
    for (const raw of extraCsv.split(',')) {
      const clean = raw.trim();
      if (clean && !out.includes(clean)) out.push(clean);
    }
  }
  return out;
}

export function resolvePostgresConnection(): { connectionString: string; ssl: boolean | { rejectUnauthorized: false } } {
  const direct = (process.env.DATABASE_URL || '').trim();
  if (direct) {
    const useSsl = direct.includes('sslmode=require') || direct.includes('neon.tech');
    return { connectionString: direct, ssl: useSsl ? { rejectUnauthorized: false } : false };
  }

  // Automatic JDBC URL compatibility so the exact Java .env works without edits
  const rawUrl = (process.env.DB_URL || 'jdbc:postgresql://localhost:5432/moto_planet').trim();
  const normalizedUrl = rawUrl.startsWith('jdbc:') ? rawUrl.slice(5) : rawUrl;
  const user = (process.env.DB_USERNAME || 'postgres').trim();
  const password = process.env.DB_PASSWORD || 'postgres';

  try {
    const parsed = new URL(normalizedUrl);
    if (!parsed.username && user) parsed.username = user;
    if (!parsed.password && password) parsed.password = password;
    const sslMode = parsed.searchParams.get('sslmode');
    // pg handles SSL via option; remove channel_binding which can fail on older libpq-free JS drivers
    parsed.searchParams.delete('channel_binding');
    const useSsl = sslMode === 'require' || parsed.hostname.includes('neon.tech');
    return { connectionString: parsed.toString(), ssl: useSsl ? { rejectUnauthorized: false } : false };
  } catch {
    return {
      connectionString: normalizedUrl,
      ssl: normalizedUrl.includes('neon.tech') ? { rejectUnauthorized: false } : false,
    };
  }
}

const isProduction =
  process.env.VERCEL === '1' || String(process.env.NODE_ENV || '').toLowerCase() === 'production';

function resolveJwtSecret(): string {
  const raw = (process.env.JWT_SECRET || '').trim();
  if (raw.length >= 32) return raw;
  if (isProduction) {
    throw new Error('JWT_SECRET must be set to a strong random value (at least 32 characters) in production.');
  }
  return raw.length > 0 ? raw : 'dev-only-moto-planet-secret-change-in-production-min-32-chars';
}

const publicBaseUrl = (process.env.PUBLIC_BASE_URL || 'http://localhost:5174').trim().replace(/\/+$/, '');
const allowedOriginPatterns = resolveOrigins(process.env.CORS_ALLOWED_ORIGINS);

if (isProduction) {
  if (!process.env.CORS_ALLOWED_ORIGINS?.trim()) {
    console.warn('[config] CORS_ALLOWED_ORIGINS is empty in production — browser origins may be blocked.');
  }
  if (publicBaseUrl.includes('localhost') || publicBaseUrl.includes('127.0.0.1')) {
    console.warn('[config] PUBLIC_BASE_URL still points to localhost in production.');
  }
}

export const config = {
  isProduction,
  port: Number(process.env.NODE_PORT || process.env.PORT || 8081),
  jwtSecret: resolveJwtSecret(),
  jwtExpirationSeconds: Number(process.env.JWT_EXPIRATION_SECONDS || 604800),
  staffInviteCode: (process.env.STAFF_INVITE_CODE || '').trim(),
  allowGuestLogin: String(process.env.ALLOW_GUEST_LOGIN || 'false').toLowerCase() === 'true',
  googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
  googleClientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
  publicBaseUrl,
  allowedOriginPatterns,
};
