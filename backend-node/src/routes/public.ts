import crypto from 'node:crypto';
import { Hono } from 'hono';
import { config } from '../config.js';
import { query } from '../db.js';
import {
  ACTIVE_WORK_STATUSES,
  HttpError,
  isBlank,
  isValidUuid,
  toIso,
  toNullableIso,
  toNullableNum,
  toNum,
} from '../types.js';
import { generateTrackingToken, normalizePhone } from './jobs.js';

const ipBuckets = new Map<string, number[]>();
const IP_WINDOW_MS = 15 * 60 * 1000;
const IP_MAX_REQUESTS = 5;

const checkBuckets = new Map<string, number[]>();
const CHECK_MAX_REQUESTS = 40;

function checkIpRateLimit(ip: string): void {
  const now = Date.now();
  const recent = (ipBuckets.get(ip) ?? []).filter((ts) => now - ts < IP_WINDOW_MS);
  if (recent.length >= IP_MAX_REQUESTS) {
    throw new HttpError(429, 'Too many booking requests from this network. Please try again in a few minutes.');
  }
  recent.push(now);
  ipBuckets.set(ip, recent);
}

function checkLookupRateLimit(ip: string): void {
  const now = Date.now();
  const recent = (checkBuckets.get(ip) ?? []).filter((ts) => now - ts < IP_WINDOW_MS);
  if (recent.length >= CHECK_MAX_REQUESTS) {
    throw new HttpError(429, 'Too many lookups. Please try again shortly.');
  }
  recent.push(now);
  checkBuckets.set(ip, recent);
}

function normalizePlateKey(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function normalizeShortCode(raw: string): string {
  const upper = raw.trim().toUpperCase();
  const m = upper.match(/^(BK|MP)-?(\d{4,6})$/);
  return m ? `${m[1]}-${m[2]}` : upper;
}

function generateRequestCode(): string {
  return `BK-${crypto.randomInt(1000, 10000)}`;
}

export const publicRoutes = new Hono();

publicRoutes.get('/shop', async (c) => {
  const [settingsRes, modelsRes, mechRes, pkgRes, pkgItemsRes] = await Promise.all([
    query('SELECT * FROM shop_settings WHERE id = 1 LIMIT 1'),
    query<{ brand: string; model_name: string }>(
      'SELECT brand, model_name FROM bike_models ORDER BY brand ASC, model_name ASC'
    ),
    query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM shop_mechanics WHERE active = TRUE'),
    query<{ id: string; name: string; brand: string; description: string | null }>(
      'SELECT id, name, brand, description FROM service_packages ORDER BY name ASC'
    ),
    query<{ package_id: string; label: string; item_type: string; unit_price: string; quantity: number }>(
      'SELECT package_id, label, item_type, unit_price, quantity FROM service_package_items'
    ),
  ]);

  const s = settingsRes.rows[0];
  const seen = new Set<string>();
  const brands: string[] = [];
  for (const row of modelsRes.rows) {
    const clean = (row.brand || '').trim();
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      brands.push(clean);
    }
  }
  brands.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));

  const safeMechanics = Math.max(Number(mechRes.rows[0]?.cnt ?? '0'), 1);

  const itemsByPkg = new Map<
    string,
    { label: string; itemType: string; quantity: number; unitPrice: number }[]
  >();
  for (const it of pkgItemsRes.rows) {
    const list = itemsByPkg.get(it.package_id) ?? [];
    list.push({
      label: it.label,
      itemType: it.item_type,
      quantity: Number(it.quantity),
      unitPrice: toNum(it.unit_price),
    });
    itemsByPkg.set(it.package_id, list);
  }

  const packages = pkgRes.rows.map((pkg) => {
    const rawItems = itemsByPkg.get(pkg.id) ?? [];
    const totalPrice = rawItems.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
    return {
      id: pkg.id,
      name: pkg.name,
      brand: pkg.brand,
      description: pkg.description,
      totalPrice,
      itemCount: rawItems.length,
      items: rawItems.map((i) => ({ label: i.label, itemType: i.itemType, quantity: i.quantity })),
    };
  });

  // Safe live workshop availability count — returns null on failure so website hides card cleanly
  let liveStatus: {
    bikesInShop: number;
    bikesInProgress: number;
    readyForPickup: number;
    status: 'AVAILABLE' | 'BUSY' | 'FULL';
  } | null = null;
  try {
    const countRes = await query<{ active_cnt: string; ready_cnt: string }>(
      `SELECT
         COUNT(*) FILTER (WHERE status = ANY($1::text[]))::text AS active_cnt,
         COUNT(*) FILTER (WHERE status = 'READY')::text AS ready_cnt
       FROM service_jobs`,
      [ACTIVE_WORK_STATUSES]
    );
    const inProgress = Number(countRes.rows[0]?.active_cnt ?? '0');
    const ready = Number(countRes.rows[0]?.ready_cnt ?? '0');
    const bikesInShop = inProgress + ready;
    const status: 'AVAILABLE' | 'BUSY' | 'FULL' =
      inProgress <= safeMechanics ? 'AVAILABLE' : inProgress <= safeMechanics * 2 ? 'BUSY' : 'FULL';
    liveStatus = {
      bikesInShop,
      bikesInProgress: inProgress,
      readyForPickup: ready,
      status,
    };
  } catch {
    liveStatus = null;
  }

  return c.json({
    shopName: s?.shop_name ?? 'Moto Planet - Work & Service',
    shopNameTamil: s?.shop_name_tamil ?? 'மோட்டோ பிளானட்',
    proprietorName: s?.proprietor_name ?? 'J. Vigin',
    location: s?.location ?? 'Keezh Pammam, Marthandam',
    phoneWhatsapp: s?.phone_whatsapp ?? '+916382073358',
    currencySymbol: s?.currency_symbol ?? '₹',
    countryCode: s?.country_code ?? '+91',
    brands,
    models: modelsRes.rows
      .filter((r) => r.brand?.trim() && r.model_name?.trim())
      .map((r) => ({ brand: r.brand.trim(), modelName: r.model_name.trim() })),
    modelCount: modelsRes.rows.length,
    mechanicCount: safeMechanics,
    packages,
    liveStatus,
  });
});

publicRoutes.post('/requests', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

  // Honeypot spam trap — silently pretend success if a bot filled the hidden field
  if (typeof body.website === 'string' && body.website.trim().length > 0) {
    return c.json(
      {
        requestCode: 'BK-0000',
        trackingToken: 'received',
        trackingUrl: `${config.publicBaseUrl}/track`,
        status: 'NEW',
      },
      201
    );
  }

  const forwarded = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || 'local';
  const ip = forwarded.split(',')[0].trim() || 'local';
  checkIpRateLimit(ip);

  if (isBlank(body.customerName) || isBlank(body.customerPhone)) {
    throw new HttpError(400, 'Please enter your name and WhatsApp number.');
  }
  const phoneDigits = String(body.customerPhone).replace(/\D/g, '');
  if (phoneDigits.length < 10) {
    throw new HttpError(400, 'Enter a valid 10-digit WhatsApp mobile number.');
  }
  if (isBlank(body.make) || isBlank(body.model)) {
    throw new HttpError(400, 'Please enter your bike brand and model.');
  }
  const complaints = typeof body.complaints === 'string' ? body.complaints.trim() : '';
  if (complaints.length < 3) {
    throw new HttpError(400, 'Please describe the service needed or complaint.');
  }
  const expectedArrivalAt = toNullableIso(body.expectedArrivalAt);
  if (!expectedArrivalAt) {
    throw new HttpError(400, 'Please pick your expected arrival date.');
  }

  const normalizedPhone = normalizePhone(String(body.customerPhone));
  const activeForPhone = await query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM service_requests
     WHERE customer_phone = $1 AND status IN ('NEW', 'ACCEPTED') AND created_at > NOW() - INTERVAL '24 hours'`,
    [normalizedPhone]
  );
  if (Number(activeForPhone.rows[0]?.cnt ?? '0') >= 3) {
    throw new HttpError(429, 'You already have 3 active bookings. Call or WhatsApp the shop for changes.');
  }

  let packageId: string | null = null;
  if (typeof body.packageId === 'string' && isValidUuid(body.packageId)) {
    const pkg = await query('SELECT id FROM service_packages WHERE id = $1 LIMIT 1', [body.packageId]);
    if (pkg.rowCount && pkg.rowCount > 0) packageId = body.packageId;
  }

  const id = crypto.randomUUID();
  const requestCode = generateRequestCode();
  const trackingToken = generateTrackingToken();
  const plateNumber =
    typeof body.plateNumber === 'string' && body.plateNumber.trim()
      ? body.plateNumber.trim().toUpperCase().slice(0, 32)
      : null;
  const arrivalSlot =
    typeof body.arrivalSlot === 'string' && body.arrivalSlot.trim()
      ? body.arrivalSlot.trim().slice(0, 40)
      : null;

  await query(
    `INSERT INTO service_requests
       (id, request_code, tracking_token, customer_name, customer_phone, make, model, plate_number,
        complaints, package_id, expected_arrival_at, arrival_slot, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'NEW', NOW(), NOW())`,
    [
      id,
      requestCode,
      trackingToken,
      String(body.customerName).trim().slice(0, 120),
      normalizedPhone,
      String(body.make).trim().slice(0, 60),
      String(body.model).trim().slice(0, 80),
      plateNumber,
      complaints.slice(0, 1200),
      packageId,
      expectedArrivalAt,
      arrivalSlot,
    ]
  );

  return c.json(
    {
      requestCode,
      trackingToken,
      trackingUrl: `${config.publicBaseUrl}/track/${trackingToken}`,
      status: 'NEW',
      expectedArrivalAt,
      arrivalSlot,
    },
    201
  );
});

publicRoutes.post('/requests/check-customer', async (c) => {
  const forwarded = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || 'local';
  const ip = forwarded.split(',')[0].trim() || 'local';
  checkLookupRateLimit(ip);

  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const rawPhone = typeof body.phone === 'string' ? body.phone : '';
  const rawPlate = typeof body.plateNumber === 'string' ? body.plateNumber : '';

  const phoneDigits = rawPhone.replace(/\D/g, '');
  const normalizedPhone = phoneDigits.length >= 10 ? normalizePhone(rawPhone) : null;
  const plateKey = normalizePlateKey(rawPlate);
  const validPlate = plateKey.length >= 6 ? plateKey : null;

  if (!normalizedPhone && !validPlate) {
    return c.json({
      returningCustomer: false,
      matchedBy: null,
      visitCount: 0,
      matchedBike: null,
    });
  }

  let phoneCustId: string | null = null;
  let plateVehicle: { id: string; customer_record_id: string | null; make: string; model: string } | null = null;

  if (normalizedPhone) {
    const custRes = await query<{ id: string }>(
      `SELECT id FROM customers
       WHERE phone_whatsapp = $1 OR RIGHT(REGEXP_REPLACE(phone_whatsapp, '[^0-9]', '', 'g'), 10) = RIGHT($2, 10)
       LIMIT 1`,
      [normalizedPhone, phoneDigits]
    );
    phoneCustId = custRes.rows[0]?.id ?? null;
  }

  if (validPlate) {
    const vehRes = await query<{ id: string; customer_record_id: string | null; make: string; model: string }>(
      `SELECT id, customer_record_id, make, model
       FROM vehicles
       WHERE REGEXP_REPLACE(UPPER(plate_number), '[^A-Z0-9]', '', 'g') = $1
       ORDER BY updated_at DESC
       LIMIT 1`,
      [validPlate]
    );
    plateVehicle = vehRes.rows[0] ?? null;
  }

  const matchedByPhone = Boolean(phoneCustId);
  const matchedByPlate = Boolean(plateVehicle);

  if (!matchedByPhone && !matchedByPlate) {
    return c.json({
      returningCustomer: false,
      matchedBy: null,
      visitCount: 0,
      matchedBike: null,
    });
  }

  let visitCount = 0;
  const custIds = new Set<string>();
  if (phoneCustId) custIds.add(phoneCustId);
  if (plateVehicle?.customer_record_id) custIds.add(plateVehicle.customer_record_id);

  if (custIds.size > 0 && plateVehicle) {
    const cnt = await query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM service_jobs
       WHERE customer_record_id = ANY($1::uuid[]) OR vehicle_id = $2`,
      [Array.from(custIds), plateVehicle.id]
    );
    visitCount = Number(cnt.rows[0]?.cnt ?? '0');
  } else if (custIds.size > 0) {
    const cnt = await query<{ cnt: string }>(
      'SELECT COUNT(*)::text AS cnt FROM service_jobs WHERE customer_record_id = ANY($1::uuid[])',
      [Array.from(custIds)]
    );
    visitCount = Number(cnt.rows[0]?.cnt ?? '0');
  } else if (plateVehicle) {
    const cnt = await query<{ cnt: string }>(
      'SELECT COUNT(*)::text AS cnt FROM service_jobs WHERE vehicle_id = $1',
      [plateVehicle.id]
    );
    visitCount = Number(cnt.rows[0]?.cnt ?? '0');
  }

  const matchedBy =
    matchedByPhone && matchedByPlate ? 'BOTH' : matchedByPhone ? 'PHONE' : 'PLATE';

  // Strictly zero PII returned on this public endpoint (no customer name, phone, or bill details)
  return c.json({
    returningCustomer: true,
    matchedBy,
    visitCount,
    matchedBike: plateVehicle ? { make: plateVehicle.make, model: plateVehicle.model } : null,
  });
});

publicRoutes.get('/track/:token', async (c) => {
  const token = (c.req.param('token') || '').trim();
  if (token.length < 4) {
    throw new HttpError(404, 'Tracking link not found.');
  }
  const shortCode = normalizeShortCode(token);

  const jobRes = await query(
    `SELECT j.*, v.make AS v_make, v.model AS v_model
     FROM service_jobs j
     LEFT JOIN vehicles v ON v.id = j.vehicle_id
     WHERE j.tracking_token = $1 OR UPPER(j.job_code) = $2
     LIMIT 1`,
    [token, shortCode]
  );
  const job = jobRes.rows[0];
  if (!job) {
    // Check pre-arrival booking requests sharing the same tracking token or BK-XXXX code (zero PII!)
    const reqRes = await query(
      `SELECT sr.*, sp.name AS package_name
       FROM service_requests sr
       LEFT JOIN service_packages sp ON sp.id = sr.package_id
       WHERE sr.tracking_token = $1 OR UPPER(sr.request_code) = $2
       LIMIT 1`,
      [token, shortCode]
    );
    const sr = reqRes.rows[0];
    if (!sr) {
      throw new HttpError(404, 'Tracking link not found.');
    }
    const sRes = await query('SELECT * FROM shop_settings WHERE id = 1 LIMIT 1');
    const s = sRes.rows[0];
    return c.json({
      kind: 'BOOKING',
      requestCode: sr.request_code,
      jobCode: sr.request_code,
      bikeLabel: `${sr.make} ${sr.model}`.trim(),
      plateNumber: sr.plate_number ?? null,
      title: sr.complaints,
      complaints: sr.complaints,
      packageName: sr.package_name ?? null,
      bookingStatus: sr.status,
      status: sr.status,
      expectedArrivalAt: toIso(sr.expected_arrival_at),
      arrivalSlot: sr.arrival_slot ?? null,
      staffNote: sr.staff_note ?? null,
      acceptedAt: toNullableIso(sr.accepted_at),
      createdAt: toIso(sr.created_at),
      receivedAt: null,
      promisedAt: null,
      deliveredAt: null,
      estimatedCost: null,
      discountAmount: 0,
      totalAmount: 0,
      gstAmount: 0,
      paymentStatus: 'UNPAID',
      timeline: [],
      items: [],
      shopName: s?.shop_name ?? 'Moto Planet - Work & Service',
      shopNameTamil: s?.shop_name_tamil ?? 'மோட்டோ பிளானட்',
      shopLocation: s?.location ?? 'Keezh Pammam, Marthandam',
      shopPhone: s?.phone_whatsapp ?? '+916382073358',
      currencySymbol: s?.currency_symbol ?? '₹',
    });
  }

  const [settingsRes, eventsRes, itemsRes] = await Promise.all([
    query('SELECT * FROM shop_settings WHERE id = 1 LIMIT 1'),
    query(
      'SELECT status, note, changed_at FROM job_status_events WHERE job_id = $1 ORDER BY changed_at ASC',
      [job.id]
    ),
    query(
      'SELECT item_type, label_snapshot, quantity, line_total FROM job_line_items WHERE job_id = $1 ORDER BY created_at ASC',
      [job.id]
    ),
  ]);

  const s = settingsRes.rows[0];
  const bikeLabel = job.v_make && job.v_model ? `${job.v_make} ${job.v_model}` : 'Motorcycle';

  // Zero customer phone/PII exposed on public tracking endpoint
  return c.json({
    kind: 'JOB',
    jobCode: job.job_code,
    bikeLabel,
    title: job.title,
    jobType: job.job_type,
    status: job.status,
    receivedAt: toNullableIso(job.received_at),
    promisedAt: toNullableIso(job.promised_at),
    deliveredAt: toNullableIso(job.delivered_at),
    estimatedCost: toNullableNum(job.estimated_cost),
    discountAmount: toNum(job.discount_amount),
    totalAmount: toNum(job.total_amount),
    gstAmount: toNum(job.gst_amount),
    paymentStatus: job.payment_status,
    timeline: eventsRes.rows.map((e) => ({
      status: e.status,
      note: e.note ?? null,
      changedAt: toIso(e.changed_at),
    })),
    items: itemsRes.rows.map((i) => ({
      itemType: i.item_type,
      label: i.label_snapshot,
      quantity: Number(i.quantity),
      lineTotal: toNum(i.line_total),
    })),
    shopName: s?.shop_name ?? 'Moto Planet - Work & Service',
    shopNameTamil: s?.shop_name_tamil ?? 'மோட்டோ பிளானட்',
    shopLocation: s?.location ?? 'Keezh Pammam, Marthandam',
    shopPhone: s?.phone_whatsapp ?? '+916382073358',
    currencySymbol: s?.currency_symbol ?? '₹',
  });
});
