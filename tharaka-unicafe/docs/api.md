# Tharaka UniCafe Backend API

## Setup

1. Install XAMPP with Apache, MySQL and PHP 8.1 or newer.
2. Import `database/schema.sql` through phpMyAdmin.
3. Copy `.env.example` to `.env` and configure database and M-Pesa values.
4. Start Apache and MySQL.
5. Open `http://localhost/Cafe/cafe%20frontend/`.

The API base path is:

`http://localhost/Cafe/backend%20cafe/index.php/api`

Student registration and login must first request `GET /api/csrf`, then include its `csrf_token` in the JSON body. Authenticated state-changing requests require the token returned by authentication or `/api/csrf`. Keep the session cookie by sending requests with credentials.

## Authentication

### Register

`POST /api/student/register`

```json
{
  "csrf_token": "TOKEN",
  "username": "alex",
  "registration_number": "SCT-2024-0184",
  "full_name": "Alex Mwangi",
  "email": "alex@university.ac.ke",
  "phone": "0712345678",
  "password": "StrongPassword123"
}
```

### Login

`POST /api/student/login`

```json
{
  "csrf_token": "TOKEN",
  "identifier": "alex",
  "password": "StrongPassword123"
}
```

The `identifier` may be a username, email address, or registration number.

### Recover username

`POST /api/student/recover-username`

```json
{
  "csrf_token": "TOKEN",
  "registration_number": "SCT-2024-0184",
  "email": "alex@university.ac.ke"
}
```

### Reset password

Request a verification code:

```json
{
  "csrf_token": "TOKEN",
  "registration_number": "SCT-2024-0184",
  "email": "alex@university.ac.ke"
}
```

In development/local mode, the response includes `data.verification_code`,
which expires after 10 minutes. Submit it with the new password to the same
endpoint:

```json
{
  "csrf_token": "TOKEN",
  "registration_number": "SCT-2024-0184",
  "email": "alex@university.ac.ke",
  "verification_code": "123456",
  "new_password": "NewStrongPassword123"
}
```

Password reset code delivery is not configured outside development/local mode;
production requests receive an explicit service-unavailable response.

### Student profile

- `GET /api/student/profile` returns the authenticated student's profile,
  including `avatar_url`.
- `PUT /api/student/profile` updates `full_name`, `email`, and `phone`.
  Password changes also require `current_password` and `new_password`.
- `POST /api/student/avatar` accepts the raw image bytes as the request body.
  Send the image MIME type in `Content-Type` and the session CSRF token in
  `X-CSRF-Token`. JPEG, PNG, and WebP files up to 5 MB are accepted.

The avatar endpoint saves files under `backend cafe/uploads/` and returns a
full absolute, same-origin `avatar_url`.

## Meals

- `GET /api/meals`
- `GET /api/meals?category=Lunch&search=chicken`
- `GET /api/meals/{id}`
- `GET /api/meals/categories`

## Orders

Create an order with server-calculated prices:

```json
{
  "csrf_token": "TOKEN",
  "items": [
    {"meal_id": 1, "quantity": 2}
  ]
}
```

- `POST /api/orders`
- `GET /api/orders`
- `GET /api/orders/{id}`
- `POST /api/orders/{id}/cancel`

## M-Pesa

`POST /api/payments/stk-push`

```json
{
  "csrf_token": "TOKEN",
  "order_id": 10,
  "phone": "0712345678"
}
```

Set `MPESA_MODE=demo` to simulate the STK Push flow without Safaricom
credentials. In demo mode, the student confirms a 4–6 digit test PIN in the
site; do not enter a real M-Pesa PIN. The backend generates a simulated
receipt, processes the payment callback, marks the order ready for collection,
and creates its active QR ticket. The confirmation request uses the student's
session and CSRF token.

`MPESA_ENV=demo` or `MPESA_ENV=sandbox` always selects the simulation.
`MPESA_MODE=auto` (the default) also selects demo mode if any required Daraja
credential is empty. To use live Daraja, set `MPESA_ENV=production` and
`MPESA_MODE=live`, then configure
`MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`,
`MPESA_PASSKEY`, and a public HTTPS callback URL. Safaricom callbacks must be
able to reach `MPESA_CALLBACK_URL`.

In demo mode, the student confirms the simulated prompt through the same
callback-processing endpoint with an authenticated session and CSRF token:

```json
{
  "csrf_token": "TOKEN",
  "demo_confirmation": true,
  "checkout_request_id": "ws_CO_DEMO_...",
  "pin": "1234"
}
```

The demo PIN is validated and discarded; it is never stored. Demo confirmation
returns the payment status, generated receipt, and QR ticket record ID.

Endpoints:

- `POST /api/payments/callback` (public Daraja callback or authenticated demo confirmation)
- `GET /api/payments/status/{order_id}`
- `GET /api/payments/history`

## QR tickets

- `GET /api/qr-tickets`
- `GET /api/qr-tickets/{order_id}`
- `POST /api/qr-tickets/verify` (staff session required)

```json
{
  "token": "QR_TOKEN"
}
```

The API stores only a SHA-256 hash and encrypted copy of a QR token. The token
is only exposed to the owning student.

## Notifications

- `GET /api/notifications`
- `PUT /api/notifications/read-all`
- `PUT /api/notifications/{id}/read`
