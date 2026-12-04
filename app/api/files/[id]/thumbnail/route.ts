import { getFileById } from "@/lib/files";
import { fetchTelegramFile } from "@/lib/telegram";
import { fallbackThumbnail } from "@/lib/thumbnail";
import { isDemoMode } from "@/lib/db";
import { downloadMtprotoThumbnail, useMtprotoBackend } from "@/lib/mtproto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function svgResponse(file: NonNullable<Awaited<ReturnType<typeof getFileById>>>) {
  return new Response(fallbackThumbnail(file), {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const file = await getFileById(Number.parseInt(id, 10));
  if (!file) return new Response("Not found", { status: 404 });
  if (isDemoMode()) return svgResponse(file);

  if (useMtprotoBackend()) {
    try {
      const thumbnail = await downloadMtprotoThumbnail(file.messageId);
      if (thumbnail?.length) {
        return new Response(new Uint8Array(thumbnail), {
          headers: {
            "Content-Type": "image/jpeg",
            "Cache-Control": "public, max-age=3600, s-maxage=86400",
            "X-Content-Type-Options": "nosniff"
          }
        });
      }
    } catch {
      // Fall through to the Bot API thumbnail or generated cover.
    }
  }

  if (!file.thumbFileId) return svgResponse(file);

  try {
    const response = await fetchTelegramFile(file.thumbFileId);
    const contentType = response.headers.get("content-type") || "";
    if (!response.ok || !contentType.startsWith("image/") || contentType.includes("svg")) {
      return svgResponse(file);
    }

    return new Response(response.body, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=3600, s-maxage=86400",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch {
    return svgResponse(file);
  }
}
