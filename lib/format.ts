export function formatBytes(value?: number | null): string {
  if (!value || value <= 0) return "Unknown size";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  const amount = value / 1024 ** index;
  return `${amount.toFixed(index === 0 || amount >= 10 ? 0 : 1)} ${units[index]}`;
}

export function formatDuration(seconds?: number | null): string | null {
  if (!seconds || seconds < 0) return null;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hours) return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

export function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(date);
}

export function fileExtension(name: string): string {
  const clean = name.split("?")[0];
  const parts = clean.split(".");
  return parts.length > 1 ? parts.pop()!.slice(0, 6).toUpperCase() : "FILE";
}

export function safeDownloadName(name: string): string {
  return name.replace(/[\r\n"\\/]/g, "_").slice(0, 180) || "download";
}

export function contentDisposition(name: string, inline = false): string {
  const safe = safeDownloadName(name);
  const ascii = safe.replace(/[^\x20-\x7E]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}
