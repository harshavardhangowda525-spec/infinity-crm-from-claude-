# Jarvis ↔ Pulse

Jarvis is a separate assistant. It makes follow-ups from its own number. Pulse is the CRM, and it decides what Jarvis may do.

## Live API

Base URL: `https://pulse-crm-alpha.vercel.app`

Every call sends the key as `Authorization: Bearer <JARVIS_API_KEY>`. The key is stored in Vercel → pulse-crm → Settings → Environment Variables.

| Method | Path | What it does |
|---|---|---|
| GET | `/api/jarvis/queue` | `{ "queue": [...], "rules": {...} }`: what Jarvis should do next, plus its rules (quiet hours, approval limit, language, number, permissions) |
| POST | `/api/jarvis/results` | `{ "results": [...], "leads": [...] }`: what Jarvis did. Returns `{ results, leads, skipped }` |
| POST | `/api/jarvis/leads` | `{ "leads": [...] }`: new leads only |

```bash
curl -H "Authorization: Bearer $JARVIS_API_KEY" https://pulse-crm-alpha.vercel.app/api/jarvis/queue
```

The Jarvis page can still copy the queue and paste results by hand, as a fallback.

## Queue (Pulse → Jarvis)

```json
[{
  "followupId": "f3",
  "due": "2026-12-20T09:30:00.000Z",
  "channel": "Call | WhatsApp | Email | Visit",
  "note": "Check if menu photos are ready",
  "client": { "id": "c3", "name": "Café Bloom", "contact": "Asha Menon",
              "phone": "+91 …", "status": "contacted", "service": "Website", "value": 30000 }
}]
```

`phone` is left out when the permission "See clients and numbers" is off.

## Results (Jarvis → Pulse)

```json
{
  "results": [{
    "followupId": "f3",
    "outcome": "Photos ready Monday",
    "summary": "Called Asha, 2m 40s. …",
    "status": "followup",
    "next": { "due": "2026-12-22T11:00", "channel": "WhatsApp", "note": "Send draft" }
  }],
  "leads": [{
    "name": "Bean Street", "contact": "Anil", "phone": "+91 …",
    "category": "Food & café", "service": "Website", "value": 20000,
    "next": { "due": "2026-12-21T10:00", "channel": "Call", "note": "First call" }
  }]
}
```

## Rules Pulse enforces on every action

- **Unlinked:** nothing is applied.
- **Results:** Jarvis can complete only follow-ups that are assigned to Jarvis. Logging needs "Log calls and messages" to be on.
- **Status:** one of `new`, `notcontacted`, `contacted`, `accepted`, `rejected`, `followup`. Jarvis can set any except `accepted` and `rejected`, which are always yours. The old names still work: `quoted` and `negotiating` mean `followup`.
- **Closed clients:** nobody can plan a follow-up for an Accepted or Rejected client. A `next` for one is skipped.
- **Follow-ups:** planning a `next` moves the client to Follow up.
- **Approval:** a move to Follow up on a deal above **Ask me before deals over** becomes an approval request in Alerts.
- **Quiet hours:** a Jarvis follow-up due inside quiet hours (default 21:00–09:00) moves to the next morning.
- **Leads:** creating leads needs "Create new leads" to be on.
- **Prices, discounts and invoices:** these always go to you.
