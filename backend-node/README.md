# Moto Planet — Node.js / Vercel Functions Backend (Active)

This is the **1:1 TypeScript + Hono copy** of the Java Spring Boot backend (`../backend/`), now wired as the **active backend** for `client/` and `website/` so you can deploy all three projects to **Vercel** with zero 50–60s cold starts — **while leaving `../backend/` (Java) completely untouched as a backup**.

Both backends share the exact same **Neon PostgreSQL** database and schema (`users`, `vehicles`, `service_jobs`, `shop_settings`, `customers`, `bike_models`, `part_catalog_items`, `service_packages`, `service_package_items`, `job_status_events`, `job_line_items`, `part_price_audit_log`, `shop_mechanics`).

## Run Locally (Active on Port 8080)
`client/` and `website/` Vite proxies both target `http://127.0.0.1:8080`. To run Node as the active backend on port `8080` (with Java stopped):

```powershell
cd backend-node
$env:NODE_PORT="8080"
npm run dev
```

To run Node side by side with Java instead, set `$env:NODE_PORT="8081"`.

## Deploy to Vercel
1. Create a **new Vercel project** with Root Directory set to `backend-node`.
2. Add environment variables:
   - `DB_URL` (or `DATABASE_URL` from Neon)
   - `DB_USERNAME`, `DB_PASSWORD` (if using JDBC `DB_URL`)
   - `JWT_SECRET` (32+ chars; keep identical to Java if sharing tokens)
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
   - `PUBLIC_BASE_URL` (your customer website Vercel URL)
   - `CORS_ALLOWED_ORIGINS` (comma-separated Vercel URLs for `client/` and `website/`)
   - *(Note: `STAFF_INVITE_CODE` bypass is disabled; only active emails in `Profile → Team` and the owner `ADMIN` can sign in.)*
3. Deploy — `api/index.ts` handles every route via Hono on Vercel Functions.

## Switch `client/` and `website/` Between Node & Java
- **Node / Vercel (current default):** `VITE_API_BASE=https://<your-node-vercel-url>` and `VITE_REALTIME_MODE=poll` (5-second visibility-aware polling replaces STOMP WebSockets on serverless)
- **Java backup:** `VITE_API_BASE=https://<your-java-host>`, `VITE_WS_URL=wss://<your-java-host>/ws/moto`, and `VITE_REALTIME_MODE=ws`
