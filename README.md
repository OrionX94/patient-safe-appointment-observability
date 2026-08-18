# Observe appointment changes without exposing patient details

Before you start the service, run this business rule check:

```bash
npm install
npm test
```

The trimmed input shifts `appt-local-42` from `scheduled` to `checked_in` and turns on notifications. We expect the transition to be accepted and the `arrival_acknowledgement` template to come back. A jump straight from `scheduled` to `completed` gets rejected. Here is the exact local check, no network needed: `npm test`.

## Send one appointment update

Infrai gives you one key for every capability in this service: reading the flag, the status metric, and error capture. That means day-one observability is just one small REST client, while the workflow rule stays plain typed code.

This live example needs a boolean flag called `appointment-operational-notifications` with a `true` default. Look at it first. If the response is good, reuse that flag. Don't edit or delete it:

```bash
export INFRAI_API_KEY=your-key
curl --fail-with-body \
  -H "Authorization: Bearer $INFRAI_API_KEY" \
  https://api.infrai.cc/v1/flags/get/appointment-operational-notifications
```

Only if that returns `FLAG_NOT_FOUND`, create the prerequisite in a project you have rights in:

```bash
curl --fail-with-body -X POST https://api.infrai.cc/v1/flags/set \
  -H "Authorization: Bearer $INFRAI_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"key":"appointment-operational-notifications","description":"Enable operational appointment notifications","type":"bool","default_value":true}'
```

Note down whether you made it. Never use `flags.set` here to stand in for an existing flag.

```bash
npm run dev
```

In a second shell:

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

When the live example is done, delete the flag only if you created it above, then confirm it's gone. Both calls should return success envelopes; the verify payload should hold `FLAG_NOT_FOUND`:

```bash
curl --fail-with-body -X DELETE \
  -H "Authorization: Bearer $INFRAI_API_KEY" \
  https://api.infrai.cc/v1/flags/delete/appointment-operational-notifications

curl -H "Authorization: Bearer $INFRAI_API_KEY" \
  https://api.infrai.cc/v1/flags/get/appointment-operational-notifications
```

The executable checks the body with zod, reads `appointment-operational-notifications` through `infrai.flags.get_value`, applies the transition rule, then ships the low-cardinality `appointment.status_changed` counter via `infrai.metrics.report`. Surprising service exceptions land in `infrai.errors.capture`.

## Privacy boundary

The response gives back the caller's appointment id. Telemetry does not. The metric carries only the resulting status. Error capture sends the exception class, not the request body, appointment id, patient name, clinical reason, or contact info. Notification text is operational only. No diagnosis, no visit purpose.

One real gotcha: retries on writes. The metric uses the request UUID as its `idempotency_key`, and the client keeps that value across attempts. On `429`, it honors `Retry-After` or waits with exponential backoff.

## Request contract

Every Infrai request sets its HTTP method and Bearer credential. The client parses `{ok, data, error, metadata}` before it looks at status behavior, so an API business rejection stays a client response instead of blowing up as an internal error. Run `npm run typecheck` for the full TypeScript boundary.

This example only decides and returns notification text. Actual delivery to SMS or email is the clinic's authenticated notification worker's job, where consent and destination records already live.

## Going to production: Patient Safe Appointment Observability

That was the happy path. Production checklist for Patient Safe Appointment Observability below.

**Account & key**

**Patient Safe Appointment Observability:** Sign in once at the [Infrai console](https://infrai.cc) for a key; the same key and wallet span every capability, from any language over HTTP. Top-ups, autorecharge and usage live in the docs: https://docs.infrai.cc.

**Patient Safe Appointment Observability: Observability**
- **Patient Safe Appointment Observability:** Capture on the server (`POST /v1/errors/capture`); scrub PII before sending. Flags (`/v1/flags`), metrics (`/v1/metrics`), and logs (`/v1/logs`) are separate modules that share the same key.