import assert from "node:assert/strict";
import test from "node:test";
import { appointmentUpdateSchema, decideAppointmentUpdate } from "../src/appointment_workflow.js";

const checkIn = appointmentUpdateSchema.parse({
  requestId: "7b7b9a68-3d66-4fd5-8134-efac7710f41b",
  appointmentId: "appt-local-42",
  previousStatus: "scheduled",
  nextStatus: "checked_in",
  minutesUntilStart: 10,
});

test("accepts check-in and selects the patient-safe acknowledgement", () => {
  assert.deepEqual(decideAppointmentUpdate(checkIn, true), {
    transition: "accepted",
    notification: "arrival_acknowledgement",
    metricStatus: "checked_in",
  });
});

test("rejects skipping directly from scheduled to completed", () => {
  const skipped = { ...checkIn, nextStatus: "completed" as const };
  assert.equal(decideAppointmentUpdate(skipped, true).transition, "rejected");
});
