import { serveLibraryFile } from "@/lib/serve-file";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return serveLibraryFile(Number.parseInt(id, 10), request, false);
}

export async function HEAD(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return serveLibraryFile(Number.parseInt(id, 10), request, false, true);
}
