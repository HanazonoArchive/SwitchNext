import { NextRequest } from "next/server";
import { searchGamesCatalog } from "@/lib/retrieval";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const q = searchParams.get("q") ?? "";
  const hideSlop = searchParams.get("hideSlop") !== "false";
  const limitRaw = Number(searchParams.get("limit") ?? "30");
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(200, limitRaw))
    : 30;
  const offsetRaw = Number(searchParams.get("offset") ?? "0");
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
  const sort = searchParams.get("sort") === "az" ? "az" : "quality";

  try {
    const result = await searchGamesCatalog({ q, hideSlop, limit, offset, sort });
    return Response.json(result);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to query Neon Postgres";
    return Response.json({ error: msg }, { status: 500 });
  }
}
