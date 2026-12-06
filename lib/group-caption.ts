// Files larger than Telegram's per-message upload limit are split into
// multiple messages before upload. Each part's caption carries a small
// machine-readable tag (first line starting with "FSGROUP1|") so the site can
// recombine the parts into one logical file for streaming/downloading.
export type GroupCaption = {
  groupKey: string;
  partIndex: number;
  partCount: number;
  originalFileSize: number;
  originalFileName: string;
  originalMimeType: string;
  title: string;
};

function decode(value: string): string {
  try {
    return Buffer.from(value, "base64url").toString("utf8");
  } catch {
    return "";
  }
}

function encode(value: string): string {
  return Buffer.from(value || "", "utf8").toString("base64url");
}

export function parseGroupCaption(caption?: string | null): GroupCaption | null {
  if (!caption) return null;
  const line = caption.split("\n").find((value) => value.startsWith("FSGROUP1|"));
  if (!line) return null;
  const parts = line.trim().split("|");
  if (parts.length < 8) return null;

  const groupKey = parts[1];
  const partIndex = Number.parseInt(parts[2], 10);
  const partCount = Number.parseInt(parts[3], 10);
  const originalFileSize = Number.parseInt(parts[4], 10);
  if (
    !/^[a-f0-9]{16,64}$/i.test(groupKey) ||
    !Number.isInteger(partIndex) ||
    !Number.isInteger(partCount) ||
    partIndex < 0 ||
    partCount < 1 ||
    partIndex >= partCount ||
    !Number.isSafeInteger(originalFileSize) ||
    originalFileSize < 1
  ) {
    return null;
  }

  return {
    groupKey,
    partIndex,
    partCount,
    originalFileSize,
    originalFileName: decode(parts[5]).slice(0, 240),
    originalMimeType: decode(parts[6]).slice(0, 120),
    title: decode(parts.slice(7).join("|")).slice(0, 180)
  };
}

export function formatGroupCaption(input: GroupCaption): string {
  return [
    "FSGROUP1",
    input.groupKey,
    String(input.partIndex),
    String(input.partCount),
    String(input.originalFileSize),
    encode(input.originalFileName),
    encode(input.originalMimeType),
    encode(input.title)
  ].join("|");
}
