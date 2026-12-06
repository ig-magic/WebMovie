#!/usr/bin/env node
// Generates a TELEGRAM_SESSION string for TELEGRAM_AUTH_MODE="user".
// Only needed if you want full-history search without MongoDB, beyond what
// the default bot-token mode can scan. Most setups do NOT need this —
// TELEGRAM_AUTH_MODE="bot" (the default) needs no session string at all.
//
// Usage:
//   TELEGRAM_API_ID=... TELEGRAM_API_HASH=... node scripts/create-session.mjs
// You will be prompted once for your phone number, the login code Telegram
// sends you, and your 2FA password if you have one. Save the printed string
// as TELEGRAM_SESSION — it does not need to be regenerated on restarts.

import { createInterface } from "node:readline/promises";
import { TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions/index.js";

const apiId = Number.parseInt(process.env.TELEGRAM_API_ID || "", 10);
const apiHash = process.env.TELEGRAM_API_HASH || "";

if (!apiId || !apiHash) {
  console.error("Set TELEGRAM_API_ID and TELEGRAM_API_HASH first.");
  process.exit(1);
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = (question) => rl.question(question);

const client = new TelegramClient(new StringSession(""), apiId, apiHash, { connectionRetries: 5 });

await client.start({
  phoneNumber: async () => ask("Phone number (with country code): "),
  password: async () => ask("2FA password (leave empty if none): "),
  phoneCode: async () => ask("Login code from Telegram: "),
  onError: (error) => console.error(error)
});

console.log("\nTELEGRAM_SESSION=" + client.session.save());
console.log("\nSave this value as TELEGRAM_SESSION and set TELEGRAM_AUTH_MODE=user.");
rl.close();
await client.disconnect();
