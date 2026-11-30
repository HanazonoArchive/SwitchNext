import { createHash } from "node:crypto";
import { getCachedJson, setCachedJson } from "./rateLimit";
import { sanitizeTextInput } from "./security/inputSanitizer";

async function fetchGoogleFreeTranslate(text: string): Promise<string | null> {
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=en&dt=t&q=${encodeURIComponent(
      text.slice(0, 1800)
    )}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
    const joined = (data[0] as unknown[])
      .map((chunk) =>
        Array.isArray(chunk) && typeof chunk[0] === "string" ? chunk[0] : ""
      )
      .join("")
      .trim();
    return joined || null;
  } catch {
    return null;
  }
}

async function fetchMyMemoryTranslate(text: string): Promise<string | null> {
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
      text.slice(0, 500)
    )}&langpair=ja|en`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    };
    if (data.responseStatus && data.responseStatus >= 400) return null;
    const translated = data.responseData?.translatedText?.trim() ?? "";
    return translated || null;
  } catch {
    return null;
  }
}

export async function translateJapaneseToEnglish(text: string): Promise<{
  translated: string | null;
  cached: boolean;
}> {
  const cleaned = sanitizeTextInput(text, 2000, { allowNewlines: true });
  if (!cleaned) return { translated: null, cached: false };

  const cacheKey = `tr:${createHash("sha256").update(cleaned).digest("hex")}`;
  const cached = await getCachedJson<{ translated: string }>(cacheKey);
  if (cached?.translated) {
    return { translated: cached.translated, cached: true };
  }

  const translated =
    (await fetchGoogleFreeTranslate(cleaned)) ??
    (await fetchMyMemoryTranslate(cleaned));

  if (!translated) {
    return { translated: null, cached: false };
  }

  await setCachedJson(cacheKey, { translated }, 720);
  return { translated, cached: false };
}
