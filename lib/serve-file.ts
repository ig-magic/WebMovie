import "server-only";
import { getFileById } from "./files";
import { serveTelegramFile } from "./telegram-stream";

// All media is delivered through MTProto, in 512 KiB chunks, with full HTTP
// Range support. There is no separate Bot-API download path: the Bot API's
// ~20 MB getFile limit cannot serve the large videos this site targets, so
// keeping that as a second code path was unnecessary duplication.
export async function serveLibraryFile(
  id: number,
  request: Request,
  requestedInline: boolean,
  headOnly = false
): Promise<Response> {
  const file = await getFileById(id);
  if (!file) return new Response("File not found", { status: 404 });

  try {
    return await serveTelegramFile(file, request, requestedInline, headOnly);
  } catch (error) {
    console.error("Telegram file delivery failed:", error);
    return new Response(
      "Could not deliver this file from Telegram. Check channel access and bot/API credentials.",
      { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }
}
