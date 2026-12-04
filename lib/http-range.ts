export type ResolvedRange =
  | { type: "full"; start: number; end: number }
  | { type: "partial"; start: number; end: number }
  | { type: "invalid" };

export function resolveByteRange(header: string | null, totalSize: number): ResolvedRange {
  if (!Number.isSafeInteger(totalSize) || totalSize < 1) return { type: "invalid" };
  if (!header) return { type: "full", start: 0, end: totalSize - 1 };
  if (!header.startsWith("bytes=") || header.includes(",")) return { type: "invalid" };

  const value = header.slice(6).trim();
  const match = /^(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return { type: "invalid" };

  if (!match[1]) {
    const suffixLength = Number.parseInt(match[2], 10);
    if (!Number.isSafeInteger(suffixLength) || suffixLength < 1) return { type: "invalid" };
    return {
      type: "partial",
      start: Math.max(0, totalSize - suffixLength),
      end: totalSize - 1
    };
  }

  const start = Number.parseInt(match[1], 10);
  const requestedEnd = match[2] ? Number.parseInt(match[2], 10) : totalSize - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(requestedEnd) ||
    start < 0 ||
    start >= totalSize ||
    requestedEnd < start
  ) {
    return { type: "invalid" };
  }

  return {
    type: "partial",
    start,
    end: Math.min(requestedEnd, totalSize - 1)
  };
}
