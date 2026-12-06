# FileSathi — Telegram File Library

Search, stream, and download files/videos from a private Telegram channel
through a clean website, built with Next.js. Media always stays on Telegram;
the site only resolves a search to the right message and streams it through
MTProto in 512 KiB chunks with full HTTP Range support.

## How it works

1. **Index** — your bot reads posts from your private Telegram channel.
   - With `DATA_BACKEND=mongodb` (recommended): metadata is stored in
     MongoDB ahead of time — fast, indexed search at any channel size.
     New posts are indexed instantly via the Telegram webhook; history is
     backfilled once with `scripts/import_to_mongo.py`.
   - With `DATA_BACKEND=telegram` (no database): the site scans the channel
     live through the bot each time, bounded by a time budget. Simpler to
     set up, slower on large channels.
2. **Search** — typing a query calls `/api/search`, which looks the file up
   (MongoDB or a live scan) and returns its Telegram message ID.
3. **Stream/download** — `/api/files/{id}/stream` and
   `/api/files/{id}/download` fetch the bytes straight from Telegram via
   MTProto (`telegram`/GramJS), never through the 20 MB-limited Bot API.
   Files larger than Telegram's per-message limit are split across several
   messages on upload and transparently stitched back together on
   stream/download.

The homepage is a search-only landing page by default — no file/video
listing or stats query runs on every visit, so it always loads instantly.
Set `HOMEPAGE_SHOW_LIBRARY=true` to show a browsable "Latest uploads" grid
with stats cards instead.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Search landing page (or library grid, if enabled) |
| `/search?q=...` | Search results page |
| `/{query}` | Search results page for a raw query path |
| `/{query}/stream` | Redirects to the best-matching file's stream URL |
| `/{query}/download` | Redirects to the best-matching file's download URL |
| `/api/search?q=...` | JSON search API |
| `/api/files/{id}/stream` | Streams a file by Telegram message ID (Range-aware) |
| `/api/files/{id}/download` | Downloads a file by Telegram message ID |
| `/api/files/{id}/thumbnail` | Thumbnail (Telegram's if present, else a generated cover) |
| `/api/telegram/webhook` | Telegram Bot API webhook — indexes new channel posts, and handles admin DM commands (`/index`, `/status`) |
| `/api/health` | Health check for Render |

## Setup

```bash
npm ci
cp .env.example .env.local   # fill in real values
npm run dev
```

### 1. Create a bot and channel

1. Create a bot with [@BotFather](https://t.me/BotFather) and copy its token
   into `TELEGRAM_BOT_TOKEN`.
2. Add the bot as an **admin** of your private channel.
3. Set `TELEGRAM_CHANNEL_ID` to the channel's numeric ID (e.g. `-1001234567890`).

### 2. Get MTProto credentials

Large-file delivery needs the Telegram API, not just the Bot API:

1. Go to <https://my.telegram.org> → **API development tools**.
2. Create an app and copy `TELEGRAM_API_ID` / `TELEGRAM_API_HASH`.
3. Leave `TELEGRAM_AUTH_MODE=bot` (default) — no user session or OTP login
   is needed; the bot token itself authenticates the MTProto client,
   the same approach as the open-source FileToLink bot.

### 3. Choose a data backend

**MongoDB (recommended):**

```bash
DATA_BACKEND=mongodb
MONGODB_URI=mongodb+srv://USER:PASSWORD@HOST/
MONGODB_DB=filesathi
```

Backfill history once:

```bash
pip install -r scripts/requirements.txt
python scripts/import_to_mongo.py
```

Or, without touching a terminal at all, DM the bot from your admin account
(see "Admin chat commands" below):

```
/index https://t.me/c/1234567890/4521
```

**Telegram-only (no database):**

```bash
DATA_BACKEND=telegram
TELEGRAM_INDEX_LIMIT=2000        # how many recent message IDs to scan
```

### 4. Admin chat commands

Set `TELEGRAM_ADMIN_ID` to your own numeric Telegram user ID (message
[@userinfobot](https://t.me/userinfobot) to find it). Only this user can DM
the bot:

| Command | Effect |
| --- | --- |
| `/index <private channel link>` | Backfills every message from 1 up to that link's message ID into MongoDB (requires `DATA_BACKEND=mongodb`) |
| `/status` | Reports progress of the current/last index job |

Get the link by opening the channel's **last** post in Telegram Desktop/Web
and choosing "Copy Message Link" — it looks like
`https://t.me/c/1234567890/4521`. Indexing runs in the background and the
bot posts progress updates and a final "Done" message back to the same chat.
It only works while the Render service stays awake, so avoid starting a
large backfill right before the free plan would spin the service down from
inactivity.

### 5. Point the webhook at your deployment

```bash
TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... \
  node scripts/set-webhook.mjs https://your-app.onrender.com
```

### 6. Upload large files with automatic splitting

```bash
python scripts/upload_large_file.py /path/to/movie.mkv "Movie Title"
```

Files bigger than `TELEGRAM_PART_SIZE_MB` (default 1900 MiB) are split into
multiple tagged messages; the site reassembles them transparently when
streaming or downloading.

## Deploying to Render

`render.yaml` is included — in the Render dashboard choose **New → Blueprint**
and point it at this repository, then fill in the `sync: false` environment
variables (bot token, channel ID, webhook secret, API ID/hash, Mongo URI,
site URL) in the Render dashboard. The health check path is `/api/health`.

## Project layout

```
app/                     Next.js routes (App Router)
components/              UI components
lib/
  env.ts                 Single source of truth for backend/config decisions
  files.ts               Public data API (list/search/getById/stats)
  mongo-client.ts         MongoDB connection
  mongo-files.ts          MongoDB-indexed metadata store
  telegram-client.ts      MTProto client (GramJS), bot-token by default
  telegram-scan.ts        Live bounded channel scan (DATA_BACKEND=telegram)
  telegram-stream.ts      MTProto streaming: Range support, 512 KiB chunks,
                          split-file reassembly
  telegram-webhook-payload.ts  Bot API webhook JSON parsing
  serve-file.ts           Stream/download response assembly
  group-caption.ts        Split-file part tagging scheme
scripts/
  import_to_mongo.py      Backfill channel history into MongoDB
  upload_large_file.py    Split + upload large files with part tagging
  set-webhook.mjs          Configure the Telegram webhook
  create-session.mjs       Optional: generate TELEGRAM_SESSION for user mode
```
