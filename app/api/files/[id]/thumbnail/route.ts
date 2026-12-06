import { getFileById } from "@/lib/files";
import { fallbackThumbnail } from "@/lib/thumbnail";
import { downloadTelegramThumbnail } from "@/lib/telegram-client";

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

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const file = await getFileById(Number.parseInt(id, 10));
  if (!file) return new Response("Not found", { status: 404 });

  try {
    const thumbnail = await downloadTelegramThumbnail(file.messageId);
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
    // Fall through to the generated cover below.
  }

  return svgResponse(file);
}
