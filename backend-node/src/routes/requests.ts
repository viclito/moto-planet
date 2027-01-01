import crypto from 'node:crypto';
import { Hono } from 'hono';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { requireStaff } from '../security.js';
import {
  HttpError,
  isBlank,
  isValidUuid,
  round2,
  toIso,
  toNullableIso,
  toNullableNum,
  toNum,
} from '../types.js';
import {
  fetchJobDto,
  generateJobCode,
  normalizePhone,
  parseJobPriority,
  parseJobType,
  recalculateJobTotals,
  recordStatusEvent,
} from './jobs.js';

function normalizePlateKey(raw: string | null | undefined): string {
  return (raw ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function formatRequest(
  r: Record<string, unknown>,
  meta?: {
    modelInCatalog?: boolean;
    existingCustomer?: {
      customerName: string;
      matchedBy: 'PHONE' | 'PLATE' | 'BOTH';
      visitCount: number;
      lastVisitAt: string | null;
    } | null;
  }
) {
  const trackingToken = String(r.tracking_token || '');
  return {
    id: r.id,
    requestCode: r.request_code,
    trackingToken,
    trackingUrl: trackingToken ? `${config.publicBaseUrl}/track/${trackingToken}` : null,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    make: r.make,
    model: r.model,
    bikeLabel: `${r.make} ${r.model}`.trim(),
    plateNumber: (r.plate_number as string | null) ?? null,
    complaints: r.complaints,
    packageId: (r.package_id as string | null) ?? null,
    packageName: (r.package_name as string | null) ?? null,
    expectedArrivalAt: toIso(r.expected_arrival_at),
    arrivalSlot: (r.arrival_slot as string | null) ?? null,
    status: r.status,
    acceptedByName: (r.accepted_by_name as string | null) ?? null,
    acceptedAt: toNullableIso(r.accepted_at),
    staffNote: (r.staff_note as string | null) ?? null,
    convertedJobId: (r.converted_job_id as string | null) ?? null,
    arrivedAt: toNullableIso(r.arrived_at),
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
    modelInCatalog: meta?.modelInCatalog ?? true,
    existingCustomer: meta?.existingCustomer ?? null,
  };
}

const REQUEST_SELECT = `
  SELECT sr.*,
         sp.name AS package_name,
         u.display_name AS accepted_by_name
  FROM service_requests sr
  LEFT JOIN service_packages sp ON sp.id = sr.package_id
  LEFT JOIN users u ON u.id = sr.accepted_by_user_id
`;

export const requestRoutes = new Hono();

requestRoutes.get('/', async (c) => {
  requireStaff(c);
  const includeHistory = c.req.query('includeHistory') === 'true';
  const where = includeHistory ? '' : "WHERE sr.status IN ('NEW', 'ACCEPTED')";
  const [listRes, countsRes, modelsRes, custsRes, vehsRes, jobStatsRes] = await Promise.all([
    query(
      `${REQUEST_SELECT}
       ${where}
       ORDER BY
         CASE sr.status WHEN 'NEW' THEN 0 WHEN 'ACCEPTED' THEN 1 WHEN 'ARRIVED' THEN 2 ELSE 3 END,
         sr.expected_arrival_at ASC,
         sr.created_at DESC
       LIMIT 100`
    ),
    query<{ new_cnt: string; accepted_cnt: string; arrived_cnt: string; declined_cnt: string }>(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'NEW')::text AS new_cnt,
         COUNT(*) FILTER (WHERE status = 'ACCEPTED')::text AS accepted_cnt,
         COUNT(*) FILTER (WHERE status = 'ARRIVED')::text AS arrived_cnt,
         COUNT(*) FILTER (WHERE status = 'DECLINED')::text AS declined_cnt
       FROM service_requests`
    ),
    query<{ brand: string; model_name: string }>('SELECT brand, model_name FROM bike_models'),
    query<{ id: string; name: string; phone_whatsapp: string }>('SELECT id, name, phone_whatsapp FROM customers'),
    query<{ id: string; customer_record_id: string | null; plate_number: string }>('SELECT id, customer_record_id, plate_number FROM vehicles'),
    query<{ customer_record_id: string | null; vehicle_id: string | null; created_at: Date }>('SELECT customer_record_id, vehicle_id, created_at FROM service_jobs'),
  ]);

  const modelKeys = new Set(
    modelsRes.rows.map((m) => `${String(m.brand).trim().toLowerCase()}::${String(m.model_name).trim().toLowerCase()}`)
  );
  const custById = new Map<string, { id: string; name: string; phone: string }>();
  const custByLast10 = new Map<string, { id: string; name: string; phone: string }>();
  for (const cu of custsRes.rows) {
    const info = { id: cu.id, name: cu.name, phone: cu.phone_whatsapp };
    custById.set(cu.id, info);
    const digits = String(cu.phone_whatsapp || '').replace(/\D/g, '');
    if (digits.length >= 10) custByLast10.set(digits.slice(-10), info);
  }
  const vehByPlate = new Map<string, { id: string; customerId: string | null }>();
  for (const v of vehsRes.rows) {
    const pk = normalizePlateKey(v.plate_number);
    if (pk) vehByPlate.set(pk, { id: v.id, customerId: v.customer_record_id });
  }

  const counts = countsRes.rows[0];
  return c.json({
    requests: listRes.rows.map((r) => {
      const mKey = `${String(r.make).trim().toLowerCase()}::${String(r.model).trim().toLowerCase()}`;
      const modelInCatalog = modelKeys.has(mKey);
      const pDigits = String(r.customer_phone || '').replace(/\D/g, '');
      const phoneMatch = pDigits.length >= 10 ? custByLast10.get(pDigits.slice(-10)) ?? null : null;
      const pk = normalizePlateKey(r.plate_number as string | null);
      const plateMatch = pk.length >= 6 ? vehByPlate.get(pk) ?? null : null;

      let existingCustomer: {
        customerName: string;
        matchedBy: 'PHONE' | 'PLATE' | 'BOTH';
        visitCount: number;
        lastVisitAt: string | null;
      } | null = null;
      if (phoneMatch || plateMatch) {
        const custIds = new Set<string>();
        if (phoneMatch) custIds.add(phoneMatch.id);
        if (plateMatch?.customerId) custIds.add(plateMatch.customerId);
        let visitCount = 0;
        let lastMs = 0;
        for (const j of jobStatsRes.rows) {
          const hit =
            (j.customer_record_id && custIds.has(j.customer_record_id)) ||
            (plateMatch && j.vehicle_id === plateMatch.id);
          if (hit) {
            visitCount += 1;
            const ms = new Date(j.created_at).getTime();
            if (ms > lastMs) lastMs = ms;
          }
        }
        const matchedName =
          phoneMatch?.name ??
          (plateMatch?.customerId ? custById.get(plateMatch.customerId)?.name : null) ??
          String(r.customer_name);
        existingCustomer = {
          customerName: matchedName,
          matchedBy: phoneMatch && plateMatch ? 'BOTH' : phoneMatch ? 'PHONE' : 'PLATE',
          visitCount,
          lastVisitAt: lastMs > 0 ? new Date(lastMs).toISOString() : null,
        };
      }
      return formatRequest(r, { modelInCatalog, existingCustomer });
    }),
    newCount: Number(counts?.new_cnt ?? '0'),
    acceptedCount: Number(counts?.accepted_cnt ?? '0'),
    arrivedCount: Number(counts?.arrived_cnt ?? '0'),
    declinedCount: Number(counts?.declined_cnt ?? '0'),
  });
});

requestRoutes.patch('/:id/accept', async (c) => {
  const principal = requireStaff(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Booking request not found.');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const note = typeof body.staffNote === 'string' && body.staffNote.trim() ? body.staffNote.trim().slice(0, 240) : null;

  const updated = await withTransaction(async (client) => {
    const existing = await client.query('SELECT * FROM service_requests WHERE id = $1 LIMIT 1', [id]);
    if (existing.rowCount === 0) throw new HttpError(404, 'Booking request not found.');
    const cur = existing.rows[0];
    if (cur.status !== 'NEW') {
      throw new HttpError(409, `Cannot accept a request with status ${cur.status}.`);
    }
    await client.query(
      `UPDATE service_requests
       SET status = 'ACCEPTED',
           accepted_by_user_id = $1,
           accepted_at = NOW(),
           staff_note = COALESCE($2, staff_note),
           updated_at = NOW()
       WHERE id = $3`,
      [principal.userId, note, id]
    );
    const reloaded = await client.query(`${REQUEST_SELECT} WHERE sr.id = $1 LIMIT 1`, [id]);
    return formatRequest(reloaded.rows[0]);
  });

  return c.json(updated);
});

requestRoutes.patch('/:id/decline', async (c) => {
  requireStaff(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Booking request not found.');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const note = typeof body.staffNote === 'string' && body.staffNote.trim() ? body.staffNote.trim().slice(0, 240) : null;

  const updated = await withTransaction(async (client) => {
    const existing = await client.query('SELECT * FROM service_requests WHERE id = $1 LIMIT 1', [id]);
    if (existing.rowCount === 0) throw new HttpError(404, 'Booking request not found.');
    const cur = existing.rows[0];
    if (cur.status === 'ARRIVED') {
      throw new HttpError(409, 'This bike has already arrived and been checked in.');
    }
    await client.query(
      `UPDATE service_requests
       SET status = 'DECLINED',
           staff_note = COALESCE($1, staff_note),
           updated_at = NOW()
       WHERE id = $2`,
      [note, id]
    );
    const reloaded = await client.query(`${REQUEST_SELECT} WHERE sr.id = $1 LIMIT 1`, [id]);
    return formatRequest(reloaded.rows[0]);
  });

  return c.json(updated);
});

requestRoutes.post('/:id/arrived', async (c) => {
  const principal = requireStaff(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Booking request not found.');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

  const result = await withTransaction(async (client) => {
    const existing = await client.query('SELECT * FROM service_requests WHERE id = $1 FOR UPDATE', [id]);
    if (existing.rowCount === 0) throw new HttpError(404, 'Booking request not found.');
    const sr = existing.rows[0];
    if (sr.status === 'ARRIVED') {
      throw new HttpError(409, 'This booking has already been checked in to the floor.');
    }
    if (sr.status === 'DECLINED') {
      throw new HttpError(409, 'Declined requests cannot be checked in.');
    }

    const plateRaw = !isBlank(body.plateNumber) ? String(body.plateNumber) : String(sr.plate_number ?? '');
    const cleanPlate = plateRaw.trim().toUpperCase();
    if (!cleanPlate) {
      throw new HttpError(400, 'Enter the bike registration plate number before checking it in.');
    }

    const actorRes = await client.query('SELECT id FROM users WHERE id = $1 LIMIT 1', [principal.userId]);
    if (actorRes.rowCount === 0) throw new HttpError(401, 'Account not found.');

    const normalizedPhone = normalizePhone(String(sr.customer_phone));
    const custName = String(sr.customer_name).trim();
    const existingCust = await client.query<{ id: string }>(
      'SELECT id FROM customers WHERE phone_whatsapp = $1 LIMIT 1',
      [normalizedPhone]
    );
    let customerRecordId: string;
    if (existingCust.rowCount && existingCust.rowCount > 0) {
      customerRecordId = existingCust.rows[0].id;
      await client.query('UPDATE customers SET name = $1, updated_at = NOW() WHERE id = $2', [
        custName,
        customerRecordId,
      ]);
    } else {
      customerRecordId = crypto.randomUUID();
      await client.query(
        'INSERT INTO customers (id, name, phone_whatsapp, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())',
        [customerRecordId, custName, normalizedPhone]
      );
    }

    const cleanMake = String(sr.make).trim();
    const cleanModel = String(sr.model).trim();
    const saveModelToCatalog = body.saveModelToCatalog === true;

    let bikeModelId: string | null = null;
    const foundModel = await client.query<{ id: string }>(
      'SELECT id FROM bike_models WHERE LOWER(brand) = LOWER($1) AND LOWER(model_name) = LOWER($2) LIMIT 1',
      [cleanMake, cleanModel]
    );
    if (foundModel.rowCount && foundModel.rowCount > 0) {
      bikeModelId = foundModel.rows[0].id;
    } else if (saveModelToCatalog) {
      bikeModelId = crypto.randomUUID();
      await client.query('INSERT INTO bike_models (id, brand, model_name, created_at) VALUES ($1, $2, $3, NOW())', [
        bikeModelId,
        cleanMake,
        cleanModel,
      ]);
    }

    const mileageInput = Number(body.mileageKm);
    const existingVehicle = await client.query<{ id: string; mileage_km: number }>(
      'SELECT id, mileage_km FROM vehicles WHERE LOWER(plate_number) = LOWER($1) LIMIT 1',
      [cleanPlate]
    );
    let vehicleId: string;
    if (existingVehicle.rowCount && existingVehicle.rowCount > 0) {
      vehicleId = existingVehicle.rows[0].id;
      const mileage =
        Number.isFinite(mileageInput) && mileageInput >= 0
          ? Math.floor(mileageInput)
          : Number(existingVehicle.rows[0].mileage_km);
      await client.query(
        `UPDATE vehicles
         SET customer_record_id = $1, bike_model_id = $2, make = $3, model = $4, mileage_km = $5, updated_at = NOW()
         WHERE id = $6`,
        [customerRecordId, bikeModelId, cleanMake, cleanModel, mileage, vehicleId]
      );
    } else {
      vehicleId = crypto.randomUUID();
      const mileage = Number.isFinite(mileageInput) && mileageInput >= 0 ? Math.floor(mileageInput) : 0;
      await client.query(
        `INSERT INTO vehicles
           (id, owner_id, customer_record_id, bike_model_id, make, model, model_year, plate_number, mileage_km, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 2024, $7, $8, NOW(), NOW())`,
        [vehicleId, principal.userId, customerRecordId, bikeModelId, cleanMake, cleanModel, cleanPlate, mileage]
      );
    }

    const jobId = crypto.randomUUID();
    const estCost = toNullableNum(body.estimatedCost);
    const validEst = estCost !== null && estCost >= 0 ? estCost : null;
    const promisedAt = toNullableIso(body.promisedAt);
    const complaintsText =
      typeof body.description === 'string' && body.description.trim()
        ? body.description.trim().slice(0, 2000)
        : String(sr.complaints).trim();
    const title =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 120)
        : complaintsText.length > 120
          ? `${complaintsText.slice(0, 117)}...`
          : complaintsText;
    const assignedLabel = isBlank(body.assignedMechanicLabel)
      ? 'J. Vigin (Owner)'
      : String(body.assignedMechanicLabel).trim();

    // Reuse the customer's booking tracking_token so their single /track/<token> link upgrades seamlessly!
    await client.query(
      `INSERT INTO service_jobs
         (id, job_code, tracking_token, customer_id, customer_record_id, vehicle_id, assigned_mechanic_id,
          assigned_mechanic_label, title, description, status, job_type, priority, estimated_cost,
          gst_amount, total_amount, payment_status, paid_amount, promised_at, received_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'RECEIVED', $11, $12, $13, 0, 0, 'UNPAID', 0, $14, NOW(), NOW(), NOW())`,
      [
        jobId,
        generateJobCode(),
        sr.tracking_token,
        principal.userId,
        customerRecordId,
        vehicleId,
        principal.userId,
        assignedLabel,
        title,
        complaintsText,
        parseJobType(body.jobType ?? 'GENERAL_SERVICE'),
        parseJobPriority(body.priority),
        validEst,
        promisedAt,
      ]
    );

    await recordStatusEvent(
      client,
      jobId,
      'RECEIVED',
      `Bike arrived from booking ${sr.request_code}`,
      principal.userId
    );

    const clearPackage =
      body.clearPackage === true ||
      ('packageId' in body && (body.packageId === null || body.packageId === ''));
    const chosenPackageId = clearPackage
      ? null
      : typeof body.packageId === 'string' && isValidUuid(body.packageId)
        ? body.packageId
        : (sr.package_id as string | null);

    let addedItems = false;
    if (chosenPackageId) {
      const pkgExists = await client.query('SELECT 1 FROM service_packages WHERE id = $1 LIMIT 1', [chosenPackageId]);
      if (pkgExists.rowCount && pkgExists.rowCount > 0) {
        const pkgItems = await client.query(
          `SELECT pi.*, p.default_price AS live_part_price
           FROM service_package_items pi
           LEFT JOIN part_catalog_items p ON p.id = pi.part_item_id
           WHERE pi.package_id = $1`,
          [chosenPackageId]
        );
        for (const pi of pkgItems.rows) {
          const price =
            pi.part_item_id && pi.live_part_price != null ? toNum(pi.live_part_price) : toNum(pi.unit_price);
          const qty = Math.max(1, Number(pi.quantity) || 1);
          await client.query(
            `INSERT INTO job_line_items
               (id, job_id, part_item_id, item_type, label_snapshot, unit_price_snapshot, quantity, line_total, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())`,
            [
              crypto.randomUUID(),
              jobId,
              pi.part_item_id ?? null,
              pi.item_type,
              pi.label,
              price,
              qty,
              round2(price * qty),
            ]
          );
          addedItems = true;
        }
      }
    }

    if (Array.isArray(body.initialParts)) {
      for (const rawPart of body.initialParts) {
        const pr = (rawPart ?? {}) as Record<string, unknown>;
        if (typeof pr.partItemId !== 'string' || !isValidUuid(pr.partItemId)) continue;
        const partRes = await client.query(
          'SELECT id, name, default_price FROM part_catalog_items WHERE id = $1 LIMIT 1',
          [pr.partItemId]
        );
        if (partRes.rowCount === 0) continue;
        const part = partRes.rows[0];
        const qty = Math.max(1, Number.isFinite(Number(pr.quantity)) ? Math.floor(Number(pr.quantity)) : 1);
        const price = toNum(part.default_price);
        await client.query(
          `INSERT INTO job_line_items
             (id, job_id, part_item_id, item_type, label_snapshot, unit_price_snapshot, quantity, line_total, created_at)
           VALUES ($1, $2, $3, 'PART', $4, $5, $6, $7, NOW())`,
          [crypto.randomUUID(), jobId, part.id, part.name, price, qty, round2(price * qty)]
        );
        addedItems = true;
      }
    }

    if (addedItems) {
      await recalculateJobTotals(client, jobId);
    }

    await client.query(
      `UPDATE service_requests
       SET status = 'ARRIVED',
           plate_number = $1,
           converted_job_id = $2,
           arrived_at = NOW(),
           accepted_by_user_id = COALESCE(accepted_by_user_id, $3),
           accepted_at = COALESCE(accepted_at, NOW()),
           updated_at = NOW()
       WHERE id = $4`,
      [cleanPlate, jobId, principal.userId, id]
    );

    const [reloadedReq, jobDto] = await Promise.all([
      client.query(`${REQUEST_SELECT} WHERE sr.id = $1 LIMIT 1`, [id]),
      fetchJobDto(client, jobId),
    ]);
    return { request: formatRequest(reloadedReq.rows[0]), job: jobDto };
  });

  return c.json(result, 201);
});

requestRoutes.get('/:id/whatsapp-link', async (c) => {
  requireStaff(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Booking request not found.');

  const res = await query(`${REQUEST_SELECT} WHERE sr.id = $1 LIMIT 1`, [id]);
  if (res.rowCount === 0) throw new HttpError(404, 'Booking request not found.');
  const sr = res.rows[0];
  const sRes = await query('SELECT * FROM shop_settings WHERE id = 1 LIMIT 1');
  const s = sRes.rows[0];

  const useTamil = Boolean(s?.tamil_whatsapp);
  const trackUrl = `${config.publicBaseUrl}/track/${sr.tracking_token}`;
  const arrivalDate = new Date(sr.expected_arrival_at).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
  const slotLabel = sr.arrival_slot ? ` (${sr.arrival_slot})` : '';
  const statusStr = String(sr.status);

  const lines: string[] = [];
  if (useTamil) {
    lines.push(`வணக்கம் ${sr.customer_name},`);
    lines.push('மோட்டோ பிளானட் - Work & Service (Marthandam)');
    lines.push('');
    lines.push(`Bike: ${sr.make} ${sr.model}`);
    lines.push(`Booking ID: ${sr.request_code}`);
    if (statusStr === 'ACCEPTED') {
      lines.push(`உங்கள் பதிவு ஏற்கப்பட்டது! வருகை நேரம்: ${arrivalDate}${slotLabel}.`);
    } else if (statusStr === 'DECLINED') {
      lines.push('மன்னிக்கவும், இந்த நேரத்தில் பதிவு ஏற்க முடியவில்லை.');
    } else {
      lines.push(`வருகை நேரம்: ${arrivalDate}${slotLabel}`);
    }
  } else {
    lines.push(`Hi ${sr.customer_name},`);
    lines.push('Moto Planet - Work & Service, Marthandam');
    lines.push('');
    lines.push(`Bike: ${sr.make} ${sr.model}`);
    lines.push(`Booking ID: ${sr.request_code}`);
    if (statusStr === 'ACCEPTED') {
      lines.push(`Your booking is ACCEPTED! Please bring your bike on ${arrivalDate}${slotLabel}.`);
    } else if (statusStr === 'DECLINED') {
      lines.push('Sorry, we could not accept this booking slot right now.');
    } else {
      lines.push(`Expected arrival: ${arrivalDate}${slotLabel}`);
    }
  }
  if (sr.staff_note) lines.push(`Note: ${sr.staff_note}`);
  lines.push('');
  lines.push('Track booking & live service status:');
  lines.push(trackUrl);

  const message = lines.join('\n');
  let digits = String(sr.customer_phone || '').replace(/\D/g, '');
  if (digits.length === 10) digits = `91${digits}`;
  const url = `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
  return c.json({ url, message, trackingUrl: trackUrl });
});
