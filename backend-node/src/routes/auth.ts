import crypto from 'node:crypto';
import { Hono } from 'hono';
import { config } from '../config.js';
import { query, withTransaction, type DbExecutor } from '../db.js';
import { exchangeGoogleAuthCode, verifyGoogleIdToken, type GoogleIdentity } from '../googleAuth.js';
import {
  constantTimeEquals,
  createAccessToken,
  hashPassword,
  requirePrincipal,
  verifyPassword,
} from '../security.js';
import {
  HttpError,
  OWNER_MECHANIC_ID,
  isStaffRole,
  toIso,
  type UserRole,
  type UserSummary,
} from '../types.js';

const USERNAME_PATTERN = /^[a-z0-9._-]{3,30}$/;

interface UserRow {
  id: string;
  google_sub: string;
  email: string;
  username: string | null;
  password_hash: string | null;
  display_name: string;
  avatar_url: string | null;
  role: UserRole;
  created_at: Date | string;
}

function toUserSummary(row: UserRow): UserSummary {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    role: row.role,
    createdAt: toIso(row.created_at),
  };
}

function normalizeRoleInput(raw: unknown): UserRole | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'ADMIN' || upper === 'MECHANIC' || upper === 'CUSTOMER') return upper;
  return null;
}

async function bindOwnerMechanicEmailIfEmpty(db: DbExecutor, email: string): Promise<void> {
  await db.query(
    `UPDATE shop_mechanics
     SET email = $1, access_role = 'ADMIN'
     WHERE id = $2 AND (email IS NULL OR BTRIM(email) = '')`,
    [email, OWNER_MECHANIC_ID]
  );
}

async function findActiveMechanicRoleByEmail(db: DbExecutor, email: string): Promise<UserRole | null> {
  const res = await db.query<{ access_role: UserRole | null }>(
    `SELECT access_role FROM shop_mechanics
     WHERE active = TRUE AND LOWER(email) = LOWER($1)
     ORDER BY created_at ASC LIMIT 1`,
    [email]
  );
  if (res.rowCount === 0) return null;
  const assigned = res.rows[0].access_role;
  return assigned === 'ADMIN' ? 'ADMIN' : 'MECHANIC';
}

async function enforceExistingUserAccess(db: DbExecutor, user: UserRow): Promise<UserRole> {
  const rosterRole = await findActiveMechanicRoleByEmail(db, user.email);
  if (rosterRole !== null) return rosterRole;
  if (user.role === 'ADMIN') {
    await bindOwnerMechanicEmailIfEmpty(db, user.email.toLowerCase());
    return 'ADMIN';
  }
  throw new HttpError(
    403,
    'Access denied. Your email is not authorized for Moto Planet. Ask the owner to add your email in Profile → Team.'
  );
}

async function resolveAuthorizedRole(
  db: DbExecutor,
  email: string,
  _requestedRole: UserRole | null,
  _inviteCode: string | null
): Promise<UserRole> {
  const rosterRole = await findActiveMechanicRoleByEmail(db, email);
  if (rosterRole !== null) return rosterRole;
  throw new HttpError(
    403,
    'Access denied. Only authorized Moto Planet team emails can sign in. Ask the owner to add your email in Profile → Team.'
  );
}

async function upsertGoogleUser(
  db: DbExecutor,
  identity: GoogleIdentity,
  requestedRole: UserRole | null,
  inviteCode: string | null
): Promise<UserRow> {
  const normalizedEmail = identity.email.toLowerCase();
  const bySub = await db.query<UserRow>('SELECT * FROM users WHERE google_sub = $1 LIMIT 1', [identity.sub]);
  let user = bySub.rows[0] ?? null;
  if (!user) {
    const byEmail = await db.query<UserRow>('SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1', [
      normalizedEmail,
    ]);
    user = byEmail.rows[0] ?? null;
  }

  if (!user) {
    const countRes = await db.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM users');
    const isBootstrap = Number(countRes.rows[0]?.cnt ?? '0') === 0;
    let role: UserRole;
    if (isBootstrap) {
      role = 'ADMIN';
      await bindOwnerMechanicEmailIfEmpty(db, normalizedEmail);
    } else {
      role = await resolveAuthorizedRole(db, normalizedEmail, requestedRole, inviteCode);
    }
    const id = crypto.randomUUID();
    const inserted = await db.query<UserRow>(
      `INSERT INTO users (id, google_sub, email, display_name, avatar_url, role, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
       RETURNING *`,
      [id, identity.sub, normalizedEmail, identity.displayName, identity.avatarUrl, role]
    );
    return inserted.rows[0];
  }

  const syncedRole = await enforceExistingUserAccess(db, user);
  const nextSub = !user.google_sub || user.google_sub.startsWith('local:') ? identity.sub : user.google_sub;
  const nextAvatar = identity.avatarUrl && identity.avatarUrl.trim() ? identity.avatarUrl : user.avatar_url;
  const nextDisplay = user.display_name && user.display_name.trim() ? user.display_name : identity.displayName;

  const updated = await db.query<UserRow>(
    `UPDATE users
     SET role = $1, google_sub = $2, avatar_url = $3, display_name = $4, updated_at = NOW()
     WHERE id = $5
     RETURNING *`,
    [syncedRole, nextSub, nextAvatar, nextDisplay, user.id]
  );
  return updated.rows[0];
}

export const authRoutes = new Hono();

authRoutes.post('/register', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const displayNameRaw = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  const requestedRole = normalizeRoleInput(body.role);
  const inviteCode = typeof body.inviteCode === 'string' ? body.inviteCode : null;

  if (!USERNAME_PATTERN.test(username)) {
    throw new HttpError(
      400,
      "Username must be 3-30 characters using lowercase letters, numbers, '.', '_' or '-'."
    );
  }
  if (!email || !email.includes('@') || !email.includes('.')) {
    throw new HttpError(400, 'Enter a valid email address.');
  }
  if (password.length < 6) {
    throw new HttpError(400, 'Password must be at least 6 characters.');
  }

  const saved = await withTransaction(async (client) => {
    const emailExists = await client.query('SELECT 1 FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1', [email]);
    if (emailExists.rowCount && emailExists.rowCount > 0) {
      throw new HttpError(409, 'An account with this email already exists.');
    }
    const userExists = await client.query('SELECT 1 FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1', [username]);
    if (userExists.rowCount && userExists.rowCount > 0) {
      throw new HttpError(409, 'That username is already taken.');
    }

    const countRes = await client.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM users');
    const isBootstrap = Number(countRes.rows[0]?.cnt ?? '0') === 0;
    let role: UserRole;
    if (isBootstrap) {
      role = 'ADMIN';
      await bindOwnerMechanicEmailIfEmpty(client, email);
    } else {
      role = await resolveAuthorizedRole(client, email, requestedRole, inviteCode);
    }

    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const displayName = displayNameRaw || username;

    const inserted = await client.query<UserRow>(
      `INSERT INTO users (id, google_sub, email, username, password_hash, display_name, role, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
       RETURNING *`,
      [id, `local:${crypto.randomUUID()}`, email, username, passwordHash, displayName, role]
    );
    return inserted.rows[0];
  });

  const accessToken = await createAccessToken({
    id: saved.id,
    email: saved.email,
    displayName: saved.display_name,
    role: saved.role,
  });
  return c.json({ accessToken, user: toUserSummary(saved) }, 201);
});

authRoutes.post('/login', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!identifier || !password) {
    throw new HttpError(400, 'Enter your email or username and password.');
  }

  const res = identifier.includes('@')
    ? await query<UserRow>('SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1', [identifier])
    : await query<UserRow>('SELECT * FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1', [
        identifier.toLowerCase(),
      ]);
  let user = res.rows[0];
  if (!user) {
    throw new HttpError(401, 'Invalid username/email or password.');
  }
  if (!user.password_hash) {
    throw new HttpError(401, 'This account uses Google Sign-In. Tap Google below.');
  }
  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    throw new HttpError(401, 'Invalid username/email or password.');
  }

  const syncedRole = await enforceExistingUserAccess({ query }, user);
  if (syncedRole !== user.role) {
    const upd = await query<UserRow>(
      'UPDATE users SET role = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [syncedRole, user.id]
    );
    user = upd.rows[0];
  }

  const accessToken = await createAccessToken({
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    role: user.role,
  });
  return c.json({ accessToken, user: toUserSummary(user) });
});

authRoutes.post('/google/token', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const identity = await verifyGoogleIdToken(typeof body.idToken === 'string' ? body.idToken : null);
  const user = await withTransaction((client) =>
    upsertGoogleUser(
      client,
      identity,
      normalizeRoleInput(body.role),
      typeof body.inviteCode === 'string' ? body.inviteCode : null
    )
  );
  const accessToken = await createAccessToken({
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    role: user.role,
  });
  return c.json({ accessToken, user: toUserSummary(user) });
});

authRoutes.post('/google/code', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const identity = await exchangeGoogleAuthCode(
    typeof body.code === 'string' ? body.code : null,
    typeof body.redirectUri === 'string' ? body.redirectUri : null,
    typeof body.codeVerifier === 'string' ? body.codeVerifier : null
  );
  const user = await withTransaction((client) =>
    upsertGoogleUser(
      client,
      identity,
      normalizeRoleInput(body.role),
      typeof body.inviteCode === 'string' ? body.inviteCode : null
    )
  );
  const accessToken = await createAccessToken({
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    role: user.role,
  });
  return c.json({ accessToken, user: toUserSummary(user) });
});

authRoutes.post('/guest', async (c) => {
  if (!config.allowGuestLogin) {
    throw new HttpError(403, 'Guest sign-in is disabled.');
  }
  const suffix = crypto.randomUUID().slice(0, 8);
  const id = crypto.randomUUID();
  const inserted = await query<UserRow>(
    `INSERT INTO users (id, google_sub, email, username, display_name, role, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'Guest Rider', 'CUSTOMER', NOW(), NOW())
     RETURNING *`,
    [id, `guest:${crypto.randomUUID()}`, `guest-${suffix}@motoplanet.local`, `guest_${suffix}`]
  );
  const saved = inserted.rows[0];
  const accessToken = await createAccessToken({
    id: saved.id,
    email: saved.email,
    displayName: saved.display_name,
    role: saved.role,
  });
  return c.json({ accessToken, user: toUserSummary(saved) }, 201);
});

authRoutes.get('/me', async (c) => {
  const principal = requirePrincipal(c);
  const res = await query<UserRow>('SELECT * FROM users WHERE id = $1 LIMIT 1', [principal.userId]);
  let user = res.rows[0];
  if (!user) throw new HttpError(401, 'Account not found.');
  const syncedRole = await enforceExistingUserAccess({ query }, user);
  if (syncedRole !== user.role) {
    const upd = await query<UserRow>(
      'UPDATE users SET role = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [syncedRole, user.id]
    );
    user = upd.rows[0];
  }
  return c.json(toUserSummary(user));
});

authRoutes.delete('/me', async (c) => {
  const principal = requirePrincipal(c);
  const res = await query('SELECT 1 FROM users WHERE id = $1 LIMIT 1', [principal.userId]);
  if (res.rowCount === 0) throw new HttpError(401, 'Account not found.');
  await query('DELETE FROM users WHERE id = $1', [principal.userId]);
  return c.body(null, 204);
});
