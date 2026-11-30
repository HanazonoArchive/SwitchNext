const CONTROL_CHARS_INLINE_RX = /[\u0000-\u001F\u007F]/g;
const CONTROL_CHARS_MULTILINE_RX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/**
 * Strips ASCII control/null characters, trims whitespace, and clamps input length.
 */
export function sanitizeTextInput(
  raw: string,
  maxLength: number,
  options?: { allowNewlines?: boolean }
): string {
  const rx = options?.allowNewlines
    ? CONTROL_CHARS_MULTILINE_RX
    : CONTROL_CHARS_INLINE_RX;
  return raw.replace(rx, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

/**
 * Validates and normalizes an external URL, permitting strictly `http:` or `https:` schemes
 * (preventing `javascript:` / `data:` links) and optionally constraining hostnames.
 */
export function toSafeHttpUrl(
  raw: string | null | undefined,
  allowedDomains?: readonly string[]
): string | null {
  if (!raw) return null;
  const trimmed = raw.replace(CONTROL_CHARS_INLINE_RX, "").trim();
  if (!trimmed || trimmed.length > 1000) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    if (allowedDomains && allowedDomains.length > 0) {
      const host = parsed.hostname.toLowerCase();
      const allowed = allowedDomains.some(
        (domain) => host === domain || host.endsWith(`.${domain}`)
      );
      if (!allowed) return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Extracts a sanitized client IP identifier for rate-limit and audit logging.
 * Prefers platform-overwritten single-IP headers (`cf-connecting-ip`,
 * `x-vercel-forwarded-for`, `x-real-ip`) before falling back to `x-forwarded-for`.
 * Note: reading `x-forwarded-for` is only safe behind a trusted reverse proxy
 * configured to strip or overwrite client-supplied forwarding headers.
 */
export function getClientIp(request: Request): string {
  const platformIp =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-vercel-forwarded-for")?.split(",")[0] ||
    request.headers.get("x-real-ip");
  const candidate =
    platformIp || request.headers.get("x-forwarded-for")?.split(",")[0] || "";
  const cleaned = candidate.replace(/[^a-zA-Z0-9.:_-]/g, "").slice(0, 64);
  return cleaned || "local-client";
}

/**
 * Emits a structured security audit warning on rejected payloads or rate-limit triggers.
 */
export function logSecurityEvent(
  endpoint: string,
  ip: string,
  reason: string
): void {
  console.warn(
    `[SECURITY] blocked=${endpoint} ip=${ip} reason=${sanitizeTextInput(reason, 120)}`
  );
}

/**
 * Checks whether URL search parameters contain only allowed keys.
 */
export function hasOnlyAllowedQueryParams(
  searchParams: URLSearchParams,
  allowedKeys: ReadonlySet<string>
): boolean {
  for (const key of searchParams.keys()) {
    if (!allowedKeys.has(key)) return false;
  }
  return true;
}

/**
 * Enforces `application/json`, size limits, and safe JSON parsing before schema validation.
 */
export async function readBoundedJsonBody(
  request: Request,
  maxBytes: number
): Promise<
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; error: string }
> {
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/json")) {
    return {
      ok: false,
      status: 400,
      error: "Content-Type application/json is required.",
    };
  }

  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: "Request payload exceeds size limit.",
    };
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return { ok: false, status: 400, error: "Unable to read request body." };
  }

  if (new TextEncoder().encode(rawText).length > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: "Request payload exceeds size limit.",
    };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON payload." };
  }
}

/**
 * Logs full error details server-side and returns a generic safe message for HTTP clients,
 * ensuring raw SQL queries, schema names, or stack traces are never exposed.
 */
export function safePublicApiError(
  logTag: string,
  err: unknown,
  publicMessage: string
): string {
  console.error(logTag, err instanceof Error ? err.message : err);
  return publicMessage;
}
