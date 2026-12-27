# Pulse CRM

A day-to-day CRM for Infinity Web & Apps. It's built on the Pulse Bento design and works with Jarvis.

## Pages

- **Today** (`index.html`)
  - Calls made today, by result
  - One client at a time to call: follow-ups due, then new, then not contacted
  - Follow-ups in two lists: to call, and to message (one tap moves a client between them)
  - Status cards and a drag-and-drop board
- **Fast calls** (`call.html`): one client at a time, notes by typing or speaking, one tap saves the result and opens the next
- **Messages** (`messages.html`): replies from clients and from others, a suggested next step for each, messages waiting to go out
- **Find leads** (`leads.html`): Bengaluru businesses by area and type; refills the call list from saved areas
- **Projects** (`projects.html`): from accepted to paid, projects, quotes, how clients pay
- **Booking link** (`booking.html`): meeting hours, and the work and prices page
- **Pages clients open, no sign-in:** `book.html` (pick a meeting time), `deal.html` (approve the quote, pay, send details), `work.html` (work and prices)
- **Clients** (`clients.html`)
  - Status filters (Follow up also filters by call or message, and by date), search, one-tap status changes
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
  - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: used until others are entered on the Calendar page
  - `JARVIS_API_KEY`: only used until a key is created on the Jarvis page

  Change any of them in Vercel, then redeploy. Changing `SESSION_SECRET` also means connecting Google Calendar again.
- **Google Calendar:** connected on the Calendar page. The client secret and Google's token are stored encrypted in `crm_doc` row 3. Follow-ups and meetings go from Pulse to Google (`api/_google.js`), never the other way.

## Automations

Switches are on the Automations page (`settings.auto`). They run on Vercel, so no laptop and no Jarvis is needed.

- `api/tick.js` runs every 15 minutes from 9:00 to 21:00 and at 2:00 (India time), set in `vercel.json` under `schedules`. Only Vercel can call it. Schedules run only on the production deployment.
- **Messages:** `sweep()` in `assets/store.js` keeps the list of waiting WhatsApp messages. With one tap, the owner sends them from their own WhatsApp. With official WhatsApp (`api/_wa.js`), Pulse sends them. The missed-call message is never sent without a tap.
- **Webhook:** Meta sends replies to `api/wa-hook.js`. Every call is checked against the app secret.
- **Website form:** posts to `/api/lead?k=<site key>`, at most 30 an hour.
- **Quotes:** `/deal?t=<token>` and the PDF at `/api/quote?t=<token>` are open to anyone who has the link.
- **Bookings:** `/api/book` hides times that are busy in Google Calendar. If Google can't be read, nobody can book. A client's own link (`/book?c=<code>`) can move their meeting. Strangers: 12 bookings an hour.
- **Payments:** with a UPI code, the owner confirms the money. With Razorpay, Pulse asks Razorpay whether the link was paid and never trusts the address the client comes back with.
- **Client files:** table `crm_file`, pictures only, opened only by the owner.
- **Lead list:** `api/_places.json.gz`, made from Overture Maps places (open data, December 2026).
- **Alerts:** Web Push (`api/_push.js`, `sw.js`).
- **Backups:** table `crm_backup`, last 30.

`crm_doc` rows: 1 CRM data, 2 Jarvis key, 3 Google, 4 WhatsApp, 5 alerts and daily job marks, 6 Razorpay keys. Secrets in them are encrypted with a key made from `SESSION_SECRET`; changing it means connecting Google and WhatsApp again and turning alerts on again.

## Run locally

Adding `?local` to the address runs in offline mode: data stays in this browser only and starts empty.

## Jarvis

See [docs/JARVIS_API.md](docs/JARVIS_API.md).

## Code

- `assets/pulse.css`: the design system
- `assets/crm.css`: CRM components
- `assets/store.js`: data, alerts and Jarvis rules (shared by browser and server)
- `api/`: sign-in, state, operations, Jarvis endpoints. Small ones share `api/[name].js` and `api/jarvis/[name].js`, because the free Vercel plan allows 12 functions per site
- `assets/leadfile.js`, `assets/importer.js`: lead file reading, and the import screen
- `assets/shell.js`: header, bell, drawers and notifications

## Statuses

New, Not contacted, Contacted, Accepted, Rejected, Follow up. Only Follow up clients have follow-ups. Accepted and Rejected close any that are open. Data saved with the older stages is converted when it loads (`migrate` in `assets/store.js`).

## Follow-up messages

A follow-up is a call or a WhatsApp message (`kindOf` in `assets/store.js`). A message starts a series: up to 3 messages, then a call. Wording and days are on the Automations page. A reply stops the series and puts the client on today's call list; STOP ends all messages. With official WhatsApp connected, a message that is due goes out right after the change is saved (`api/op.js`), or at the next 15-minute run. With one-tap sending Pulse cannot see replies, so use "They replied" on the Messages page.

## WhatsApp through Kapso

Keeps the number in the WhatsApp Business app (coexistence). On the Automations page the owner enters one Kapso API key; `api/_whatsapp.js` finds the number, adds the reply webhook (`kind: meta`, signed with `X-Webhook-Signature`) and sends the wording for approval. The key is stored encrypted as `kapso:<key>` in `crm_doc` row 4, and `graph()` in `api/_wa.js` then calls Kapso instead of Meta.

## Follow-up dates

No date is filled in for you. The quick buttons show the real date, and `dateIn` in `assets/store.js` reads a date from a call note ("call in another week", "5 Jan at 4 pm"). The save button always names the date. A new date replaces the old one; a booked meeting stays.
