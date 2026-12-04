# FileSathi — Telegram File Library (Render + MTProto)

A searchable website for files in a private Telegram channel. It supports normal files, large videos, HTTP Range streaming, and multi-part files that are joined back into one download.

**Render is the recommended host.** A Render web service runs a persistent Node server, which is a better fit for long downloads than a short-lived serverless function.

**Default `telegram` data mode needs no database.** The website searches channel history through MTProto, takes the matching message ID, and creates stream/download links directly—similar to FileToLink. PostgreSQL is optional for very large libraries.

## What changed

- `render.yaml` Blueprint for Render
- **No-database mode**: search Telegram, read the message ID, and create website links on demand
- Optional PostgreSQL mode for faster indexing of very large channels
- MTProto media backend using `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, and `TELEGRAM_BOT_TOKEN`—the same bot-auth model used by FileToLink
- **No user session string required** for normal bot mode; the library creates an internal session automatically
- Optional user-session mode for account-only operations such as history imports that Telegram does not expose to bots
- 512 KiB Telegram chunks streamed through the website without saving the full file to disk
- HTTP `Range` support for video seeking, resumable downloads, and chunk requests
- Multi-part upload/download for files larger than Telegram's single-file limit
- Original filename, MIME type, and total size restored when parts are streamed
- Bot API mode remains available for small files

## Understand the limits

Using API ID/hash **does not make Telegram storage unlimited**.

- The hosted Bot API `getFile` method is normally limited to 20 MB.
- MTProto bot authentication avoids that Bot API download restriction. This is the approach used by the linked FileToLink project.
- Telegram still has a **per-file upload limit** (commonly 2 GiB; eligible Premium accounts can upload larger files, commonly up to 4 GiB).
- A single Telegram message cannot contain a file above your account's limit.
- For a larger video, `upload_large_file.py` splits it into parts, uploads the parts, and stores a group manifest in PostgreSQL. The website then streams those parts sequentially as **one continuous file**.

The default part size is **1900 MiB** for compatibility. If your account supports 4 GiB uploads, you can test `--part-size-mb 3900`; keep some headroom below the exact limit.

## Architecture

1. In the default `telegram` data mode, the website searches/reads channel history through MTProto.
2. The matching Telegram **message ID** becomes the website link ID: `/api/files/{messageId}/download`.
3. The home page and search results are cached in memory briefly (`TELEGRAM_INDEX_CACHE_SECONDS`, default 60 seconds).
4. In `mtproto` media mode, the Render server authenticates as your bot and fetches message media.
5. Downloads are streamed in 512 KiB Telegram chunks. The complete file is never buffered in memory or written to disk.
6. Browser `Range` requests are translated into Telegram byte offsets. For grouped files, ranges are mapped across part boundaries.
7. Optional `postgres` or `mongodb` data mode stores metadata in a database for faster search on very large libraries. Media still comes from Telegram.

## 1. Telegram credentials

1. Open <https://my.telegram.org> → **API development tools**.
2. Create an app and copy `api_id` and `api_hash`.
3. Create a bot with BotFather and copy its token.
4. Add the bot as an administrator of the private channel. Grant **Post Messages** if you want the split-upload script to publish parts.

The bot token is used for MTProto media access and webhook indexing. **No personal Telegram user session is needed for normal operation.** This is the same basic approach as the linked FileToLink bot: Pyrogram/GramJS creates its internal session automatically, so you do not create or upload a user session string.

Never commit API credentials, bot tokens, or session strings.

## 2. Local setup

```bash
cp .env.example .env.local
npm install
```

Fill in:

```env
DATA_BACKEND=telegram
TELEGRAM_API_ID=123456
TELEGRAM_API_HASH=your_api_hash
TELEGRAM_BOT_TOKEN=123456:your_bot_token
TELEGRAM_CHANNEL_ID=-1001234567890
TELEGRAM_AUTH_MODE=bot
MEDIA_BACKEND=mtproto
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

No `DATABASE_URL` and no `TELEGRAM_SESSION` are required in this default mode.

For the optional user-auth mode, set `TELEGRAM_AUTH_MODE=user` and generate a session:

```bash
node --env-file=.env.local scripts/create-session.mjs
cat .telegram-session
```

Copy the file contents into `TELEGRAM_SESSION`. This session grants account access—treat it like a password. The generated file is gitignored.

### Optional database mode

For a very large library, metadata can be stored in PostgreSQL or MongoDB. Media files still remain on Telegram.

**PostgreSQL:**

```env
DATA_BACKEND=postgres
DATABASE_URL=postgresql://...
```

Run `schema.sql` once. For a database created with the older version, run `migration-002-mtproto-groups.sql`.

**MongoDB:**

```env
DATA_BACKEND=mongodb
MONGODB_URI=mongodb+srv://USER:PASSWORD@HOST/
MONGODB_DB=filesathi
```

No manual collection setup is needed; indexes are created automatically. New webhook posts are written to the `telegram_files` collection. For old history, run:

```bash
DATA_BACKEND=mongodb python scripts/import_telegram_mongo.py
```

Start the site:

```bash
npm run dev
```

For a UI-only demo, set `DEMO_MODE=true`; no Telegram credentials are needed.

## 3. Index existing channel files

**No import is needed in the default `telegram` data mode.** The website reads existing channel history directly and caches it briefly.

For optional `postgres` data mode, the included Telethon importer tries the same bot authentication first:

```bash
python -m venv .venv
source .venv/bin/activate       # Windows: .venv\Scripts\activate
pip install -r scripts/requirements.txt
python scripts/import_telegram.py
```

Telegram does not expose every history method to bots. If bot-mode history import is rejected, set `TELEGRAM_AUTH_MODE=user` and run `scripts/create-session.mjs` once. The importer then asks for your phone, login code, and optional 2FA password.

With `MEDIA_BACKEND=mtproto`, imported rows use channel/message IDs, so files above 20 MB do not depend on Bot API file IDs.

## 4. Upload a file larger than Telegram's single-file limit

Run this locally, where the source file is available. In the default bot mode it uses `TELEGRAM_BOT_TOKEN`; no user session is needed. The bot must be a channel admin with **Post Messages** permission.

```bash
python scripts/upload_large_file.py "/path/to/large-video.mkv" \
  --title "Large Video"
```

For an account that supports larger single uploads:

```bash
python scripts/upload_large_file.py "/path/to/large-video.mkv" \
  --part-size-mb 3900
```

What the script does:

- Splits the source into byte ranges without loading it all into memory
- Uploads each part to the configured channel
- Writes a `FSGROUP1|…` manifest caption
- Inserts all parts into PostgreSQL as one library item
- Saves a local resume file after every uploaded part
- Re-running the same command resumes an interrupted upload
- Deletes temporary parts after a successful upload unless `--keep-parts` is used

The website displays one item. `/download`, `/stream`, and HTTP Range requests work across the complete joined file.

## 5. Deploy on Render

### Blueprint

1. Push this project to GitHub/GitLab.
2. In Render, choose **New → Blueprint** and select the repository.
3. Render reads `render.yaml`.
4. Fill the requested secret environment variables.
5. Deploy. The health check is `/api/health`.

Set `NEXT_PUBLIC_SITE_URL` to the final URL, for example `https://filesathi.onrender.com`. Render also exposes `RENDER_EXTERNAL_URL`, which the app can use as a fallback.

### Manual web service

- Runtime: Node
- Build: `npm ci && npm run build`
- Start: `npm start`
- Health check: `/api/health`
- Node: 20+
- Add all variables from `.env.example`

The start command binds to `0.0.0.0` and uses Render's `PORT`.

## 6. Automatic indexing of new posts

Set these variables:

```env
TELEGRAM_BOT_TOKEN=123456:...
TELEGRAM_WEBHOOK_SECRET=long-random-string
```

Then run:

```bash
node --env-file=.env.local scripts/set-webhook.mjs
```

The script uses `NEXT_PUBLIC_SITE_URL` or `RENDER_EXTERNAL_URL` and registers:

```text
https://YOUR_DOMAIN/api/telegram/webhook
```

In the default `telegram` data mode, the webhook is optional—it simply clears the in-memory cache so new posts appear immediately. Without it, new posts appear after `TELEGRAM_INDEX_CACHE_SECONDS` (60 seconds by default).

In `postgres` data mode, the webhook writes new metadata to the database. If you skip it, re-run `python scripts/import_telegram.py` to index new posts.

## URL/API reference

| Endpoint | Purpose |
| --- | --- |
| `/` | Home page with all visible files/groups |
| `/?kind=video` | Video-only listing |
| `/{query}` | Search results |
| `/{query}/download` | Best match, continuous download |
| `/{query}/stream` | Best match, inline stream |
| `/api/search?q=notes&limit=10` | JSON search |
| `/api/files/{id}/download` | Exact file/group download |
| `/api/files/{id}/stream` | Exact file/group stream |
| `/api/files/{id}/thumbnail` | Telegram thumbnail or generated cover |
| `/api/telegram/webhook` | Secured Telegram webhook |
| `/api/health` | Render health check |

Examples:

```bash
curl -L "https://files.example.com/STET%20Paper/download" -o paper.pdf
curl -L -H "Range: bytes=1048576-2097151" \
  "https://files.example.com/api/files/42/stream"
```

Multi-range requests are intentionally rejected; browsers and download managers use single ranges.

## Production notes

- The site is public by default. Add authentication if visitors should not access the files.
- Add rate limiting and monitor Render bandwidth.
- A single Render instance keeps one MTProto connection. Scale horizontally only after adding shared session/connection handling.
- Telegram may apply flood waits or disconnect abusive/high-concurrency usage.
- Bot mode creates an internal in-memory MTProto session from the bot token. You do not need to upload a session file to Render.
- If you use the same bot as FileToLink, both services can authenticate, but a separate bot is recommended for independent rate limits and webhook management.
- Keep `.env*`, `.telegram-session`, `*.session`, and upload resume files secret.
- Vercel configuration is still present for small-file/frontend use, but Render is recommended for large or long-running streams.
