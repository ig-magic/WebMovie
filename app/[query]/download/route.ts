import { findBestFile } from "@/lib/files";
import { publicUrl } from "@/lib/url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function decodeQuery(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ query: string }> }
) {
  const { query: rawQuery } = await params;
  const query = decodeQuery(rawQuery).trim();
  if (!query) return new Response("Enter a file name", { status: 400 });

  const file = await findBestFile(query);
  if (!file) {
    return new Response(`No file found for "${query}"`, {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }

  return Response.redirect(publicUrl(request, `/api/files/${file.id}/download`), 302);
}
