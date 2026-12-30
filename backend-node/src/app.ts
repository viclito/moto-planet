import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { config } from './config.js';
import { query } from './db.js';
import { extractBearerToken, verifyAccessToken } from './security.js';
import { HttpError, type UserRole, type VerifiedPrincipal } from './types.js';
import { healthPolicyRoutes } from './routes/healthPolicy.js';
import { authRoutes } from './routes/auth.js';
import { publicRoutes } from './routes/public.js';
import { shopRoutes } from './routes/shop.js';
import { catalogRoutes } from './routes/catalog.js';
import { customerRoutes } from './routes/customers.js';
import { vehicleRoutes } from './routes/vehicles.js';
import { jobRoutes } from './routes/jobs.js';
import { requestRoutes } from './routes/requests.js';

function originMatchesPattern(origin: string, pattern: string): boolean {
  if (origin === pattern) return true;
  if (!pattern.includes('*')) return false;
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(origin);
}

type AppVariables = {
  principal: VerifiedPrincipal | null;
};

export const app = new Hono<{ Variables: AppVariables }>();

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
});

app.use('/api/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});

app.use(
  '*',
  cors({
    origin: (origin) => {
      if (!origin) return '';
      return config.allowedOriginPatterns.some((p) => originMatchesPattern(origin, p)) ? origin : null;
    },
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['*'],
    credentials: true,
  })
);

// Optional JWT decode + live active-employee allowlist check (instant mid-session cutoff)
app.use('/api/*', async (c, next) => {
  const token = extractBearerToken(c);
  if (token) {
    const parsed = await verifyAccessToken(token);
    if (!parsed) {
      c.set('principal', null);
    } else {
      try {
        const userRes = await query<{ id: string; email: string; display_name: string; role: UserRole }>(
          'SELECT id, email, display_name, role FROM users WHERE id = $1 LIMIT 1',
          [parsed.userId]
        );
        const user = userRes.rows[0];
        if (!user) {
          c.set('principal', null);
        } else {
          const rosterRes = await query<{ access_role: UserRole | null }>(
            `SELECT access_role FROM shop_mechanics
             WHERE active = TRUE AND LOWER(email) = LOWER($1)
             ORDER BY created_at ASC LIMIT 1`,
            [user.email]
          );
          let liveRole: UserRole | null = null;
          if (rosterRes.rowCount && rosterRes.rowCount > 0) {
            liveRole = rosterRes.rows[0].access_role === 'ADMIN' ? 'ADMIN' : 'MECHANIC';
          } else if (user.role === 'ADMIN') {
            liveRole = 'ADMIN';
          }
          c.set(
            'principal',
            liveRole
              ? {
                  userId: user.id,
                  email: user.email,
                  displayName: user.display_name,
                  role: liveRole,
                }
              : null
          );
        }
      } catch {
        c.set('principal', null);
      }
    }
  } else {
    c.set('principal', null);
  }
  await next();
});

app.route('/', healthPolicyRoutes);
app.route('/api/auth', authRoutes);
app.route('/api/public', publicRoutes);
app.route('/api/shop', shopRoutes);
app.route('/api/catalog', catalogRoutes);
app.route('/api/customers', customerRoutes);
app.route('/api/vehicles', vehicleRoutes);
app.route('/api/jobs', jobRoutes);
app.route('/api/requests', requestRoutes);

app.notFound((c) => c.json({ message: 'Not found.' }, 404));

app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ message: err.message }, err.status as 400 | 401 | 403 | 404 | 409 | 429 | 500 | 502 | 503);
  }
  console.error('[backend-node error]', err);
  return c.json({ message: 'Internal server error.' }, 500);
});
