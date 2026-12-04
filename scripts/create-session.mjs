import fs from "node:fs/promises";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions";

const apiId = Number.parseInt(process.env.TELEGRAM_API_ID || "", 10);
const apiHash = process.env.TELEGRAM_API_HASH || "";

if (!apiId || !apiHash) {
  console.error("Set TELEGRAM_API_ID and TELEGRAM_API_HASH first.");
  console.error("Run with: node --env-file=.env.local scripts/create-session.mjs");
  process.exit(1);
}

const rl = readline.createInterface({ input, output });
const client = new TelegramClient(new StringSession(""), apiId, apiHash, {
  connectionRetries: 5
});

try {
  await client.start({
    phoneNumber: async () => (await rl.question("Phone number with country code: ")).trim(),
    phoneCode: async () => (await rl.question("Telegram login code: ")).trim(),
    password: async () => (await rl.question("2FA password (leave blank if none): ")).trim(),
    onError: (error) => console.error("Login error:", error.message)
  });

  const session = client.session.save();
  const target = path.resolve(process.cwd(), ".telegram-session");
  await fs.writeFile(target, session, { mode: 0o600 });
  console.log(`\nAuthorized. Session saved to ${target}`);
  console.log("Copy its contents into TELEGRAM_SESSION in .env.local or Render.");
  console.log("Keep this session secret: it grants access to your Telegram account.");
} finally {
  rl.close();
  await client.disconnect();
}
