# Jarvis ↔ Pulse

Jarvis is a separate assistant. It makes follow-ups from its own number. Pulse is the CRM, and it decides what Jarvis may do.

## Today: the browser bridge

The server isn't deployed yet, so Jarvis works through the browser in three ways:

1. **Jarvis page → Copy queue.** This gives Jarvis the follow-ups assigned to it, as JSON.
2. Jarvis makes the calls and WhatsApps, then returns a **results** JSON. Paste that JSON into **Paste Jarvis's results → Apply**.
3. A script running in the same browser can call `window.PulseCRM.jarvis.queue()` and `window.PulseCRM.jarvis.apply(payload)` directly.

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
    "status": "quoted",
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
- **Status:** Jarvis can move a client up to **Negotiating** only. Won and Lost are always yours.
- **Approval:** a move to Quoted or Negotiating on a deal above **Ask me before deals over** becomes an approval request in Alerts.
- **Quiet hours:** a Jarvis follow-up due inside quiet hours (default 21:00–09:00) moves to the next morning.
- **Leads:** creating leads needs "Create new leads" to be on.
- **Prices, discounts and invoices:** these always go to you.

## Next: the HTTP API (planned)

The JSON stays the same. The browser bridge is replaced by these endpoints:

| Method | Path | Body / result |
|---|---|---|
| GET | `/api/jarvis/queue` | the queue above |
| POST | `/api/jarvis/results` | the results payload above |
| POST | `/api/jarvis/leads` | `{ "leads": [...] }` |
| GET | `/api/clients/:id` | one client with its follow-ups |

Jarvis authenticates with its own API key. Data moves to a hosted database, so it's shared across devices.
