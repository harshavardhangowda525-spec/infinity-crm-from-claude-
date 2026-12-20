# Pulse CRM

A day-to-day CRM for Infinity Web & Apps. It's built on the Pulse Bento design and works with Jarvis.

## Pages

- **Dashboard** (`index.html`)
  - Follow-ups today, win rate and alerts
  - Status cards
  - A drag-and-drop board by status
  - Today's timeline, and Jarvis's queue
- **Clients** (`clients.html`)
  - Status tabs, search and filters
  - A sortable table
  - CSV export
- **Analytics** (`/analytics`): revenue, pipeline, funnel, lead sources, follow-up discipline and deals at risk, all computed from your real clients and follow-ups.
- **Jarvis** (`jarvis.html`)
  - Link and number
  - Permissions and rules (quiet hours, approval limit)
  - Queue, sync, activity
  - Backup and restore
- **Everywhere**
  - **Add client** drawer
  - Client profile: status stepper, follow-ups for you or Jarvis, details, activity
  - Alerts bell with approvals
  - Optional desktop notifications

## Live

https://pulse-crm-alpha.vercel.app. Sign in with `APP_PASSWORD`.

- **Hosting:** Vercel project `pulse-crm` (team "infinity web and apps"). Static pages, plus functions in `api/`.
- **Database:** Neon project `pulse-crm` (Singapore), table `crm_doc`. All the CRM data is one versioned JSON document. Each change runs as an operation, using the same `assets/store.js` code on the server as in the browser.
- **Environment variables (Vercel):**
  - `DATABASE_URL`
  - `APP_PASSWORD`: your sign-in password
  - `SESSION_SECRET`
  - `JARVIS_API_KEY`

  Change any of them in Vercel, then redeploy.

## Run locally

Adding `?local` to the address runs in offline mode: data stays in this browser only and starts empty.

## Jarvis

See [docs/JARVIS_API.md](docs/JARVIS_API.md).

## Code

- `assets/pulse.css`: the design system
- `assets/crm.css`: CRM components
- `assets/store.js`: data, alerts and Jarvis rules (shared by browser and server)
- `api/`: sign-in, state, operations, Jarvis endpoints
- `assets/shell.js`: header, bell, drawers and notifications
- `assets/analytics.js`: the analytics page
