import { z } from "zod";

export const appointmentUpdateSchema = z.object({
  requestId: z.string().uuid(),
  appointmentId: z.string().min(1).max(80),
  previousStatus: z.enum(["scheduled", "checked_in"]),
  nextStatus: z.enum(["checked_in", "completed", "cancelled"]),
  minutesUntilStart: z.number().int().min(-1_440).max(43_200),
}).strict();

export type AppointmentUpdate = z.infer<typeof appointmentUpdateSchema>;

export type WorkflowDecision = {
  transition: "accepted" | "rejected";
  notification: "arrival_acknowledgement" | "cancellation_acknowledgement" | "none";
  metricStatus: AppointmentUpdate["nextStatus"];
};

const validTransitions: Record<AppointmentUpdate["previousStatus"], AppointmentUpdate["nextStatus"][]> = {
  scheduled: ["checked_in", "cancelled"],
  checked_in: ["completed", "cancelled"],
};

export function decideAppointmentUpdate(
  update: AppointmentUpdate,
  notificationsEnabled: boolean,
): WorkflowDecision {
  if (!validTransitions[update.previousStatus].includes(update.nextStatus)) {
    return { transition: "rejected", notification: "none", metricStatus: update.nextStatus };
  }

  let notification: WorkflowDecision["notification"] = "none";
  if (notificationsEnabled && update.nextStatus === "checked_in") {
    notification = "arrival_acknowledgement";
  } else if (notificationsEnabled && update.nextStatus === "cancelled") {
    notification = "cancellation_acknowledgement";
  }

  return { transition: "accepted", notification, metricStatus: update.nextStatus };
}

export function patientSafeMessage(template: WorkflowDecision["notification"]): string | null {
  if (template === "arrival_acknowledgement") {
    return "You are checked in. The care team will contact you when they are ready.";
  }
  if (template === "cancellation_acknowledgement") {
    return "Your appointment was cancelled. Contact the clinic if you need to schedule another time.";
  }
  return null;
}
