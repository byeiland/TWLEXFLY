# TWLEX Travel Desk – Schengen Edition

A responsive, bilingual (English/Arabic) travel agency management application for a first branch. The server uses Node.js built-in modules and its built-in SQLite API. The browser UI is plain JavaScript and CSS. There is no npm install step and no third-party runtime dependency.

## Requirements

- Node.js 22.5 or newer (tested with Node 24.22.3; uses the built-in `node:sqlite` module)
- A modern browser

## Run locally

From this folder, run:

```powershell
node server.mjs
```

Open <http://127.0.0.1:8000>. On a clean database, the demo administrator is `admin@twlex.local` with password `ChangeMe123!`. For real use, set your own `TWLEX_ADMIN_EMAIL` and `TWLEX_ADMIN_PASSWORD` before the first startup against an empty database. Existing users are not reset on later runs; if you already initialized a database with the demo account, use a fresh database path (`TWLEX_DB`) before adding real data.

PowerShell example:

```powershell
$env:TWLEX_ADMIN_EMAIL = 'you@example.com'
$env:TWLEX_ADMIN_PASSWORD = 'use-a-long-unique-password'
$env:PORT = '8000'
node server.mjs
```

The SQLite database is created as `twlex.sqlite3` beside `server.mjs`. Set `TWLEX_DB` to store it elsewhere. `schema.sql` is also provided separately for inspection and migration planning.

## Main workflows

1. Sign in with the initial admin account.
2. Use **New booking** to enter customer, route and airport details, airline, flight number, aircraft, schedule, passenger passport information, USD fare and taxes, and optional hotel, tour and insurance details.
3. The total is calculated as fare plus taxes on the server and previewed in the form.
4. Open the booking document from the booking table and print it. The itinerary is English-only and uses the browser print dialog.
5. Add customers from the customer directory; customer records accumulate booking history and lifetime value.
6. Switch the interface language with the top-right language button.

## Security and deployment notes

- Passwords are stored as salted PBKDF2-HMAC-SHA256 digests. Login sessions use random opaque tokens stored by hash in SQLite, with HTTP-only, SameSite=Strict cookies and server-side expiry.
- Booking and customer queries are scoped to the signed-in user's branch. The schema includes tenants, multiple branches, subscription plan/status and billing-reference fields, and `admin`, `agent`, and `accountant` roles. This initial UI provides one tenant and one seeded branch; tenant, subscription, branch/user provisioning and fine-grained role administration are not yet built.
- The included Node HTTP server is intended for local development and evaluation. Before internet deployment, put it behind a properly configured HTTPS reverse proxy, set `COOKIE_SECURE=1`, use a non-demo admin password, protect and back up the database, and harden operational logging and server process management. The server does not itself terminate TLS.
- Use environment variables or your deployment secret manager for credentials. Do not commit `.env` or real customer data.

## External integrations

No live airline, flight availability, hotel inventory, booking, payment, or travel insurance API has been invented or wired in. The current application records manually entered booking information. `flights`, `hotel_bookings`, `tours`, and `insurance` are separated in the schema so future adapters can map provider identifiers and results without mixing those concerns into customer records.

OpenAI is optional and is not called by this version. There are no API credentials in the source. If AI features are added, configure the key only as a server-side environment secret; never send it to browser code. Flight and hotel provider integrations also need real provider documentation, credentials, and explicit adapter implementations.

## Project structure

```text
twlex-travel-desk/
├── server.mjs            # HTTP API, auth, validation, database initialization
├── schema.sql            # SQLite schema
├── twlex.sqlite3         # Created on first start; ignored by Git
├── web/
│   ├── index.html
│   ├── app.js             # Bilingual application UI and workflows
│   └── style.css          # Responsive layout and print styles
├── .env.example
└── .gitignore
```

## Current scope

Working: authentication, role checks on write APIs, branch-scoped dashboard and records, customer creation and history, one-way and round-trip flight booking creation, multiple passengers and passport capture per booking, USD total calculation, optional hotel/tour/insurance records, English print itinerary, Arabic/English interface, and responsive layout.

Not yet included: editing or cancelling bookings, standalone hotel/tour/insurance CRUD, user and branch administration UI, live provider integrations, payment processing, email notifications, automated database migrations, password reset, and AI functionality.

## License

No license has been selected. Add one before distributing this project publicly.
