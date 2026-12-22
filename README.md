# Pulse CRM

A day-to-day CRM for Infinity Web & Apps. It's built on the Pulse Bento design and works with Jarvis.

## Pages

- **Today** (`index.html`)
  - Calls made today, by result
  - One client at a time to call: follow-ups due, then new, then not contacted
  - Follow-ups, status cards and a drag-and-drop board
- **Clients** (`clients.html`)
  - Status filters (Follow up also filters by date), search, one-tap status changes
  - Import leads from Excel, CSV, JSON or a pasted list; CSV export
- **Analytics** (`analytics.html`): company valuation against its target, and calls and status changes counted from `settings.statsFrom`
- **Jarvis** (`jarvis.html`)
  - Link and number
  - Permissions and rules (quiet hours, approval limit)
  - Queue, sync, activity
  - Backup and restore
- **Everywhere**
  - **Add client** drawer
  - Client profile: status, follow-ups for you or Jarvis, details, activity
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
  - `JARVIS_API_KEY`: only used until a key is created on the Jarvis page

  Change any of them in Vercel, then redeploy. Changing `SESSION_SECRET` also means connecting Google Calendar again.
- **Google Calendar:** connected on the Calendar page. The client secret and Google's token are stored encrypted in `crm_doc` row 3. Follow-ups and meetings go from Pulse to Google (`api/_google.js`), never the other way.

## Run locally

Adding `?local` to the address runs in offline mode: data stays in this browser only and starts empty.

## Jarvis

See [docs/JARVIS_API.md](docs/JARVIS_API.md).

## Code

- `assets/pulse.css`: the design system
- `assets/crm.css`: CRM components
- `assets/store.js`: data, alerts and Jarvis rules (shared by browser and server)
- `api/`: sign-in, state, operations, Jarvis endpoints
- `assets/leadfile.js`, `assets/importer.js`: lead file reading, and the import screen
- `assets/shell.js`: header, bell, drawers and notifications

## Statuses

New, Not contacted, Contacted, Accepted, Rejected, Follow up. Only Follow up clients have follow-ups. Accepted and Rejected close any that are open. Data saved with the older stages is converted when it loads (`migrate` in `assets/store.js`).
