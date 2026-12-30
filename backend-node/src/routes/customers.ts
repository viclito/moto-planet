import { Hono } from 'hono';
import { query } from '../db.js';
import { requireStaff } from '../security.js';
import { toIso, toNum } from '../types.js';

export const customerRoutes = new Hono();

customerRoutes.get('/lookup', async (c) => {
  requireStaff(c);
  const q = (c.req.query('q') || '').trim();
  if (q.length < 2) {
    return c.json({ vehicles: [], customers: [] });
  }
  const pattern = `%${q}%`;

  const vehiclesRes = await query(
    `SELECT v.*, c.id AS c_id, c.name AS c_name, c.phone_whatsapp AS c_phone
     FROM vehicles v
     LEFT JOIN customers c ON c.id = v.customer_record_id
     WHERE LOWER(v.plate_number) LIKE LOWER($1)
     ORDER BY v.updated_at DESC
     LIMIT 10`,
    [pattern]
  );

  const vehicles = await Promise.all(
    vehiclesRes.rows.map(async (v) => {
      const jobsRes = await query(
        `SELECT job_code, title, status, total_amount, created_at
         FROM service_jobs
         WHERE vehicle_id = $1
         ORDER BY created_at DESC
         LIMIT 5`,
        [v.id]
      );
      return {
        vehicleId: v.id,
        make: v.make,
        model: v.model,
        modelYear: Number(v.model_year),
        plateNumber: v.plate_number,
        mileageKm: Number(v.mileage_km),
        customerId: v.c_id ?? null,
        customerName: v.c_name ?? null,
        customerPhone: v.c_phone ?? null,
        recentJobs: jobsRes.rows.map((j) => ({
          jobCode: j.job_code,
          title: j.title,
          status: j.status,
          totalAmount: toNum(j.total_amount),
          createdAt: toIso(j.created_at),
        })),
      };
    })
  );

  const customersRes = await query(
    `SELECT * FROM customers
     WHERE phone_whatsapp LIKE $1 OR LOWER(name) LIKE LOWER($1)
     ORDER BY updated_at DESC
     LIMIT 10`,
    [pattern]
  );

  const customers = await Promise.all(
    customersRes.rows.map(async (cust) => {
      const [bikesRes, visitsRes] = await Promise.all([
        query(
          'SELECT make, model, plate_number FROM vehicles WHERE customer_record_id = $1 ORDER BY updated_at DESC',
          [cust.id]
        ),
        query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM service_jobs WHERE customer_record_id = $1', [
          cust.id,
        ]),
      ]);
      return {
        customerId: cust.id,
        name: cust.name,
        phoneWhatsapp: cust.phone_whatsapp,
        bikes: bikesRes.rows.map((b) => `${b.make} ${b.model} (${b.plate_number})`),
        totalVisits: Number(visitsRes.rows[0]?.cnt ?? '0'),
      };
    })
  );

  return c.json({ vehicles, customers });
});
