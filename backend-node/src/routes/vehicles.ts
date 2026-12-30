import crypto from 'node:crypto';
import { Hono } from 'hono';
import { query } from '../db.js';
import { requireAdmin, requirePrincipal } from '../security.js';
import { HttpError, isBlank, isStaffRole, isValidUuid, toIso } from '../types.js';

function formatVehicle(row: Record<string, unknown>) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    ownerName: row.owner_name ?? 'Owner',
    make: row.make,
    model: row.model,
    modelYear: Number(row.model_year),
    plateNumber: row.plate_number,
    vin: row.vin ?? null,
    mileageKm: Number(row.mileage_km),
    notes: row.notes ?? null,
    createdAt: toIso(row.created_at),
  };
}

export const vehicleRoutes = new Hono();

vehicleRoutes.get('/', async (c) => {
  const principal = requirePrincipal(c);
  const res = isStaffRole(principal.role)
    ? await query(
        `SELECT v.*, u.display_name AS owner_name
         FROM vehicles v
         JOIN users u ON u.id = v.owner_id
         ORDER BY v.created_at DESC`
      )
    : await query(
        `SELECT v.*, u.display_name AS owner_name
         FROM vehicles v
         JOIN users u ON u.id = v.owner_id
         WHERE v.owner_id = $1
         ORDER BY v.created_at DESC`,
        [principal.userId]
      );
  return c.json(res.rows.map(formatVehicle));
});

vehicleRoutes.post('/', async (c) => {
  const principal = requireAdmin(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  if (isBlank(body.make) || isBlank(body.model) || isBlank(body.plateNumber)) {
    throw new HttpError(400, 'Make, model, and plate number are required.');
  }
  const modelYear = Number(body.modelYear);
  if (!Number.isFinite(modelYear) || modelYear < 1950 || modelYear > 2100) {
    throw new HttpError(400, 'Enter a valid model year.');
  }
  const ownerRes = await query<{ display_name: string }>(
    'SELECT display_name FROM users WHERE id = $1 LIMIT 1',
    [principal.userId]
  );
  if (ownerRes.rowCount === 0) throw new HttpError(401, 'Account not found.');

  const mileageKm = Math.max(0, Number.isFinite(Number(body.mileageKm)) ? Math.floor(Number(body.mileageKm)) : 0);
  const inserted = await query(
    `INSERT INTO vehicles
       (id, owner_id, make, model, model_year, plate_number, vin, mileage_km, notes, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
     RETURNING *`,
    [
      crypto.randomUUID(),
      principal.userId,
      String(body.make).trim(),
      String(body.model).trim(),
      Math.floor(modelYear),
      String(body.plateNumber).trim().toUpperCase(),
      isBlank(body.vin) ? null : String(body.vin).trim(),
      mileageKm,
      isBlank(body.notes) ? null : String(body.notes).trim(),
    ]
  );
  return c.json(formatVehicle({ ...inserted.rows[0], owner_name: ownerRes.rows[0].display_name }), 201);
});

vehicleRoutes.delete('/:id', async (c) => {
  requireAdmin(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Vehicle not found.');
  const existing = await query('SELECT id FROM vehicles WHERE id = $1 LIMIT 1', [id]);
  if (existing.rowCount === 0) throw new HttpError(404, 'Vehicle not found.');
  await query('DELETE FROM vehicles WHERE id = $1', [id]);
  return c.body(null, 204);
});
