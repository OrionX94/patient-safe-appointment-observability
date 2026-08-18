import { createServer, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import { InfraiError, infrai } from "./infrai_client.js";
import {
  appointmentUpdateSchema,
  decideAppointmentUpdate,
  patientSafeMessage,
} from "./appointment_workflow.js";

const NOTIFICATION_FLAG = "appointment-operational-notifications";

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

async function readJson(request: AsyncIterable<Uint8Array>): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16_384) throw new Error("Request body exceeds 16 KiB");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export const server = createServer(async (request, response) => {
  if (request.method !== "POST" || request.url !== "/appointment-updates") {
    json(response, 404, { error: "route_not_found" });
    return;
  }

  try {
    const update = appointmentUpdateSchema.parse(await readJson(request));
    const flag = await infrai.flags.get_value(NOTIFICATION_FLAG);
    const notificationsEnabled = flag.value === true;
    const decision = decideAppointmentUpdate(update, notificationsEnabled);

    if (decision.transition === "rejected") {
      json(response, 409, { transition: decision.transition, notification: null });
      return;
    }

    await infrai.metrics.report({
      type: "counter",
      name: "appointment.status_changed",
      value: 1,
      tags: { status: decision.metricStatus },
      idempotency_key: `appointment-status:${update.requestId}`,
    });

    json(response, 200, {
      appointmentId: update.appointmentId,
      transition: decision.transition,
      notification: patientSafeMessage(decision.notification),
    });
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError) {
      json(response, 400, { error: "invalid_request" });
      return;
    }
    if (error instanceof InfraiError && error.status >= 400 && error.status < 500) {
      json(response, error.status, { error: error.code, message: error.message });
      return;
    }

    const exceptionPayload = {
      exception: error instanceof Error ? error.name : "UnexpectedServiceError",
    };
    await infrai.errors.capture(
      exceptionPayload,
      `appointment-service:${randomUUID()}`,
    ).catch(() => undefined);
    json(response, 502, { error: "upstream_request_failed" });
  }
});

if (process.env.NODE_ENV !== "test") {
  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, () => {
    console.log(`Appointment service listening on http://localhost:${port}`);
  });
}
