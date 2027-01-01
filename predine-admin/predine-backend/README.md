# PreDine

PreDine and Tharaka UniCafe are served by one TypeScript/Express server on
port `3001`. It serves the PreDine SPA at `/`, its standalone Serving Counter
at `/counter`, and the UniCafe student app at `/cafe/`.

## Local development

Install dependencies in `predine-backend` and `predine-frontend`, configure
the backend `.env`, then run `npm run start:all` from the repository root. It
builds the Admin SPA and starts the unified server. The Cafe files are served
from the sibling `cafeteria-system/cafe frontend` directory by default; use
`CAFE_FRONTEND_DIR` and `PREDINE_FRONTEND_DIST` to override those paths.

For frontend development, the existing standalone Vite server can still be
started from `predine-frontend`; set `CORS_ORIGIN` in the backend environment
to include its origin. Local database defaults use MySQL at `127.0.0.1:3306`
with the `root` account and no password. These defaults are for development
only.

On first local startup, the app seeds the demo administrator:
`dana.mercer@predine.ke` / `PreDine@2026`. Do not use this account in production.
Public registration is available in development.

## Administrator accounts

Sign in as the **System Administrator** and open **Admin Accounts** in the
sidebar to create diner administrator accounts, reset their passwords, or
disable/enable access. New accounts do not receive system-administrator
privileges. Disabling an account signs out its existing sessions; password
resets do the same. The system administrator manages their own password from
their Profile.

On a new production database, the account configured with
`INITIAL_ADMIN_NAME`, `INITIAL_ADMIN_EMAIL`, and `INITIAL_ADMIN_PASSWORD`
becomes the System Administrator. When upgrading an existing database with no
System Administrator, the first active account is promoted automatically.
Set `SYSTEM_ADMIN_EMAIL` before startup if a different existing account should
be promoted; the setting is used only while no active System Administrator
exists. Public self-registration stays disabled by default; do not enable it
just to create staff accounts.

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
needs `SELECT`, `INSERT`, `UPDATE`, and `DELETE` access on the UniCafe tables
used by the student and admin APIs. It needs `SELECT` on `unicafe.staff` and
`INSERT` on `unicafe.order_verifications` for QR verification. Do not use the
MySQL `root` account.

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
- `SYSTEM_ADMIN_EMAIL` only when designating a specific existing account as
  the initial System Administrator during an upgrade.
- `ALLOW_PUBLIC_REGISTRATION=false` (the production default)
- `TRUST_PROXY_HOPS=1` only when there is exactly one trusted reverse proxy in
  front of the app; otherwise leave it at `0`.
- `VITE_PUBLIC_REGISTRATION_ENABLED=false` at frontend build time. Enable
  public registration only if it is also deliberately enabled in the backend.
- `UPLOADS_PUBLIC_URL` when the image host differs from the request origin.
  Menu image uploads are stored under the backend's `uploads/` directory and
  served publicly from `/uploads`; the configured URL must be reachable by the
  student ordering site.
- `QR_TOKEN_KEY` set to the same secret used by the existing UniCafe PHP
  service so active QR tickets remain decryptable after cutover. If unset in
  development, the legacy fallback key is used; production requires a key.
- M-Pesa settings (`MPESA_MODE`, `MPESA_ENV`, consumer credentials, shortcode,
  passkey, and `MPESA_CALLBACK_URL`) when live payments are enabled. The
  callback URL must be publicly reachable at `/api/payments/callback`. Demo
  mode uses an in-page test PIN and does not send an M-Pesa prompt to a phone.
- `CAFE_FRONTEND_DIR`, `PREDINE_FRONTEND_DIST`, and
  `LEGACY_CAFE_UPLOADS_DIR` when the bundled frontend or legacy upload folders
  are not at their default repository-relative paths.

Run `npm run start:all` from the repository root to build the Admin SPA and
start the server behind an HTTPS-terminating reverse proxy. The runtime also
needs the Cafe frontend directory. Same-origin browser requests do not require
CORS configuration; `CORS_ORIGIN` is only needed for a separate frontend
development origin. `/api/health` checks MySQL readiness and returns HTTP 503
if the database is unavailable. Run one API instance: login sessions and
rate-limit counters are process-local.

Do not migrate demo credentials or sample data into production. Startup fails
if it detects the known default demo password. Back up the MySQL database
regularly and test restoring those backups before launch.

## UniCafe student API

The same backend exposes the Cafe student API under `/api`: CSRF and student
registration/login/logout/profile/avatar endpoints, meal categories/details,
orders and cancellation, STK push and M-Pesa callback/status/history, QR-ticket
listing and retrieval, and student notifications. Student sessions use an
HttpOnly same-origin cookie with a session-bound CSRF token. Passwords are
verified with `bcryptjs`, including existing PHP `$2y$` hashes, and new hashes
remain PHP-compatible. Paid orders transition to `awaiting_collection`, with
an active 12-hour QR ticket, until the existing atomic counter verification
marks them served. Student meal stock includes quantities reserved by pending
or failed-payment orders, so the displayed portion count drops only after
payment succeeds; cancelling an unpaid or failed-payment order releases its
reservation. The student app loads active tickets into **My Orders** and
renders the current pickup QR locally from its encrypted token. When several
paid orders are awaiting collection, students can move between their pickup
passes without losing the selected order on refresh.

## API

All application endpoints are under `/api`. `/api/health` is public; account
registration, login, logout, and current-session endpoints are under
`/api/auth`. Menu items, gateways, order status, and the authenticated
`/api/bootstrap` endpoint provide dashboard data and operations.

The UniCafe browser app uses `/api/student/*`, `/api/meals`, `/api/orders`,
`/api/payments/*`, `/api/qr-tickets`, and `/api/notifications`. These routes
return the Cafe API's `{ success, message, data }` response envelope and share
the same UniCafe MySQL database as the counter verification service.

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
match. The UniCafe student APIs also read and update `students`, `roles`,
`meal_categories`, `meals`, `orders`, `order_items`, `payments`, `transactions`,
`qr_tickets`, and `notifications`.

The PreDine admin provides a **Launch Serving Counter** link to `/counter`.
The terminal can also be opened directly on a counter device: enter the
four-digit `COUNTER_PIN` to unlock the full-screen display without signing in
to the admin portal. Counter PIN attempts are rate-limited and the HttpOnly
counter session expires after 12 hours. Configure `COUNTER_STAFF_USERNAME` to
an existing `unicafe.staff.username` (defaults to `counter`) so verification
records retain staff attribution. A successful Counter PIN session uses that
counter identity even when the browser also has an admin session. The terminal
accepts hands-free USB scanner input, automatically attempts webcam scanning,
supports manual ticket/order-reference entry, and provides an explicit
**Lock counter** action.

`awaiting_collection` orders are shown as **Ready for Pickup**. Admin status
updates cannot mark an order collected; only a successful QR verification
changes its order and ticket to `served`.
