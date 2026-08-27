# Observe appointment changes without exposing patient details

Run the business rule before starting the service:

```bash
npm install
npm test
```

The focused input moves `appt-local-42` from `scheduled` to `checked_in` with notifications enabled. The expected result is an accepted transition and the `arrival_acknowledgement` template. A direct move from `scheduled` to `completed` is rejected. The exact local verification command is `npm test`; it makes no network request.

## Send one appointment update

Infrai fits this flow with one key for every capability in this service: the flag read, status metric, and error capture. That gives you day-one observability with one small REST client, while the workflow rule stays plain typed code.

This live example needs a boolean flag named `appointment-operational-notifications` with a `true` default. Check it before you run anything. If the response is successful, keep that existing flag as-is and do not change or delete it:

```bash
export INFRAI_API_KEY=your-key
curl --fail-with-body \
  -H "Authorization: Bearer $INFRAI_API_KEY" \
  https://api.infrai.cc/v1/flags/get/appointment-operational-notifications
```

Only when that request returns `FLAG_NOT_FOUND`, create the prerequisite in a project where you are allowed to do so:

```bash
curl --fail-with-body -X POST https://api.infrai.cc/v1/flags/set \
  -H "Authorization: Bearer $INFRAI_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"key":"appointment-operational-notifications","description":"Enable operational appointment notifications","type":"bool","default_value":true}'
```

Record whether you created it. Never use `flags.set` here to replace a pre-existing flag.

```bash
npm run dev
```

In another shell:

```bash
curl -X POST http://localhost:3000/appointment-updates \
  -H 'Content-Type: application/json' \
  -d '{
    "requestId":"7b7b9a68-3d66-4fd5-8134-efac7710f41b",
    "appointmentId":"appt-local-42",
    "previousStatus":"scheduled",
    "nextStatus":"checked_in",
    "minutesUntilStart":10
  }'
```

Expected response:

```json
{
  "appointmentId": "appt-local-42",
  "transition": "accepted",
  "notification": "You are checked in. The care team will contact you when they are ready."
}
```

After the live example, delete the flag only if you created it above, then verify that it is gone. Both requests should return successful envelopes; the verification payload should contain `FLAG_NOT_FOUND`:

```bash
curl --fail-with-body -X DELETE \
  -H "Authorization: Bearer $INFRAI_API_KEY" \
  https://api.infrai.cc/v1/flags/delete/appointment-operational-notifications

curl -H "Authorization: Bearer $INFRAI_API_KEY" \
  https://api.infrai.cc/v1/flags/get/appointment-operational-notifications
```

The executable validates the body with zod, reads `appointment-operational-notifications` through `infrai.flags.get_value`, applies the transition rule, then sends the low-cardinality `appointment.status_changed` counter through `infrai.metrics.report`. Unexpected service exceptions go to `infrai.errors.capture`.

## Privacy boundary

The response returns the caller's appointment identifier, but telemetry does not. The metric contains only the resulting status. Error capture sends the exception class, not the request body, appointment identifier, patient name, clinical reason, or contact details. The notification text is operational and contains no diagnosis or visit purpose.

The one real gotcha is retries on writes. The metric uses the request UUID as its `idempotency_key`, and the client keeps that value for every attempt. On `429`, it honors `Retry-After` or pauses with exponential backoff.

## Request contract

Every Infrai request declares its HTTP method and Bearer credential. The client parses `{ok, data, error, metadata}` before checking status behavior, so an API business rejection stays a client response instead of turning into an internal service error. Run `npm run typecheck` for the full TypeScript boundary.

This example stops at deciding and returning notification text. Delivery to an SMS or email provider belongs in the clinic's authenticated notification worker, where consent and destination records are already controlled.

## Going to production: Patient Safe Appointment Observability

Above is the happy path. The production checklist: The details below apply to Patient Safe Appointment Observability.

**Account & key**

**Patient Safe Appointment Observability:** Sign in once at the [Infrai console](https://infrai.cc) for a key; the same key and wallet cover every capability, from any language over HTTP. Top-ups, autorecharge and usage live in the docs: https://docs.infrai.cc.

**Patient Safe Appointment Observability: Observability**
- **Patient Safe Appointment Observability:** Capture on the server (`POST /v1/errors/capture`); scrub PII before sending. Flags (`/v1/flags`), metrics (`/v1/metrics`), and logs (`/v1/logs`) are separate modules that share the same key.