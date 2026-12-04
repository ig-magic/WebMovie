import { NextResponse } from "next/server";
import { searchFiles } from "@/lib/files";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") || "").trim();
  const requestedLimit = Number.parseInt(searchParams.get("limit") || "50", 10);
  const limit = Number.isFinite(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 50;

  if (!query) return NextResponse.json({ files: [] });

  try {
    const files = await searchFiles(query, limit);
    return NextResponse.json({ files }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Search failed:", error);
    return NextResponse.json({ error: "Search is temporarily unavailable" }, { status: 500 });
  }
}
