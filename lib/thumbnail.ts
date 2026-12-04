import type { LibraryFile } from "./types";
import { fileExtension } from "./format";

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (character) => {
    const entities: Record<string, string> = {
      "<": "&lt;",
      ">": "&gt;",
      "&": "&amp;",
      '"': "&quot;",
      "'": "&apos;"
    };
    return entities[character];
  });
}

export function fallbackThumbnail(file: LibraryFile): string {
  const extension = escapeXml(fileExtension(file.fileName));
  const label = file.kind === "video" ? "VIDEO" : file.kind === "audio" ? "AUDIO" : "DOCUMENT";
  const colors =
    file.kind === "video"
      ? ["#1e40af", "#2563eb", "#93c5fd"]
      : file.kind === "audio"
        ? ["#164e63", "#0e7490", "#67e8f9"]
        : ["#1e3a8a", "#1d4ed8", "#bfdbfe"];

  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${colors[0]}"/>
      <stop offset="1" stop-color="${colors[1]}"/>
    </linearGradient>
    <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M32 0H0V32" fill="none" stroke="#fff" stroke-opacity=".07"/>
    </pattern>
  </defs>
  <rect width="640" height="360" fill="url(#bg)"/>
  <rect width="640" height="360" fill="url(#grid)"/>
  <circle cx="540" cy="52" r="150" fill="${colors[2]}" opacity=".12"/>
  <rect x="42" y="42" width="88" height="30" rx="15" fill="#fff" fill-opacity=".16"/>
  <text x="86" y="62" text-anchor="middle" font-family="Arial,sans-serif" font-size="12" font-weight="700" fill="#fff" letter-spacing="1.5">${label}</text>
  <text x="42" y="226" font-family="Arial,sans-serif" font-size="72" font-weight="800" fill="#fff">${extension}</text>
  <text x="45" y="264" font-family="Arial,sans-serif" font-size="17" fill="#fff" fill-opacity=".78">Telegram File Library</text>
  <path d="M526 232l70 40-70 40z" fill="#fff" fill-opacity=".9"/>
</svg>`;
}
