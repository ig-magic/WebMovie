import "server-only";

// Helpers for the admin-only /index chat command. Only plain text is sent
// through the Bot API here (sendMessage) — actual media always goes through
// MTProto, so this does not reintroduce the 20 MB Bot API file limit.

export function isAdmin(userId: number | undefined): boolean {
  const adminId = process.env.TELEGRAM_ADMIN_ID?.trim();
  if (!adminId || !userId) return false;
  return String(userId) === adminId;
}

// The configured TELEGRAM_CHANNEL_ID looks like "-1001234567890". Private
// channel links (https://t.me/c/1234567890/42) use that same number without
// the "-100" prefix.
export function expectedChannelLinkId(): string {
  return (process.env.TELEGRAM_CHANNEL_ID || "").trim().replace(/^-100/, "");
}

export function parsePrivateChannelLink(text: string): { channelLinkId: string; messageId: number } | null {
  const match = /t\.me\/c\/(\d+)\/(\d+)/i.exec(text);
  if (!match) return null;
  const messageId = Number.parseInt(match[2], 10);
  if (!Number.isSafeInteger(messageId) || messageId < 1) return null;
  return { channelLinkId: match[1], messageId };
}

export async function sendTelegramMessage(chatId: number, text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      cache: "no-store"
    });
  } catch (error) {
    console.error("Could not send a Telegram admin message:", error);
  }
}
