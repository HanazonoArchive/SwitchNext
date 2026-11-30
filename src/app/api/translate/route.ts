import { z } from "zod";
import { checkIpRateLimit, checkTranslateDailyCap } from "@/lib/rateLimit";
import {
  getClientIp,
  logSecurityEvent,
  readBoundedJsonBody,
  safePublicApiError,
  sanitizeTextInput,
} from "@/lib/security/inputSanitizer";
import { translateJapaneseToEnglish } from "@/lib/translate";

const HAS_JAPANESE_REGEX = /[\u3040-\u30ff\u4e00-\u9faf]/;
const MAX_TRANSLATE_BODY_BYTES = 4096;

const TranslateRequestSchema = z
  .object({
    text: z
      .string()
      .max(2000)
      .transform((v) => sanitizeTextInput(v, 2000, { allowNewlines: true }))
      .refine((v) => v.length >= 1 && HAS_JAPANESE_REGEX.test(v), {
        message: "Translation requires Japanese text.",
      }),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ip = getClientIp(req);
  const rate = await checkIpRateLimit(`${ip}:translate`, 60);
  if (!rate.allowed) {
    logSecurityEvent("/api/translate", ip, "rate_limit_exceeded");
    return Response.json(
      { error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const dailyCap = await checkTranslateDailyCap();
  if (!dailyCap.allowed) {
    logSecurityEvent("/api/translate", ip, "translate_daily_cap_exceeded");
    return Response.json(
      {
        error: `Daily translation cap reached. Try again in ${dailyCap.retryAfterSec}s.`,
      },
      { status: 429, headers: { "Retry-After": String(dailyCap.retryAfterSec) } }
    );
  }

  const bodyResult = await readBoundedJsonBody(req, MAX_TRANSLATE_BODY_BYTES);
  if (!bodyResult.ok) {
    logSecurityEvent("/api/translate", ip, bodyResult.error);
    return Response.json(
      { error: bodyResult.error },
      { status: bodyResult.status }
    );
  }

  const parsed = TranslateRequestSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    logSecurityEvent("/api/translate", ip, "schema_validation_failed");
    return Response.json(
      { error: "Invalid translation request" },
      { status: 400 }
    );
  }

  try {
    const result = await translateJapaneseToEnglish(parsed.data.text);
    if (!result.translated) {
      return Response.json(
        { error: "Translation is unavailable right now." },
        { status: 503 }
      );
    }

    return Response.json(result);
  } catch (err) {
    const publicMsg = safePublicApiError(
      "[/api/translate] Error:",
      err,
      "Failed to translate text."
    );
    return Response.json({ error: publicMsg }, { status: 500 });
  }
}
