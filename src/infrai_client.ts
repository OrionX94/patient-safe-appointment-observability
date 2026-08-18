const BASE_URL = "https://api.infrai.cc";

type Envelope<T> = {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string; [key: string]: unknown };
  metadata?: unknown;
};

export class InfraiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: unknown;

  constructor(
    status: number,
    code: string,
    detail: unknown,
  ) {
    super(typeof detail === "object" && detail !== null && "message" in detail
      ? String(detail.message)
      : "Infrai request rejected");
    this.name = "InfraiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

const pause = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

function retryDelay(response: Response, attempt: number): number {
  const header = response.headers.get("Retry-After");
  const seconds = header === null ? Number.NaN : Number(header);
  return Number.isFinite(seconds) ? Math.max(0, seconds * 1_000) : 250 * 2 ** attempt;
}

async function request<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  idempotencyKey?: string,
): Promise<T> {
  const key = process.env.INFRAI_API_KEY;
  if (!key) throw new Error("INFRAI_API_KEY is required");

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    let envelope: Envelope<T>;
    try {
      envelope = await response.json() as Envelope<T>;
    } catch (cause) {
      throw new Error(`Infrai response was not a JSON envelope (HTTP ${response.status})`, { cause });
    }

    if (response.status === 429 && attempt < 3) {
      await pause(retryDelay(response, attempt));
      continue;
    }
    if (!envelope.ok) {
      throw new InfraiError(
        response.status,
        envelope.error?.code ?? "request_rejected",
        envelope.error,
      );
    }
    if (response.status >= 500) {
      throw new Error(`Infrai transport response: HTTP ${response.status}`);
    }
    return envelope.data as T;
  }

  throw new Error("Infrai request attempts exhausted");
}

const enc = encodeURIComponent;

export const infrai = {
  errors: {
    capture: (payload: { exception: string }, idempotencyKey: string) =>
      request<Record<string, unknown>>("POST", "/v1/errors/capture", payload, idempotencyKey),
  },
  flags: {
    get_value: (key: string) =>
      request<{ value: unknown }>("GET", `/v1/flags/get_value/${enc(key)}`),
  },
  metrics: {
    report: (payload: {
      type: "counter";
      name: string;
      value: number;
      tags: Record<string, string>;
      idempotency_key: string;
    }) => request<Record<string, unknown>>(
      "POST",
      "/v1/metrics/report",
      payload,
      payload.idempotency_key,
    ),
  },
};
