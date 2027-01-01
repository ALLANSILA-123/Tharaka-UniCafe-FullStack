# PreDine

PreDine is a TypeScript/Express administrator portal backed by MySQL. The
frontend and API run separately on ports `3000` and `3001`.

## Local development

Install dependencies in both project folders. Run `npm run dev` from
`predine-backend` for the API on port `3001` and from `predine-frontend` for
the portal on port `3000`. The browser calls the API on the same hostname;
configure `CORS_ORIGIN` as a comma-separated list of frontend origins in the
backend environment. Local defaults use MySQL at `127.0.0.1:3306` with the
`root` account and no password. These defaults are for local development only.

On first local startup, the app seeds the demo administrator:
`dana.mercer@predine.ke` / `PreDine@2026`. Do not use this account in production.
Public registration is available in development.

Existing JSON data is imported only when the MySQL `app_state` table is empty.
In development, standalone mode defaults to `predine-backend/data/store.json`
and the frontend server defaults to `predine-frontend/data/store.json`. In
production, no JSON file is imported unless `PREDINE_LEGACY_DATA_FILE` (or
`PREDINE_DATA_FILE`) explicitly names one.

## Production deployment

Use Node.js 22.12 or newer and a managed MySQL instance. Create the database
and a dedicated database user before deploying. Grant that user access to the
PreDine database, including `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `CREATE`,
`ALTER`, and `INDEX` for startup schema initialization. The same account also
needs the UniCafe table permissions described below. Do not use the MySQL
`root` account.

Configure these values in the hosting provider's secret/environment settings:

- `NODE_ENV=production`
- `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`
- `UNICAFE_DATABASE` when the UniCafe schema is not named `unicafe`.
- `MYSQL_SSL=true`; set `MYSQL_SSL_CA` to the provider's trusted CA bundle path
  when it is not already in the Node.js trust store.
- `INITIAL_ADMIN_NAME`, `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD` for a
  brand-new database. Use a unique password of at least 16 characters. These
  values are only used when initializing the first application state.
- `INITIAL_ADMIN_INSTITUTION` for the brand-new administrator profile; it
  defaults to `Main Cafeteria`.
- `ALLOW_PUBLIC_REGISTRATION=false` (the production default)
- `TRUST_PROXY_HOPS=1` only when there is exactly one trusted reverse proxy in
  front of the app; otherwise leave it at `0`.
- `VITE_PUBLIC_REGISTRATION_ENABLED=false` at frontend build time. Enable
  public registration only if it is also deliberately enabled in the backend.
- `UPLOADS_PUBLIC_URL` when the image host differs from the request origin.
  Menu image uploads are stored under the backend's `uploads/` directory and
  served publicly from `/uploads`; the configured URL must be reachable by the
  student ordering site.

Create the frontend production bundle with `npm run build` from
`predine-frontend`. Start the API with `npm start` from `predine-backend` and
the frontend with `npm start` from `predine-frontend`, behind an
HTTPS-terminating reverse proxy. Ensure `CORS_ORIGIN` includes the browser
origin. The runtime needs both project folders and their production
dependencies. `/api/health` checks MySQL readiness and returns HTTP 503 if the
database is unavailable. Run one API instance: login sessions and rate-limit
counters are currently process-local.

Do not migrate demo credentials or sample data into production. Startup fails
if it detects the known default demo password. Back up the MySQL database
regularly and test restoring those backups before launch.

## Current integration scope

This repository implements the administrator dashboard and its data
management API. Menu items, orders, and student accounts are integrated with
the configured UniCafe database. Payment-provider APIs are not implemented;
gateway connection checks are intentionally reported as not implemented rather
than shown as successful. Connect and test those external systems before using
the portal for live payment operations.

## API

All application endpoints are under `/api`. `/api/health` is public; account
registration, login, logout, and current-session endpoints are under
`/api/auth`. Menu items, gateways, order status, and the authenticated
`/api/bootstrap` endpoint provide dashboard data and operations.

Operator profiles and credentials are stored in the `predine.operators` table.
Existing operators are migrated from the former `app_state.operators` JSON
column on startup. Registration accepts `institutionName`; profile updates
accept `name`, `email`, `institutionName`, optional `password`, and `avatarUrl`.
Authenticated `POST /api/auth/profile/avatar` accepts a raw JPEG, PNG, or WebP
image (maximum 5 MB), stores the file under `predine-backend/uploads/`, and
returns its absolute `imageUrl` for saving through `PUT /api/auth/profile`.

Authenticated student account management uses `GET /api/students`,
`POST /api/students`, `PUT /api/students/:id`, and
`DELETE /api/students/:id`. Student data excludes `password_hash`; new and
reset passwords are stored as PHP-compatible bcrypt hashes. Deletion is
rejected when a student has order history so orders and payment records remain
intact. `orderCount` includes all orders; `totalSpent` sums paid, collection,
verified, and served orders. The authenticated `/api/bootstrap` response also
includes students.

Authenticated menu image uploads use `POST /api/menu-items/image` with a raw
JPEG, PNG, or WebP request body (maximum 5 MB). The response contains an
absolute `imageUrl`, which is saved to `unicafe.meals.image_url` with the menu
item and served from `/uploads`. Data URLs/base64 are rejected; relative
`/uploads/...` URLs are resolved to an absolute URL before saving.

Authenticated `POST /api/qr-tickets/verify` accepts a QR `token` or an
`order_reference`, atomically marks an eligible paid order and its active QR
ticket as served, and records the verification in `unicafe.order_verifications`.
The PreDine operator email's local part must match exactly (case-insensitive)
one `unicafe.staff.username`; verification fails closed if there is no unique
match. Grant the PreDine MySQL user `SELECT` on UniCafe's `staff`, `qr_tickets`,
`orders`, `students`, `order_items`, and `meals` tables; `UPDATE` on `qr_tickets`
and `orders`; and `INSERT` on `order_verifications`.

The PreDine admin provides a **Launch Serving Counter** link that opens the
authenticated, full-screen `/counter` page. The display accepts hands-free USB
scanner input and automatically attempts webcam scanning; a successful scan
shows the student's collection details and recent serving history.
