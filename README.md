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
- **Did they pick up?** Asked when you plan a follow-up. The follow-up then says "continue" or "pitch as new" (`reach()` in `assets/store.js`)
  - Status filters (Follow up also filters by call or message, and by date), search, one-tap status changes
  - Import leads from Excel, CSV, JSON or a pasted list; CSV export
- **Analytics** (`analytics.html`): where the calls went (moving flow by result), up or down against the same days of the week before, best time to call, and the valuation goal against a steady climb. Counted from `settings.statsFrom`; past valuations are kept in `settings.valuation.log`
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

https://pulse.infinitywebandapps.workers.dev. Everything runs on Cloudflare.

- **Pages:** static files, served by the Worker `pulse` (`worker/index.js`). Only a signed-in owner gets them, except the pages clients open.
- **Server:** the code in `api/` runs inside one Durable Object, `PulseServer`, which gets more computing time than a plain Worker on the free plan.
- **Database:** D1 database `pulse` (`worker/schema.sql`). All the CRM data is one versioned JSON document in `crm_doc`. Each change runs as an operation, using the same `assets/store.js` code on the server as in the browser. A row holds at most 2 MB, so a large document is stored compressed (`api/_db.js`).
- **Password:** chosen by the owner with a one-time link (`/login#setup=<code>`). Only a fingerprint is kept, in `crm_doc` row 7.
- **Secrets** (Cloudflare, Worker `pulse`, Settings): `SESSION_SECRET`, and `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` until others are entered on the Calendar page. Changing `SESSION_SECRET` signs everyone out and means connecting Google and WhatsApp again.
- **Time:** Cloudflare runs in UTC. `worker/india.js` makes local dates mean India time.
- **Before Cloudflare** (until December 2026) Pulse ran on Vercel with a Neon database.

### Putting changes live

`npm install`, then `npx wrangler deploy` while signed in to Cloudflare. `npx wrangler dev` runs it on a computer.

- **Google Calendar:** connected on the Calendar page. The client secret and Google's token are stored encrypted in `crm_doc` row 3. Follow-ups and meetings go from Pulse to Google (`api/_google.js`), never the other way.

## Automations

Switches are on the Automations page (`settings.auto`). They run on Cloudflare, so no laptop and no Jarvis is needed.

- `api/tick.js` runs every 15 minutes from 9:00 to 21:00 and at 2:00 (India time), set in `wrangler.jsonc` under `triggers`. It has no address, so nobody else can start it.
- **Messages:** `sweep()` in `assets/store.js` keeps the list of waiting WhatsApp messages. With one tap, the owner sends them from their own WhatsApp. With official WhatsApp (`api/_wa.js`), Pulse sends them. The missed-call message is never sent without a tap.
- **Personal messages:** `api/_write.js` writes the line of a follow-up message with Cloudflare Workers AI (binding `AI`), from the owner's private note (`followup.memo`), calls, chats and quotes. A text with a number, link or offer that is not in those facts is not used. After 4 failed tries, or with nothing known, the standard line goes out. The owner can see and change it first (`/api/draft`, and Change on the Messages page).
- **Webhook:** Meta sends replies to `api/wa-hook.js`. Every call is checked against the app secret.
- **Website form:** posts to `/api/lead?k=<site key>`, at most 30 an hour.
- **Quotes:** `/deal?t=<token>` and the PDF at `/api/quote?t=<token>` are open to anyone who has the link.
- **Bookings:** `/api/book` hides times that are busy in Google Calendar. If Google can't be read, nobody can book. A client's own link (`/book?c=<code>`) can move their meeting. Strangers: 12 bookings an hour.
- **Payments:** with a UPI code, the owner confirms the money. With Razorpay, Pulse asks Razorpay whether the link was paid and never trusts the address the client comes back with.
- **Client files:** table `crm_file`, pictures only, opened only by the owner.
- **Lead list:** `api/_places.json.gz`, made from Overture Maps places (open data, December 2026).
- **Alerts:** Web Push (`api/_push.js`, `sw.js`).
- **Backups:** table `crm_backup`, last 30.

`crm_doc` rows: 1 CRM data, 2 Jarvis key, 3 Google, 4 WhatsApp, 5 alerts and daily job marks, 6 Razorpay keys, 7 password. Secrets in them are encrypted with a key made from `SESSION_SECRET`; changing it means connecting Google and WhatsApp again and turning alerts on again.

## Run locally

Adding `?local` to the address runs in offline mode: data stays in this browser only and starts empty.

## Jarvis

See [docs/JARVIS_API.md](docs/JARVIS_API.md).

## Code

- `assets/pulse.css`: the design system
- `assets/crm.css`: CRM components
- `assets/store.js`: data, alerts and Jarvis rules (shared by browser and server)
- `api/`: sign-in, state, operations, Jarvis endpoints. Small ones share `api/[name].js` and `api/jarvis/[name].js`
- `assets/leadfile.js`, `assets/importer.js`: lead file reading, and the import screen
- `assets/shell.js`: header, bell, drawers and notifications

## Statuses

New, Not contacted, Contacted, Accepted, Rejected, Follow up. Only Follow up clients have follow-ups. Accepted and Rejected close any that are open. Data saved with the older stages is converted when it loads (`migrate` in `assets/store.js`).

## Follow-up messages

A follow-up is a call or a WhatsApp message (`kindOf` in `assets/store.js`). A message starts a series: up to 3 messages, then a call. Wording and days are on the Automations page. A reply stops the series and puts the client on today's call list; STOP ends all messages. With official WhatsApp connected, a message that is due goes out right after the change is saved (`api/op.js`), or at the next 15-minute run. Nobody has to press anything: within 24 hours of the client's last message it goes as normal text, otherwise with the approved wording. If it surely did not go out (no payment method, WhatsApp busy, access ended), Pulse tries again by itself up to 5 times. Pulse also takes over WhatsApp follow-ups that Jarvis left for more than a day. With one-tap sending Pulse cannot see replies, so use "They replied" on the Messages page.

## WhatsApp through Kapso

Keeps the number in the WhatsApp Business app (coexistence). On the Automations page the owner enters one Kapso API key; `api/_whatsapp.js` finds the number, adds the reply webhook (`kind: meta`, signed with `X-Webhook-Signature`) and sends the wording for approval. The key is stored encrypted as `kapso:<key>` in `crm_doc` row 4, and `graph()` in `api/_wa.js` then calls Kapso instead of Meta.

## Follow-up dates

No date is filled in for you. The quick buttons show the real date, and `dateIn` in `assets/store.js` reads a date from a call note ("call in another week", "5 Jan at 4 pm"). The save button always names the date. A new date replaces the old one; a booked meeting stays.
