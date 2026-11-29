import { z } from "zod";
import { translateJapaneseToEnglish } from "@/lib/translate";

const TranslateRequestSchema = z.object({
  text: z.string().trim().min(1).max(2000),
});

export async function POST(req: Request): Promise<Response> {
  try {
    const body = await req.json();
    const parsed = TranslateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid translation request" },
        { status: 400 }
      );
    }

    const result = await translateJapaneseToEnglish(parsed.data.text);
    if (!result.translated) {
      return Response.json(
        { error: "Translation is unavailable right now." },
        { status: 503 }
      );
    }

    return Response.json(result);
  } catch (err) {
    console.error("[/api/translate] Error:", err);
    return Response.json(
      { error: "Failed to translate text." },
      { status: 500 }
    );
  }
}
