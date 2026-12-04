export function safeInline(mimeType?: string | null): boolean {
  if (!mimeType) return false;
  return (
    mimeType.startsWith("video/") ||
    mimeType.startsWith("audio/") ||
    mimeType === "application/pdf" ||
    mimeType === "text/plain" ||
    ["image/jpeg", "image/png", "image/gif", "image/webp"].includes(mimeType)
  );
}
