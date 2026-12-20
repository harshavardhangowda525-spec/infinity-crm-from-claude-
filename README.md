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
- **Analytics** (`analytics.html`): the Pulse analytics view. It shows sample figures for now.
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

## Run

These are static files with no build step. Open `index.html`, or serve the folder:

```bash
python3 -m http.server 8000
```

Data is stored in the browser (localStorage). Sample clients load the first time. Use **Jarvis → Start empty** to clear them.

## Jarvis

See [docs/JARVIS_API.md](docs/JARVIS_API.md).

## Code

- `assets/pulse.css`: the design system
- `assets/crm.css`: CRM components
- `assets/store.js`: data, alerts and Jarvis rules
- `assets/shell.js`: header, bell, drawers and notifications
- `assets/analytics.js`: the analytics page
