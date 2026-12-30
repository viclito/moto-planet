import crypto from 'node:crypto';
import { Hono } from 'hono';
import { query } from '../db.js';
import { isAdminContext, requireAdmin, requirePrincipal } from '../security.js';
import { HttpError, OWNER_MECHANIC_ID, isValidUuid, toIso, toNum, type UserRole } from '../types.js';

function formatSettings(s: Record<string, unknown>) {
  return {
    shopName: s.shop_name,
    shopNameTamil: s.shop_name_tamil,
    proprietorName: s.proprietor_name,
    location: s.location,
    phoneWhatsapp: s.phone_whatsapp,
    currencySymbol: s.currency_symbol,
    countryCode: s.country_code,
    gstEnabled: Boolean(s.gst_enabled),
    gstPercent: toNum(s.gst_percent),
    tamilWhatsapp: Boolean(s.tamil_whatsapp),
    updatedAt: toIso(s.updated_at),
  };
}

function formatMechanic(m: Record<string, unknown>, includeEmail: boolean) {
  return {
    id: m.id,
    name: m.name,
    specialty: m.specialty ?? null,
    email: includeEmail ? (m.email ?? null) : null,
    accessRole: m.access_role === 'ADMIN' ? 'ADMIN' : 'MECHANIC',
  };
}

function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const clean = raw.trim().toLowerCase();
  if (!clean.includes('@') || !clean.includes('.') || clean.includes(' ')) {
    throw new HttpError(400, 'Enter a valid employee email address.');
  }
  return clean;
}

function normalizeRole(raw: unknown): UserRole {
  if (typeof raw === 'string' && raw.trim().toUpperCase() === 'ADMIN') return 'ADMIN';
  return 'MECHANIC';
}

async function assertUniqueActiveEmail(email: string, excludeId: string | null) {
  const res = excludeId
    ? await query(
        'SELECT id FROM shop_mechanics WHERE active = TRUE AND LOWER(email) = LOWER($1) AND id <> $2 LIMIT 1',
        [email, excludeId]
      )
    : await query('SELECT id FROM shop_mechanics WHERE active = TRUE AND LOWER(email) = LOWER($1) LIMIT 1', [email]);
  if (res.rowCount && res.rowCount > 0) {
    throw new HttpError(409, 'That email is already assigned to another employee.');
  }
}

export const shopRoutes = new Hono();

shopRoutes.get('/settings', async (c) => {
  requirePrincipal(c);
  const res = await query('SELECT * FROM shop_settings WHERE id = 1 LIMIT 1');
  if (res.rowCount === 0) throw new HttpError(500, 'Shop settings missing.');
  return c.json(formatSettings(res.rows[0]));
});

shopRoutes.patch('/settings', async (c) => {
  requireAdmin(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const existing = await query('SELECT * FROM shop_settings WHERE id = 1 LIMIT 1');
  if (existing.rowCount === 0) throw new HttpError(500, 'Shop settings missing.');
  const cur = existing.rows[0];

  const gstEnabled = typeof body.gstEnabled === 'boolean' ? body.gstEnabled : Boolean(cur.gst_enabled);
  let gstPercent = toNum(cur.gst_percent);
  if (body.gstPercent !== undefined && body.gstPercent !== null) {
    const parsed = Number(body.gstPercent);
    if (Number.isFinite(parsed) && parsed >= 0) gstPercent = parsed;
  }
  const tamilWhatsapp =
    typeof body.tamilWhatsapp === 'boolean' ? body.tamilWhatsapp : Boolean(cur.tamil_whatsapp);

  const updated = await query(
    `UPDATE shop_settings
     SET gst_enabled = $1, gst_percent = $2, tamil_whatsapp = $3, updated_at = NOW()
     WHERE id = 1
     RETURNING *`,
    [gstEnabled, gstPercent, tamilWhatsapp]
  );
  return c.json(formatSettings(updated.rows[0]));
});

shopRoutes.get('/mechanics', async (c) => {
  requirePrincipal(c);
  const includeEmail = isAdminContext(c);
  const res = await query('SELECT * FROM shop_mechanics WHERE active = TRUE ORDER BY name ASC');
  return c.json(res.rows.map((m) => formatMechanic(m, includeEmail)));
});

shopRoutes.post('/mechanics', async (c) => {
  requireAdmin(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 2) throw new HttpError(400, 'Enter employee name.');
  const specialty = typeof body.specialty === 'string' && body.specialty.trim() ? body.specialty.trim() : null;
  const email = normalizeEmail(body.email);
  if (email) await assertUniqueActiveEmail(email, null);
  const accessRole = normalizeRole(body.accessRole);

  const inserted = await query(
    `INSERT INTO shop_mechanics (id, name, specialty, email, access_role, active, created_at)
     VALUES ($1, $2, $3, $4, $5, TRUE, NOW())
     RETURNING *`,
    [crypto.randomUUID(), name, specialty, email, accessRole]
  );
  return c.json(formatMechanic(inserted.rows[0], true), 201);
});

shopRoutes.patch('/mechanics/:id', async (c) => {
  requireAdmin(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Employee not found.');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

  const existing = await query('SELECT * FROM shop_mechanics WHERE id = $1 LIMIT 1', [id]);
  if (existing.rowCount === 0) throw new HttpError(404, 'Employee not found.');
  const cur = existing.rows[0];

  const name = typeof body.name === 'string' && body.name.trim().length >= 2 ? body.name.trim() : cur.name;
  const specialty =
    body.specialty !== undefined
      ? typeof body.specialty === 'string' && body.specialty.trim()
        ? body.specialty.trim()
        : null
      : cur.specialty;

  let email: string | null = cur.email ?? null;
  if (body.email !== undefined) {
    email = normalizeEmail(body.email);
    if (email) await assertUniqueActiveEmail(email, id);
  }
  const accessRole = body.accessRole !== undefined ? normalizeRole(body.accessRole) : cur.access_role;

  const updated = await query(
    `UPDATE shop_mechanics
     SET name = $1, specialty = $2, email = $3, access_role = $4
     WHERE id = $5
     RETURNING *`,
    [name, specialty, email, accessRole, id]
  );
  return c.json(formatMechanic(updated.rows[0], true));
});

shopRoutes.delete('/mechanics/:id', async (c) => {
  requireAdmin(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Employee not found.');
  if (id.toLowerCase() === OWNER_MECHANIC_ID.toLowerCase()) {
    throw new HttpError(400, 'The owner account cannot be removed.');
  }
  const res = await query('UPDATE shop_mechanics SET active = FALSE WHERE id = $1 RETURNING id', [id]);
  if (res.rowCount === 0) throw new HttpError(404, 'Employee not found.');
  return c.body(null, 204);
});
