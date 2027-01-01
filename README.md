# Tharaka-UniCafe-FullStack

## Run the unified server

The PreDine backend serves the Admin SPA at `/`, the standalone Serving Counter at `/counter`, and the UniCafe student app at `/cafe/` on port `3001`.

1. Install dependencies in `predine-admin/predine-frontend` and `predine-admin/predine-backend`.
2. Configure `predine-admin/predine-backend/.env` with the MySQL settings for both the PreDine and UniCafe databases. Set `UNICAFE_DATABASE` to the database containing the existing Cafe tables.
3. Run `npm run start:all` from this repository root. The command builds the Admin frontend before starting the unified backend.

The Cafe frontend is loaded from the sibling `cafeteria-system/cafe frontend` directory by default. Set `CAFE_FRONTEND_DIR`, `PREDINE_FRONTEND_DIST`, or `LEGACY_CAFE_UPLOADS_DIR` in the backend environment to repository-relative or absolute paths when deploying those assets elsewhere. For live M-Pesa, configure `MPESA_CALLBACK_URL` to the externally reachable `https://<host>/api/payments/callback` endpoint and set `QR_TOKEN_KEY` to the same secret used to encrypt existing UniCafe tickets.
