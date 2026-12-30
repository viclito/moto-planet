import crypto from 'node:crypto';
import { Hono } from 'hono';
import { config } from '../config.js';
import { query, withTransaction, type DbExecutor } from '../db.js';
import { requireAdmin, requirePrincipal, requireStaff } from '../security.js';
import {
  HttpError,
  JOB_STATUSES,
  isBlank,
  isDoneStatus,
  isInCustody,
  isStaffRole,
  isValidUuid,
  round2,
  toIso,
  toNullableIso,
  toNullableNum,
  toNum,
  type JobPriority,
  type JobStatus,
  type JobType,
  type LineItemType,
  type PaymentMethod,
  type PaymentStatus,
} from '../types.js';

const SHOP_TIME_ZONE = 'Asia/Kolkata';

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SHOP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: SHOP_TIME_ZONE,
  weekday: 'short',
});

function toShopDateString(input: Date | string): string {
  const d = input instanceof Date ? input : new Date(input);
  return dateFormatter.format(d); // YYYY-MM-DD in Asia/Kolkata
}

function addDaysToDateKey(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function weekdayLetter(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return weekdayFormatter.format(dt).slice(0, 1);
}

export function generateJobCode(): string {
  return `MP-${crypto.randomInt(1000, 10000)}`;
}

export function generateTrackingToken(): string {
  return crypto.randomBytes(8).toString('hex');
}

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.startsWith('91') && digits.length === 12) return `+${digits}`;
  return raw.trim();
}

function parseJobStatus(raw: unknown): JobStatus | null {
  if (typeof raw !== 'string') return null;
  const up = raw.trim().toUpperCase() as JobStatus;
  return JOB_STATUSES.includes(up) ? up : null;
}

export function parseJobType(raw: unknown): JobType {
  const valid: JobType[] = [
    'QUICK_SERVICE',
    'GENERAL_SERVICE',
    'MAJOR_REPAIR',
    'ACCIDENT_REBUILD',
    'ELECTRICAL',
    'TYRE_BRAKE',
  ];
  if (typeof raw === 'string' && valid.includes(raw.trim().toUpperCase() as JobType)) {
    return raw.trim().toUpperCase() as JobType;
  }
  return 'QUICK_SERVICE';
}

export function parseJobPriority(raw: unknown): JobPriority {
  const valid: JobPriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
  if (typeof raw === 'string' && valid.includes(raw.trim().toUpperCase() as JobPriority)) {
    return raw.trim().toUpperCase() as JobPriority;
  }
  return 'NORMAL';
}

function parseLineItemType(raw: unknown): LineItemType {
  return typeof raw === 'string' && raw.trim().toUpperCase() === 'LABOR' ? 'LABOR' : 'PART';
}

function parsePaymentStatus(raw: unknown): PaymentStatus | null {
  if (typeof raw !== 'string') return null;
  const up = raw.trim().toUpperCase();
  if (up === 'UNPAID' || up === 'PARTIAL' || up === 'PAID') return up;
  return null;
}

function parsePaymentMethod(raw: unknown): PaymentMethod | null {
  if (typeof raw !== 'string') return null;
  const up = raw.trim().toUpperCase();
  if (up === 'CASH' || up === 'UPI' || up === 'CARD') return up;
  return null;
}

export async function fetchJobDto(db: DbExecutor, jobId: string) {
  const res = await db.query(
    `SELECT j.*,
            u.display_name AS customer_user_name,
            am.display_name AS assigned_user_name,
            cr.name AS cust_rec_name,
            cr.phone_whatsapp AS cust_rec_phone,
            v.make AS v_make,
            v.model AS v_model,
            v.plate_number AS v_plate
     FROM service_jobs j
     JOIN users u ON u.id = j.customer_id
     LEFT JOIN users am ON am.id = j.assigned_mechanic_id
     LEFT JOIN customers cr ON cr.id = j.customer_record_id
     LEFT JOIN vehicles v ON v.id = j.vehicle_id
     WHERE j.id = $1
     LIMIT 1`,
    [jobId]
  );
  if (res.rowCount === 0) return null;
  const j = res.rows[0];
  const itemsRes = await db.query(
    'SELECT * FROM job_line_items WHERE job_id = $1 ORDER BY created_at ASC',
    [jobId]
  );
  return formatJobRow(j, itemsRes.rows);
}

function formatJobRow(j: Record<string, unknown>, itemRows: Record<string, unknown>[]) {
  const vehicleLabel = j.v_make && j.v_model ? `${j.v_make} ${j.v_model}` : null;
  const trackingToken = (j.tracking_token as string | null) ?? null;
  const trackingUrl = trackingToken ? `${config.publicBaseUrl}/track/${trackingToken}` : null;

  return {
    id: j.id,
    jobCode: j.job_code,
    trackingToken,
    trackingUrl,
    customerId: j.customer_id,
    customerName: (j.cust_rec_name as string | null) ?? (j.customer_user_name as string | null) ?? 'Customer',
    customerPhone: (j.cust_rec_phone as string | null) ?? null,
    vehicleId: (j.vehicle_id as string | null) ?? null,
    vehicleLabel,
    vehicleBrand: (j.v_make as string | null) ?? null,
    plateNumber: (j.v_plate as string | null) ?? null,
    assignedMechanicName:
      (j.assigned_mechanic_label as string | null) ?? (j.assigned_user_name as string | null) ?? null,
    title: j.title,
    description: (j.description as string | null) ?? null,
    status: j.status,
    jobType: j.job_type,
    priority: j.priority,
    estimatedCost: toNullableNum(j.estimated_cost),
    discountAmount: toNum(j.discount_amount),
    gstAmount: toNum(j.gst_amount),
    totalAmount: toNum(j.total_amount),
    paymentStatus: j.payment_status,
    paymentMethod: (j.payment_method as string | null) ?? null,
    paidAmount: toNum(j.paid_amount),
    receivedAt: toNullableIso(j.received_at),
    promisedAt: toNullableIso(j.promised_at),
    deliveredAt: toNullableIso(j.delivered_at),
    lastWhatsappSentAt: toNullableIso(j.last_whatsapp_sent_at),
    createdAt: toIso(j.created_at),
    updatedAt: toIso(j.updated_at),
    items: itemRows.map((i) => ({
      id: i.id,
      partItemId: (i.part_item_id as string | null) ?? null,
      itemType: i.item_type,
      label: i.label_snapshot,
      unitPrice: toNum(i.unit_price_snapshot),
      quantity: Number(i.quantity),
      lineTotal: toNum(i.line_total),
    })),
  };
}

export async function recalculateJobTotals(db: DbExecutor, jobId: string): Promise<void> {
  const [sumRes, jobRes, settingsRes] = await Promise.all([
    db.query<{ subtotal: string }>(
      'SELECT COALESCE(SUM(line_total), 0)::text AS subtotal FROM job_line_items WHERE job_id = $1',
      [jobId]
    ),
    db.query<{ discount_amount: string }>('SELECT discount_amount FROM service_jobs WHERE id = $1 LIMIT 1', [
      jobId,
    ]),
    db.query('SELECT gst_enabled, gst_percent FROM shop_settings WHERE id = 1 LIMIT 1'),
  ]);
  const subtotal = round2(toNum(sumRes.rows[0]?.subtotal));
  const rawDiscount = Math.max(0, toNum(jobRes.rows[0]?.discount_amount));
  const discount = round2(Math.min(rawDiscount, subtotal));
  const taxable = round2(Math.max(0, subtotal - discount));
  const settings = settingsRes.rows[0];
  let gst = 0;
  if (settings && Boolean(settings.gst_enabled)) {
    const pct = toNum(settings.gst_percent);
    if (pct > 0) gst = round2((taxable * pct) / 100);
  }
  const total = round2(taxable + gst);
  await db.query(
    'UPDATE service_jobs SET discount_amount = $1, gst_amount = $2, total_amount = $3, updated_at = NOW() WHERE id = $4',
    [discount, gst, total, jobId]
  );
}

export async function recordStatusEvent(
  db: DbExecutor,
  jobId: string,
  status: JobStatus,
  note: string | null,
  actorUserId: string | null
) {
  await db.query(
    `INSERT INTO job_status_events (id, job_id, status, note, changed_by_user_id, changed_at)
     VALUES ($1, $2, $3, $4, $5, NOW())`,
    [crypto.randomUUID(), jobId, status, note && note.trim() ? note.trim() : null, actorUserId]
  );
}

export const jobRoutes = new Hono();

jobRoutes.get('/', async (c) => {
  const principal = requirePrincipal(c);
  const jobsRes = isStaffRole(principal.role)
    ? await query(
        `SELECT j.*,
                u.display_name AS customer_user_name,
                am.display_name AS assigned_user_name,
                cr.name AS cust_rec_name,
                cr.phone_whatsapp AS cust_rec_phone,
                v.make AS v_make,
                v.model AS v_model,
                v.plate_number AS v_plate
         FROM service_jobs j
         JOIN users u ON u.id = j.customer_id
         LEFT JOIN users am ON am.id = j.assigned_mechanic_id
         LEFT JOIN customers cr ON cr.id = j.customer_record_id
         LEFT JOIN vehicles v ON v.id = j.vehicle_id
         ORDER BY j.created_at DESC`
      )
    : await query(
        `SELECT j.*,
                u.display_name AS customer_user_name,
                am.display_name AS assigned_user_name,
                cr.name AS cust_rec_name,
                cr.phone_whatsapp AS cust_rec_phone,
                v.make AS v_make,
                v.model AS v_model,
                v.plate_number AS v_plate
         FROM service_jobs j
         JOIN users u ON u.id = j.customer_id
         LEFT JOIN users am ON am.id = j.assigned_mechanic_id
         LEFT JOIN customers cr ON cr.id = j.customer_record_id
         LEFT JOIN vehicles v ON v.id = j.vehicle_id
         WHERE j.customer_id = $1
         ORDER BY j.created_at DESC`,
        [principal.userId]
      );

  if (jobsRes.rowCount === 0) return c.json([]);
  const jobIds = jobsRes.rows.map((r) => String(r.id));
  const itemsRes = await query(
    'SELECT * FROM job_line_items WHERE job_id = ANY($1::uuid[]) ORDER BY created_at ASC',
    [jobIds]
  );
  const itemsByJob = new Map<string, Record<string, unknown>[]>();
  for (const it of itemsRes.rows) {
    const jid = String(it.job_id);
    const list = itemsByJob.get(jid) ?? [];
    list.push(it);
    itemsByJob.set(jid, list);
  }
  return c.json(jobsRes.rows.map((j) => formatJobRow(j, itemsByJob.get(String(j.id)) ?? [])));
});

jobRoutes.get('/summary', async (c) => {
  requireAdmin(c);
  const range = (c.req.query('range') || 'DAY').toUpperCase();
  const res = await query('SELECT * FROM service_jobs ORDER BY created_at DESC');
  const allJobs = res.rows;

  const now = new Date();
  const todayKey = toShopDateString(now);
  const rangeStartKey =
    range === 'MONTH'
      ? addDaysToDateKey(todayKey, -29)
      : range === 'WEEK'
        ? addDaysToDateKey(todayKey, -6)
        : todayKey;

  let inCustody = 0;
  let waiting = 0;
  let inProgress = 0;
  let waitingParts = 0;
  let ready = 0;
  let overdue = 0;
  let deliveredInRange = 0;
  let collectedInRange = 0;
  let cashCollected = 0;
  let upiCollected = 0;
  let cardCollected = 0;
  let unpaidTotal = 0;
  let totalTurnaroundMinutes = 0;
  let turnaroundSamples = 0;

  for (const j of allJobs) {
    const st = j.status as JobStatus;
    const totalAmt = toNum(j.total_amount);
    const paidAmt = toNum(j.paid_amount);

    if (isInCustody(st)) {
      inCustody++;
      if (st === 'RECEIVED' || st === 'PENDING' || st === 'DIAGNOSING') waiting++;
      if (st === 'IN_PROGRESS') inProgress++;
      if (st === 'WAITING_PARTS') waitingParts++;
      if (st === 'READY') ready++;
      if (j.promised_at && new Date(j.promised_at).getTime() < now.getTime()) overdue++;
      unpaidTotal += Math.max(0, totalAmt - paidAmt);
    } else if (isDoneStatus(st)) {
      const doneAt = new Date(j.delivered_at ?? j.updated_at);
      if (toShopDateString(doneAt) >= rangeStartKey) deliveredInRange++;
      if (j.received_at) {
        const recAt = new Date(j.received_at);
        if (doneAt.getTime() > recAt.getTime()) {
          totalTurnaroundMinutes += (doneAt.getTime() - recAt.getTime()) / 60000;
          turnaroundSamples++;
        }
      }
      unpaidTotal += Math.max(0, totalAmt - paidAmt);
    }

    if (paidAmt > 0) {
      const paidAt = new Date(j.paid_at ?? j.updated_at);
      if (toShopDateString(paidAt) >= rangeStartKey) {
        collectedInRange += paidAmt;
        if (j.payment_method === 'CASH') cashCollected += paidAmt;
        else if (j.payment_method === 'UPI') upiCollected += paidAmt;
        else if (j.payment_method === 'CARD') cardCollected += paidAmt;
      }
    }
  }

  const dailyBars = [];
  for (let i = 6; i >= 0; i--) {
    const dayKey = addDaysToDateKey(todayKey, -i);
    let deliveredCount = 0;
    let collectedAmount = 0;
    for (const j of allJobs) {
      if (isDoneStatus(j.status as JobStatus)) {
        const doneAt = new Date(j.delivered_at ?? j.updated_at);
        if (toShopDateString(doneAt) === dayKey) deliveredCount++;
      }
      const paidAmt = toNum(j.paid_amount);
      if (paidAmt > 0) {
        const paidAt = new Date(j.paid_at ?? j.updated_at);
        if (toShopDateString(paidAt) === dayKey) collectedAmount += paidAmt;
      }
    }
    dailyBars.push({
      date: dayKey,
      label: weekdayLetter(dayKey),
      deliveredCount,
      collectedAmount: round2(collectedAmount),
    });
  }

  const avgTurnaroundHours =
    turnaroundSamples === 0 ? 0 : Math.round(totalTurnaroundMinutes / 60 / turnaroundSamples);

  return c.json({
    inCustody,
    waiting,
    inProgress,
    waitingParts,
    ready,
    overdue,
    deliveredInRange,
    collectedInRange: round2(collectedInRange),
    cashCollected: round2(cashCollected),
    upiCollected: round2(upiCollected),
    cardCollected: round2(cardCollected),
    unpaidTotal: round2(unpaidTotal),
    avgTurnaroundHours,
    dailyBars,
  });
});

jobRoutes.post('/intake', async (c) => {
  const principal = requireStaff(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

  if (isBlank(body.customerName) || isBlank(body.customerPhone)) {
    throw new HttpError(400, 'Customer name and WhatsApp phone are required.');
  }
  if (isBlank(body.make) || isBlank(body.model) || isBlank(body.plateNumber)) {
    throw new HttpError(400, 'Bike make, model, and plate number are required.');
  }
  if (isBlank(body.title)) {
    throw new HttpError(400, 'Enter the complaint or service title.');
  }

  const dto = await withTransaction(async (client) => {
    const actorRes = await client.query('SELECT id FROM users WHERE id = $1 LIMIT 1', [principal.userId]);
    if (actorRes.rowCount === 0) throw new HttpError(401, 'Account not found.');

    const normalizedPhone = normalizePhone(String(body.customerPhone));
    const custName = String(body.customerName).trim();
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

    const cleanMake = String(body.make).trim();
    const cleanModel = String(body.model).trim();
    const cleanPlate = String(body.plateNumber).trim().toUpperCase();

    // Auto-save custom bike models so they appear in future dropdowns
    let bikeModelId: string | null = null;
    if (typeof body.bikeModelId === 'string' && isValidUuid(body.bikeModelId)) {
      const bm = await client.query<{ id: string }>('SELECT id FROM bike_models WHERE id = $1 LIMIT 1', [
        body.bikeModelId,
      ]);
      if (bm.rowCount && bm.rowCount > 0) bikeModelId = bm.rows[0].id;
    }
    if (!bikeModelId) {
      const found = await client.query<{ id: string }>(
        'SELECT id FROM bike_models WHERE LOWER(brand) = LOWER($1) AND LOWER(model_name) = LOWER($2) LIMIT 1',
        [cleanMake, cleanModel]
      );
      if (found.rowCount && found.rowCount > 0) {
        bikeModelId = found.rows[0].id;
      } else {
        bikeModelId = crypto.randomUUID();
        await client.query(
          'INSERT INTO bike_models (id, brand, model_name, created_at) VALUES ($1, $2, $3, NOW())',
          [bikeModelId, cleanMake, cleanModel]
        );
      }
    }

    const modelYearInput = Number(body.modelYear);
    const mileageInput = Number(body.mileageKm);
    const existingVehicle = await client.query<{ id: string; model_year: number; mileage_km: number }>(
      'SELECT id, model_year, mileage_km FROM vehicles WHERE LOWER(plate_number) = LOWER($1) LIMIT 1',
      [cleanPlate]
    );
    let vehicleId: string;
    if (existingVehicle.rowCount && existingVehicle.rowCount > 0) {
      vehicleId = existingVehicle.rows[0].id;
      const year =
        Number.isFinite(modelYearInput) && modelYearInput >= 1950
          ? Math.floor(modelYearInput)
          : Number(existingVehicle.rows[0].model_year);
      const mileage =
        Number.isFinite(mileageInput) && mileageInput >= 0
          ? Math.floor(mileageInput)
          : Number(existingVehicle.rows[0].mileage_km);
      await client.query(
        `UPDATE vehicles
         SET customer_record_id = $1, bike_model_id = $2, make = $3, model = $4, model_year = $5, mileage_km = $6, updated_at = NOW()
         WHERE id = $7`,
        [customerRecordId, bikeModelId, cleanMake, cleanModel, year, mileage, vehicleId]
      );
    } else {
      vehicleId = crypto.randomUUID();
      const year = Number.isFinite(modelYearInput) && modelYearInput >= 1950 ? Math.floor(modelYearInput) : 2024;
      const mileage = Number.isFinite(mileageInput) && mileageInput >= 0 ? Math.floor(mileageInput) : 0;
      await client.query(
        `INSERT INTO vehicles
           (id, owner_id, customer_record_id, bike_model_id, make, model, model_year, plate_number, mileage_km, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())`,
        [vehicleId, principal.userId, customerRecordId, bikeModelId, cleanMake, cleanModel, year, cleanPlate, mileage]
      );
    }

    const jobId = crypto.randomUUID();
    const estCost = toNullableNum(body.estimatedCost);
    const validEst = estCost !== null && estCost >= 0 ? estCost : null;
    const promisedAt = toNullableIso(body.promisedAt);

    await client.query(
      `INSERT INTO service_jobs
         (id, job_code, tracking_token, customer_id, customer_record_id, vehicle_id, assigned_mechanic_id,
          assigned_mechanic_label, title, description, status, job_type, priority, estimated_cost,
          gst_amount, total_amount, payment_status, paid_amount, promised_at, received_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'RECEIVED', $11, $12, $13, 0, 0, 'UNPAID', 0, $14, NOW(), NOW(), NOW())`,
      [
        jobId,
        generateJobCode(),
        generateTrackingToken(),
        principal.userId,
        customerRecordId,
        vehicleId,
        principal.userId,
        isBlank(body.assignedMechanicLabel) ? 'J. Vigin (Owner)' : String(body.assignedMechanicLabel).trim(),
        String(body.title).trim(),
        isBlank(body.description) ? null : String(body.description).trim(),
        parseJobType(body.jobType),
        parseJobPriority(body.priority),
        validEst,
        promisedAt,
      ]
    );

    await recordStatusEvent(client, jobId, 'RECEIVED', 'Bike checked in at Moto Planet', principal.userId);

    let addedItems = false;

    if (typeof body.packageId === 'string' && isValidUuid(body.packageId)) {
      const pkgExists = await client.query('SELECT 1 FROM service_packages WHERE id = $1 LIMIT 1', [body.packageId]);
      if (pkgExists.rowCount && pkgExists.rowCount > 0) {
        const pkgItems = await client.query(
          `SELECT pi.*, p.default_price AS live_part_price
           FROM service_package_items pi
           LEFT JOIN part_catalog_items p ON p.id = pi.part_item_id
           WHERE pi.package_id = $1`,
          [body.packageId]
        );
        for (const pi of pkgItems.rows) {
          const price = pi.part_item_id && pi.live_part_price != null ? toNum(pi.live_part_price) : toNum(pi.unit_price);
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

    return fetchJobDto(client, jobId);
  });

  return c.json(dto, 201);
});

jobRoutes.post('/', async (c) => {
  const principal = requirePrincipal(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (title.length < 3) {
    throw new HttpError(400, 'Enter a brief service title (min 3 characters).');
  }

  const dto = await withTransaction(async (client) => {
    const userRes = await client.query('SELECT id FROM users WHERE id = $1 LIMIT 1', [principal.userId]);
    if (userRes.rowCount === 0) throw new HttpError(401, 'Account not found.');

    let vehicleId: string | null = null;
    let customerRecordId: string | null = null;
    if (typeof body.vehicleId === 'string' && body.vehicleId.trim()) {
      if (!isValidUuid(body.vehicleId)) throw new HttpError(404, 'Selected vehicle not found.');
      const vRes = await client.query(
        'SELECT id, owner_id, customer_record_id FROM vehicles WHERE id = $1 LIMIT 1',
        [body.vehicleId]
      );
      if (vRes.rowCount === 0) throw new HttpError(404, 'Selected vehicle not found.');
      if (!isStaffRole(principal.role) && vRes.rows[0].owner_id !== principal.userId) {
        throw new HttpError(403, 'Selected vehicle does not belong to you.');
      }
      vehicleId = vRes.rows[0].id;
      customerRecordId = vRes.rows[0].customer_record_id ?? null;
    }

    const jobId = crypto.randomUUID();
    await client.query(
      `INSERT INTO service_jobs
         (id, job_code, tracking_token, customer_id, customer_record_id, vehicle_id, title, description,
          status, job_type, priority, estimated_cost, scheduled_for, gst_amount, total_amount,
          payment_status, paid_amount, received_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING', $9, $10, $11, $12, 0, 0, 'UNPAID', 0, NOW(), NOW(), NOW())`,
      [
        jobId,
        generateJobCode(),
        generateTrackingToken(),
        principal.userId,
        customerRecordId,
        vehicleId,
        title,
        isBlank(body.description) ? null : String(body.description).trim(),
        parseJobType(body.jobType),
        parseJobPriority(body.priority),
        toNullableNum(body.estimatedCost),
        toNullableIso(body.scheduledFor),
      ]
    );
    await recordStatusEvent(client, jobId, 'PENDING', 'Service request created', principal.userId);
    return fetchJobDto(client, jobId);
  });

  return c.json(dto, 201);
});

jobRoutes.patch('/:id/status', async (c) => {
  const principal = requirePrincipal(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Service job not found.');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const status = parseJobStatus(body.status);
  if (!status) throw new HttpError(400, 'Status is required.');

  const dto = await withTransaction(async (client) => {
    const jobRes = await client.query('SELECT * FROM service_jobs WHERE id = $1 LIMIT 1', [id]);
    if (jobRes.rowCount === 0) throw new HttpError(404, 'Service job not found.');
    const cur = jobRes.rows[0];

    const isOwner = cur.customer_id === principal.userId;
    let assignedMechanicLabel = cur.assigned_mechanic_label ?? null;
    let estimatedCost = cur.estimated_cost ?? null;
    let promisedAt = cur.promised_at ?? null;

    if (!isStaffRole(principal.role)) {
      if (!isOwner || status !== 'CANCELLED') {
        throw new HttpError(
          403,
          'Only shop staff can advance job status. Customers may cancel their own jobs.'
        );
      }
    } else {
      if (principal.role === 'ADMIN') {
        if (typeof body.assignedMechanicLabel === 'string' && body.assignedMechanicLabel.trim()) {
          assignedMechanicLabel = body.assignedMechanicLabel.trim();
        }
        if (body.estimatedCost !== undefined && body.estimatedCost !== null) {
          estimatedCost = toNullableNum(body.estimatedCost);
        }
      }
      if (body.promisedAt !== undefined && body.promisedAt !== null) {
        const parsedEta = toNullableIso(body.promisedAt);
        if (parsedEta) promisedAt = parsedEta;
      }
    }

    const setDelivered = isDoneStatus(status) && !cur.delivered_at;
    await client.query(
      `UPDATE service_jobs
       SET status = $1,
           assigned_mechanic_label = $2,
           estimated_cost = $3,
           promised_at = $4,
           delivered_at = CASE WHEN $5 THEN NOW() ELSE delivered_at END,
           updated_at = NOW()
       WHERE id = $6`,
      [status, assignedMechanicLabel, estimatedCost, promisedAt, setDelivered, id]
    );
    await recordStatusEvent(
      client,
      id,
      status,
      typeof body.note === 'string' ? body.note : null,
      principal.userId
    );
    return fetchJobDto(client, id);
  });

  return c.json(dto);
});

jobRoutes.post('/:id/items', async (c) => {
  const principal = requireAdmin(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Service job not found.');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  const unitPrice = body.unitPrice === undefined || body.unitPrice === null ? NaN : Number(body.unitPrice);
  if (!label || !Number.isFinite(unitPrice) || unitPrice < 0) {
    throw new HttpError(400, 'Label and valid price are required.');
  }

  const dto = await withTransaction(async (client) => {
    const jobRes = await client.query('SELECT id FROM service_jobs WHERE id = $1 LIMIT 1', [id]);
    if (jobRes.rowCount === 0) throw new HttpError(404, 'Service job not found.');

    const qty = Math.max(1, Number.isFinite(Number(body.quantity)) ? Math.floor(Number(body.quantity)) : 1);
    const itemType = parseLineItemType(body.itemType);
    const updateCatalog = body.updateCatalogRate === true;

    let part: { id: string; name: string; default_price: string } | null = null;
    if (typeof body.partItemId === 'string' && isValidUuid(body.partItemId)) {
      const partRes = await client.query<{ id: string; name: string; default_price: string }>(
        'SELECT id, name, default_price FROM part_catalog_items WHERE id = $1 LIMIT 1',
        [body.partItemId]
      );
      if (partRes.rowCount && partRes.rowCount > 0) part = partRes.rows[0];
    }

    if (part && toNum(part.default_price) !== unitPrice) {
      if (updateCatalog && principal.role !== 'ADMIN') {
        throw new HttpError(403, 'Only the owner can update master catalog prices.');
      }
      if (updateCatalog) {
        await client.query(
          'UPDATE part_catalog_items SET default_price = $1, updated_at = NOW() WHERE id = $2',
          [unitPrice, part.id]
        );
      }
      const actorRes = await client.query('SELECT display_name FROM users WHERE id = $1 LIMIT 1', [
        principal.userId,
      ]);
      const changedByName = actorRes.rows[0]?.display_name || principal.displayName || 'Staff';
      await client.query(
        `INSERT INTO part_price_audit_log
           (id, part_item_id, job_id, part_label, old_price, new_price, updated_catalog, changed_by_user_id, changed_by_name, changed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
        [
          crypto.randomUUID(),
          part.id,
          id,
          part.name,
          toNum(part.default_price),
          unitPrice,
          updateCatalog,
          actorRes.rowCount ? principal.userId : null,
          changedByName,
        ]
      );
    }

    await client.query(
      `INSERT INTO job_line_items
         (id, job_id, part_item_id, item_type, label_snapshot, unit_price_snapshot, quantity, line_total, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())`,
      [
        crypto.randomUUID(),
        id,
        part?.id ?? null,
        itemType,
        label,
        unitPrice,
        qty,
        round2(unitPrice * qty),
      ]
    );

    await recalculateJobTotals(client, id);
    return fetchJobDto(client, id);
  });

  return c.json(dto);
});

jobRoutes.post('/:id/packages/:packageId', async (c) => {
  requireAdmin(c);
  const id = c.req.param('id');
  const packageId = c.req.param('packageId');
  if (!isValidUuid(id)) throw new HttpError(404, 'Service job not found.');
  if (!isValidUuid(packageId)) throw new HttpError(404, 'Service package not found.');

  const dto = await withTransaction(async (client) => {
    const jobRes = await client.query('SELECT id FROM service_jobs WHERE id = $1 LIMIT 1', [id]);
    if (jobRes.rowCount === 0) throw new HttpError(404, 'Service job not found.');
    const pkgRes = await client.query('SELECT id FROM service_packages WHERE id = $1 LIMIT 1', [packageId]);
    if (pkgRes.rowCount === 0) throw new HttpError(404, 'Service package not found.');

    const pkgItems = await client.query(
      `SELECT pi.*, p.default_price AS live_part_price
       FROM service_package_items pi
       LEFT JOIN part_catalog_items p ON p.id = pi.part_item_id
       WHERE pi.package_id = $1`,
      [packageId]
    );
    for (const pi of pkgItems.rows) {
      const price = pi.part_item_id && pi.live_part_price != null ? toNum(pi.live_part_price) : toNum(pi.unit_price);
      const qty = Math.max(1, Number(pi.quantity) || 1);
      await client.query(
        `INSERT INTO job_line_items
           (id, job_id, part_item_id, item_type, label_snapshot, unit_price_snapshot, quantity, line_total, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())`,
        [
          crypto.randomUUID(),
          id,
          pi.part_item_id ?? null,
          pi.item_type,
          pi.label,
          price,
          qty,
          round2(price * qty),
        ]
      );
    }

    await recalculateJobTotals(client, id);
    return fetchJobDto(client, id);
  });

  return c.json(dto);
});

jobRoutes.delete('/:id/items/:itemId', async (c) => {
  requireAdmin(c);
  const id = c.req.param('id');
  const itemId = c.req.param('itemId');
  if (!isValidUuid(id)) throw new HttpError(404, 'Service job not found.');
  if (!isValidUuid(itemId)) throw new HttpError(404, 'Line item not found.');

  const dto = await withTransaction(async (client) => {
    const jobRes = await client.query('SELECT id FROM service_jobs WHERE id = $1 LIMIT 1', [id]);
    if (jobRes.rowCount === 0) throw new HttpError(404, 'Service job not found.');
    const itemRes = await client.query('SELECT job_id FROM job_line_items WHERE id = $1 LIMIT 1', [itemId]);
    if (itemRes.rowCount === 0) throw new HttpError(404, 'Line item not found.');
    if (itemRes.rows[0].job_id !== id) throw new HttpError(403, 'Item does not belong to this job.');

    await client.query('DELETE FROM job_line_items WHERE id = $1', [itemId]);
    await recalculateJobTotals(client, id);
    return fetchJobDto(client, id);
  });

  return c.json(dto);
});

jobRoutes.patch('/:id/discount', async (c) => {
  requireAdmin(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Service job not found.');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const raw = body.discountAmount === undefined || body.discountAmount === null ? 0 : Number(body.discountAmount);
  if (!Number.isFinite(raw) || raw < 0) {
    throw new HttpError(400, 'Discount cannot be negative.');
  }

  const dto = await withTransaction(async (client) => {
    const jobRes = await client.query('SELECT id FROM service_jobs WHERE id = $1 LIMIT 1', [id]);
    if (jobRes.rowCount === 0) throw new HttpError(404, 'Service job not found.');
    await client.query('UPDATE service_jobs SET discount_amount = $1, updated_at = NOW() WHERE id = $2', [
      round2(raw),
      id,
    ]);
    await recalculateJobTotals(client, id);
    return fetchJobDto(client, id);
  });

  return c.json(dto);
});

jobRoutes.patch('/:id/payment', async (c) => {
  requireAdmin(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Service job not found.');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

  const dto = await withTransaction(async (client) => {
    const jobRes = await client.query('SELECT * FROM service_jobs WHERE id = $1 LIMIT 1', [id]);
    if (jobRes.rowCount === 0) throw new HttpError(404, 'Service job not found.');
    const cur = jobRes.rows[0];

    const paymentStatus = parsePaymentStatus(body.paymentStatus) ?? (cur.payment_status as PaymentStatus);
    const paymentMethod = parsePaymentMethod(body.paymentMethod) ?? (cur.payment_method as PaymentMethod | null);
    let paidAmount = toNum(cur.paid_amount);

    if (body.paidAmount !== undefined && body.paidAmount !== null) {
      paidAmount = Math.max(0, toNum(body.paidAmount));
    } else if (parsePaymentStatus(body.paymentStatus) === 'PAID') {
      paidAmount = toNum(cur.total_amount);
    } else if (parsePaymentStatus(body.paymentStatus) === 'UNPAID') {
      paidAmount = 0;
    }

    const setPaidAt = paidAmount > 0 && !cur.paid_at;
    await client.query(
      `UPDATE service_jobs
       SET payment_status = $1,
           payment_method = $2,
           paid_amount = $3,
           paid_at = CASE WHEN $4 THEN NOW() ELSE paid_at END,
           updated_at = NOW()
       WHERE id = $5`,
      [paymentStatus, paymentMethod, paidAmount, setPaidAt, id]
    );
    return fetchJobDto(client, id);
  });

  return c.json(dto);
});

jobRoutes.get('/:id/whatsapp-link', async (c) => {
  requireStaff(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Service job not found.');

  const res = await query(
    `SELECT j.*, cr.name AS cust_name, cr.phone_whatsapp AS cust_phone,
            v.make AS v_make, v.model AS v_model, v.plate_number AS v_plate
     FROM service_jobs j
     LEFT JOIN customers cr ON cr.id = j.customer_record_id
     LEFT JOIN vehicles v ON v.id = j.vehicle_id
     WHERE j.id = $1 LIMIT 1`,
    [id]
  );
  if (res.rowCount === 0) throw new HttpError(404, 'Service job not found.');
  const job = res.rows[0];
  const sRes = await query('SELECT * FROM shop_settings WHERE id = 1 LIMIT 1');
  const s = sRes.rows[0];

  const customerPhone = (job.cust_phone as string | null) ?? '';
  const customerName = (job.cust_name as string | null) ?? 'Rider';
  const bikeLabel =
    job.v_make && job.v_model
      ? `${job.v_make} ${job.v_model} (${job.v_plate ?? job.job_code})`
      : 'your bike';
  const trackUrl = job.tracking_token
    ? `${config.publicBaseUrl}/track/${job.tracking_token}`
    : config.publicBaseUrl;
  const statusLabel = String(job.status).replace(/_/g, ' ');
  const useTamil = Boolean(s?.tamil_whatsapp);
  const currency = s?.currency_symbol ?? '₹';

  const lines: string[] = [];
  if (useTamil) {
    lines.push(`வணக்கம் ${customerName},`);
    lines.push('மோட்டோ பிளானட் - Work & Service (Marthandam)');
    lines.push('');
    lines.push(`Bike: ${bikeLabel}`);
    lines.push(`Job ID: ${job.job_code}`);
    lines.push(`நிலை (Status): ${statusLabel}`);
  } else {
    lines.push(`Hi ${customerName},`);
    lines.push('Moto Planet - Work & Service, Marthandam');
    lines.push('');
    lines.push(`Bike: ${bikeLabel}`);
    lines.push(`Job ID: ${job.job_code}`);
    lines.push(`Status: ${statusLabel}`);
  }

  const discAmt = toNum(job.discount_amount);
  const totalAmt = toNum(job.total_amount);
  const estAmt = toNullableNum(job.estimated_cost);
  const done = isDoneStatus(job.status as JobStatus);

  if (discAmt > 0) {
    lines.push(`${useTamil ? 'தள்ளுபடி (Discount): -' : 'Discount: -'}${currency}${Math.round(discAmt)}`);
  }
  if (totalAmt > 0) {
    lines.push(`${done ? 'Bill Total: ' : 'Current Total: '}${currency}${Math.round(totalAmt)}`);
  }
  if (estAmt !== null && estAmt > 0 && !done) {
    lines.push(`${useTamil ? 'தோராய செலவு (Est. Cost): ' : 'Est. Cost (Approx): '}${currency}${Math.round(estAmt)}`);
  }
  lines.push('');
  lines.push('Track live status:');
  lines.push(trackUrl);

  const message = lines.join('\n');
  let digits = customerPhone.replace(/\D/g, '');
  if (digits.length === 10) digits = `91${digits}`;
  const url = `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;

  await query('UPDATE service_jobs SET last_whatsapp_sent_at = NOW(), updated_at = NOW() WHERE id = $1', [id]);
  return c.json({ url, message, trackingUrl: trackUrl });
});

jobRoutes.delete('/:id', async (c) => {
  requireAdmin(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Service job not found.');
  const existing = await query('SELECT id FROM service_jobs WHERE id = $1 LIMIT 1', [id]);
  if (existing.rowCount === 0) throw new HttpError(404, 'Service job not found.');
  await query('DELETE FROM service_jobs WHERE id = $1', [id]);
  return c.body(null, 204);
});
