import crypto from 'node:crypto';
import { Hono } from 'hono';
import { query, withTransaction } from '../db.js';
import { requireAdmin, requireStaff } from '../security.js';
import { HttpError, isBlank, isValidUuid, toIso, toNum } from '../types.js';

function formatPart(row: Record<string, unknown>) {
  return {
    id: row.id,
    bikeModelId: row.bike_model_id ?? null,
    bikeModelName: row.bike_model_name ?? null,
    brand: row.brand,
    name: row.name,
    category: row.category,
    defaultPrice: toNum(row.default_price),
    updatedAt: toIso(row.updated_at),
  };
}

async function fetchPackageDto(pkgRow: Record<string, unknown>) {
  const itemsRes = await query(
    'SELECT * FROM service_package_items WHERE package_id = $1 ORDER BY id ASC',
    [pkgRow.id]
  );
  const items = itemsRes.rows.map((i) => ({
    id: i.id,
    partItemId: i.part_item_id ?? null,
    itemType: i.item_type,
    label: i.label,
    unitPrice: toNum(i.unit_price),
    quantity: Number(i.quantity),
  }));
  const totalPrice = items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
  return {
    id: pkgRow.id,
    name: pkgRow.name,
    brand: pkgRow.brand,
    description: pkgRow.description ?? null,
    totalPrice,
    items,
  };
}

export const catalogRoutes = new Hono();

catalogRoutes.get('/models', async (c) => {
  requireStaff(c);
  const brand = (c.req.query('brand') || '').trim();
  const res =
    !brand || brand.toUpperCase() === 'ALL'
      ? await query('SELECT * FROM bike_models ORDER BY brand ASC, model_name ASC')
      : await query('SELECT * FROM bike_models WHERE LOWER(brand) = LOWER($1) ORDER BY model_name ASC', [brand]);
  return c.json(
    res.rows.map((m) => ({
      id: m.id,
      brand: m.brand,
      modelName: m.model_name,
    }))
  );
});

catalogRoutes.post('/models', async (c) => {
  requireAdmin(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  if (isBlank(body.brand) || isBlank(body.modelName)) {
    throw new HttpError(400, 'Brand and model name are required.');
  }
  const inserted = await query(
    'INSERT INTO bike_models (id, brand, model_name, created_at) VALUES ($1, $2, $3, NOW()) RETURNING *',
    [crypto.randomUUID(), String(body.brand).trim(), String(body.modelName).trim()]
  );
  const m = inserted.rows[0];
  return c.json({ id: m.id, brand: m.brand, modelName: m.model_name }, 201);
});

catalogRoutes.get('/parts', async (c) => {
  requireStaff(c);
  const brandFilter = (c.req.query('brand') || '').trim().toLowerCase();
  const q = (c.req.query('q') || '').trim().toLowerCase();
  const res = await query(
    `SELECT p.*, bm.model_name AS bike_model_name
     FROM part_catalog_items p
     LEFT JOIN bike_models bm ON bm.id = p.bike_model_id
     ORDER BY p.brand ASC, p.name ASC`
  );
  const filtered = res.rows.filter((p) => {
    const pBrand = String(p.brand || '').toLowerCase();
    const matchBrand =
      !brandFilter || brandFilter === 'all' || pBrand === brandFilter || pBrand === 'universal';
    const matchQ =
      !q ||
      String(p.name || '').toLowerCase().includes(q) ||
      pBrand.includes(q) ||
      String(p.category || '').toLowerCase().includes(q);
    return matchBrand && matchQ;
  });
  return c.json(filtered.map(formatPart));
});

catalogRoutes.post('/parts', async (c) => {
  requireAdmin(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const defaultPrice = body.defaultPrice === undefined || body.defaultPrice === null ? NaN : Number(body.defaultPrice);
  if (!name || !Number.isFinite(defaultPrice) || defaultPrice < 0) {
    throw new HttpError(400, 'Part name and valid price are required.');
  }

  let bikeModelId: string | null = null;
  let bikeModelName: string | null = null;
  let brand = typeof body.brand === 'string' && body.brand.trim() ? body.brand.trim() : 'UNIVERSAL';

  if (body.bikeModelId !== undefined && body.bikeModelId !== null && String(body.bikeModelId).trim()) {
    const bmId = String(body.bikeModelId).trim();
    if (!isValidUuid(bmId)) throw new HttpError(404, 'Bike model not found.');
    const bmRes = await query('SELECT * FROM bike_models WHERE id = $1 LIMIT 1', [bmId]);
    if (bmRes.rowCount === 0) throw new HttpError(404, 'Bike model not found.');
    bikeModelId = bmRes.rows[0].id;
    bikeModelName = bmRes.rows[0].model_name;
    brand = bmRes.rows[0].brand;
  }

  const category =
    typeof body.category === 'string' && body.category.trim()
      ? body.category.trim().toUpperCase()
      : 'PART';

  const inserted = await query(
    `INSERT INTO part_catalog_items (id, bike_model_id, brand, name, category, default_price, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
     RETURNING *`,
    [crypto.randomUUID(), bikeModelId, brand, name, category, defaultPrice]
  );
  return c.json(formatPart({ ...inserted.rows[0], bike_model_name: bikeModelName }), 201);
});

catalogRoutes.patch('/parts/:id', async (c) => {
  const principal = requireAdmin(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Part not found.');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

  const result = await withTransaction(async (client) => {
    const partRes = await client.query(
      `SELECT p.*, bm.model_name AS bike_model_name
       FROM part_catalog_items p
       LEFT JOIN bike_models bm ON bm.id = p.bike_model_id
       WHERE p.id = $1 LIMIT 1`,
      [id]
    );
    if (partRes.rowCount === 0) throw new HttpError(404, 'Part not found.');
    const cur = partRes.rows[0];

    let name = String(cur.name);
    if (body.name !== undefined) {
      if (isBlank(body.name)) throw new HttpError(400, 'Part name cannot be empty.');
      name = String(body.name).trim();
    }

    let bikeModelId: string | null = (cur.bike_model_id as string | null) ?? null;
    let bikeModelName: string | null = (cur.bike_model_name as string | null) ?? null;
    let brand = String(cur.brand);

    if (body.clearBikeModel === true) {
      bikeModelId = null;
      bikeModelName = null;
    } else if (typeof body.bikeModelId === 'string' && body.bikeModelId.trim()) {
      if (!isValidUuid(body.bikeModelId)) throw new HttpError(404, 'Bike model not found.');
      const bmRes = await client.query('SELECT id, brand, model_name FROM bike_models WHERE id = $1 LIMIT 1', [
        body.bikeModelId.trim(),
      ]);
      if (bmRes.rowCount === 0) throw new HttpError(404, 'Bike model not found.');
      bikeModelId = bmRes.rows[0].id;
      bikeModelName = bmRes.rows[0].model_name;
      if (isBlank(body.brand)) brand = bmRes.rows[0].brand;
    }

    if (typeof body.brand === 'string' && body.brand.trim()) {
      brand = body.brand.trim();
    }

    const category =
      typeof body.category === 'string' && body.category.trim()
        ? body.category.trim().toUpperCase()
        : String(cur.category);

    const oldPrice = toNum(cur.default_price);
    let defaultPrice = oldPrice;
    let priceChanged = false;
    if (body.defaultPrice !== undefined && body.defaultPrice !== null) {
      const parsed = Number(body.defaultPrice);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new HttpError(400, 'Enter a valid non-negative price.');
      }
      if (parsed !== oldPrice) {
        defaultPrice = parsed;
        priceChanged = true;
      }
    }

    const upd = await client.query(
      `UPDATE part_catalog_items
       SET bike_model_id = $1, brand = $2, name = $3, category = $4, default_price = $5, updated_at = NOW()
       WHERE id = $6
       RETURNING *`,
      [bikeModelId, brand, name, category, defaultPrice, id]
    );

    if (priceChanged) {
      const actorRes = await client.query('SELECT display_name FROM users WHERE id = $1 LIMIT 1', [
        principal.userId,
      ]);
      const changedByName = actorRes.rows[0]?.display_name || principal.displayName || 'Admin';
      await client.query(
        `INSERT INTO part_price_audit_log
           (id, part_item_id, part_label, old_price, new_price, updated_catalog, changed_by_user_id, changed_by_name, changed_at)
         VALUES ($1, $2, $3, $4, $5, TRUE, $6, $7, NOW())`,
        [
          crypto.randomUUID(),
          id,
          name,
          oldPrice,
          defaultPrice,
          actorRes.rowCount ? principal.userId : null,
          changedByName,
        ]
      );
    }

    return formatPart({ ...upd.rows[0], bike_model_name: bikeModelName });
  });

  return c.json(result);
});

catalogRoutes.patch('/parts/:id/price', async (c) => {
  const principal = requireAdmin(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Part not found.');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const newPrice = body.newPrice === undefined || body.newPrice === null ? NaN : Number(body.newPrice);
  if (!Number.isFinite(newPrice) || newPrice < 0) {
    throw new HttpError(400, 'Enter a valid non-negative price.');
  }

  const result = await withTransaction(async (client) => {
    const partRes = await client.query(
      `SELECT p.*, bm.model_name AS bike_model_name
       FROM part_catalog_items p
       LEFT JOIN bike_models bm ON bm.id = p.bike_model_id
       WHERE p.id = $1 LIMIT 1`,
      [id]
    );
    if (partRes.rowCount === 0) throw new HttpError(404, 'Part not found.');
    const cur = partRes.rows[0];
    const oldPrice = toNum(cur.default_price);

    const upd = await client.query(
      'UPDATE part_catalog_items SET default_price = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [newPrice, id]
    );

    const actorRes = await client.query('SELECT display_name FROM users WHERE id = $1 LIMIT 1', [
      principal.userId,
    ]);
    const changedByName = actorRes.rows[0]?.display_name || principal.displayName || 'Admin';
    const jobId =
      typeof body.jobId === 'string' && isValidUuid(body.jobId) ? body.jobId.trim() : null;

    await client.query(
      `INSERT INTO part_price_audit_log
         (id, part_item_id, job_id, part_label, old_price, new_price, updated_catalog, changed_by_user_id, changed_by_name, changed_at)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8, NOW())`,
      [
        crypto.randomUUID(),
        id,
        jobId,
        cur.name,
        oldPrice,
        newPrice,
        actorRes.rowCount ? principal.userId : null,
        changedByName,
      ]
    );

    return formatPart({ ...upd.rows[0], bike_model_name: cur.bike_model_name });
  });

  return c.json(result);
});

catalogRoutes.delete('/parts/:id', async (c) => {
  requireAdmin(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Part not found.');
  const res = await query('DELETE FROM part_catalog_items WHERE id = $1 RETURNING id', [id]);
  if (res.rowCount === 0) throw new HttpError(404, 'Part not found.');
  return c.body(null, 204);
});

catalogRoutes.patch('/categories', async (c) => {
  requireAdmin(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  if (isBlank(body.oldName) || isBlank(body.newName)) {
    throw new HttpError(400, 'Old and new category names are required.');
  }
  const oldCat = String(body.oldName).trim().toUpperCase();
  const newCat = String(body.newName).trim().toUpperCase();
  await query(
    'UPDATE part_catalog_items SET category = $1, updated_at = NOW() WHERE UPPER(category) = $2',
    [newCat, oldCat]
  );
  return c.body(null, 204);
});

catalogRoutes.delete('/categories/:name', async (c) => {
  requireAdmin(c);
  const target = (c.req.param('name') || '').trim().toUpperCase();
  if (!target || target === 'PART') {
    throw new HttpError(400, "Default 'PART' category cannot be deleted.");
  }
  await query(
    "UPDATE part_catalog_items SET category = 'PART', updated_at = NOW() WHERE UPPER(category) = $1",
    [target]
  );
  return c.body(null, 204);
});

catalogRoutes.get('/packages', async (c) => {
  requireStaff(c);
  const pkgsRes = await query('SELECT * FROM service_packages ORDER BY name ASC');
  const out = await Promise.all(pkgsRes.rows.map((p) => fetchPackageDto(p)));
  return c.json(out);
});

catalogRoutes.post('/packages', async (c) => {
  requireAdmin(c);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const items = Array.isArray(body.items) ? body.items : [];
  if (!name || items.length === 0) {
    throw new HttpError(400, 'Package name and at least one item are required.');
  }

  const brand = typeof body.brand === 'string' && body.brand.trim() ? body.brand.trim() : 'UNIVERSAL';
  const description =
    typeof body.description === 'string' && body.description.trim() ? body.description.trim() : null;

  const pkg = await withTransaction(async (client) => {
    const pkgId = crypto.randomUUID();
    const inserted = await client.query(
      'INSERT INTO service_packages (id, name, brand, description, created_at) VALUES ($1, $2, $3, $4, NOW()) RETURNING *',
      [pkgId, name, brand, description]
    );
    for (const rawItem of items) {
      const it = (rawItem ?? {}) as Record<string, unknown>;
      const label = typeof it.label === 'string' ? it.label.trim() : '';
      const unitPrice = it.unitPrice === undefined || it.unitPrice === null ? NaN : Number(it.unitPrice);
      if (!label || !Number.isFinite(unitPrice) || unitPrice < 0) continue;

      let partItemId: string | null = null;
      if (typeof it.partItemId === 'string' && isValidUuid(it.partItemId)) {
        const exists = await client.query('SELECT id FROM part_catalog_items WHERE id = $1 LIMIT 1', [
          it.partItemId,
        ]);
        if (exists.rowCount && exists.rowCount > 0) partItemId = it.partItemId;
      }
      const itemType = it.itemType === 'LABOR' ? 'LABOR' : 'PART';
      const qty = Math.max(1, Number.isFinite(Number(it.quantity)) ? Math.floor(Number(it.quantity)) : 1);
      await client.query(
        `INSERT INTO service_package_items (id, package_id, part_item_id, item_type, label, unit_price, quantity)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [crypto.randomUUID(), pkgId, partItemId, itemType, label, unitPrice, qty]
      );
    }
    return inserted.rows[0];
  });

  return c.json(await fetchPackageDto(pkg), 201);
});

catalogRoutes.delete('/packages/:id', async (c) => {
  requireAdmin(c);
  const id = c.req.param('id');
  if (!isValidUuid(id)) throw new HttpError(404, 'Package not found.');
  const res = await query('DELETE FROM service_packages WHERE id = $1 RETURNING id', [id]);
  if (res.rowCount === 0) throw new HttpError(404, 'Package not found.');
  return c.body(null, 204);
});

catalogRoutes.get('/audit', async (c) => {
  requireAdmin(c);
  const res = await query(
    'SELECT * FROM part_price_audit_log ORDER BY changed_at DESC LIMIT 100'
  );
  return c.json(
    res.rows.map((a) => ({
      id: a.id,
      partLabel: a.part_label,
      oldPrice: toNum(a.old_price),
      newPrice: toNum(a.new_price),
      updatedCatalog: Boolean(a.updated_catalog),
      changedByName: a.changed_by_name,
      changedAt: toIso(a.changed_at),
    }))
  );
});
