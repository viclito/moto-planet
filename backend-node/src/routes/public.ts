import { Hono } from 'hono';
import { query } from '../db.js';
import {
  ACTIVE_WORK_STATUSES,
  HttpError,
  toIso,
  toNullableIso,
  toNullableNum,
  toNum,
} from '../types.js';

export const publicRoutes = new Hono();

publicRoutes.get('/shop', async (c) => {
  const [settingsRes, modelsRes, mechRes, pkgRes, pkgItemsRes] = await Promise.all([
    query('SELECT * FROM shop_settings WHERE id = 1 LIMIT 1'),
    query<{ brand: string }>('SELECT brand FROM bike_models ORDER BY brand ASC, model_name ASC'),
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
    modelCount: modelsRes.rows.length,
    mechanicCount: safeMechanics,
    packages,
    liveStatus,
  });
});

publicRoutes.get('/track/:token', async (c) => {
  const token = (c.req.param('token') || '').trim();
  if (token.length < 8) {
    throw new HttpError(404, 'Tracking link not found.');
  }

  const jobRes = await query(
    `SELECT j.*, v.make AS v_make, v.model AS v_model
     FROM service_jobs j
     LEFT JOIN vehicles v ON v.id = j.vehicle_id
     WHERE j.tracking_token = $1
     LIMIT 1`,
    [token]
  );
  const job = jobRes.rows[0];
  if (!job) {
    throw new HttpError(404, 'Tracking link not found.');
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
