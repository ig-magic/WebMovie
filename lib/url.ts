import "server-only";

export function publicUrl(request: Request, path: string): URL {
  const configured =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.RENDER_EXTERNAL_URL?.trim() ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "");
  if (configured) return new URL(path, configured.endsWith("/") ? configured : `${configured}/`);

  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  const localHost = host?.includes("localhost") || host?.startsWith("127.");
  const protocol = request.headers.get("x-forwarded-proto") || (localHost ? "http" : "https");
  if (host) return new URL(path, `${protocol}://${host}`);
  return new URL(path, request.url);
}
