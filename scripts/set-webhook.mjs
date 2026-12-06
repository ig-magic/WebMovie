#!/usr/bin/env node
// Points your Telegram bot's webhook at the deployed site.
//
// Usage:
//   TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... \
//     node scripts/set-webhook.mjs https://your-app.onrender.com

const siteUrl = process.argv[2];
const botToken = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

if (!siteUrl || !botToken || !secret) {
  console.error(
    "Usage: TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... node scripts/set-webhook.mjs <site-url>"
  );
  process.exit(1);
}

const webhookUrl = new URL("/api/telegram/webhook", siteUrl).toString();

const response = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ["channel_post", "edited_channel_post", "message"]
  })
});

const data = await response.json();
console.log(data);
if (!data.ok) process.exit(1);
console.log(`Webhook set to ${webhookUrl}`);
