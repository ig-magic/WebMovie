"""Import existing channel posts into the FileSathi PostgreSQL index.

Run locally, not on Vercel. Telegram's Bot API cannot read channel history, so this
uses a Telethon *user* session. Use it only for a channel you own or administer.

New posts are indexed automatically by the website's Telegram webhook.
"""

import asyncio
import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from telethon import TelegramClient, utils
from telethon.utils import pack_bot_file_id

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
load_dotenv(ROOT / ".env.local")

API_ID = int(os.environ.get("TELEGRAM_API_ID", "0"))
API_HASH = os.environ.get("TELEGRAM_API_HASH", "")
BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")
AUTH_MODE = os.environ.get("TELEGRAM_AUTH_MODE", "bot").lower()
DATABASE_URL = os.environ.get("DATABASE_URL", "")
CHANNEL = os.environ.get("TELEGRAM_CHANNEL_ID", "")
SESSION = os.environ.get("TELETHON_SESSION", str(ROOT / "filesathi_import"))
MEDIA_BACKEND = os.environ.get("MEDIA_BACKEND", "bot").lower()


def clean(value: str, limit: int = 180) -> str:
    return " ".join((value or "").split())[:limit]


def b64decode(value: str) -> str:
    import base64

    try:
        return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)).decode("utf-8")
    except Exception:
        return ""


def parse_group_caption(caption):
    if not caption:
        return None
    line = next((item for item in caption.splitlines() if item.startswith("FSGROUP1|")), None)
    if not line:
        return None
    parts = line.split("|")
    if len(parts) < 8:
        return None
    try:
        return {
            "group_key": parts[1],
            "part_index": int(parts[2]),
            "part_count": int(parts[3]),
            "original_file_size": int(parts[4]),
            "original_file_name": b64decode(parts[5])[:240],
            "original_mime_type": b64decode(parts[6])[:120],
            "title": b64decode("|".join(parts[7:]))[:180],
        }
    except (ValueError, IndexError):
        return None


def file_kind(message, mime_override=None) -> str:
    mime = mime_override or getattr(message.file, "mime_type", None) or ""
    if (not mime_override and getattr(message, "video", None)) or mime.startswith("video/"):
        return "video"
    if (
        (not mime_override and (getattr(message, "audio", None) or getattr(message, "voice", None)))
        or mime.startswith("audio/")
    ):
        return "audio"
    return "document"


async def main() -> None:
    if not API_ID or not API_HASH:
        raise SystemExit("Set TELEGRAM_API_ID and TELEGRAM_API_HASH from my.telegram.org")
    if AUTH_MODE == "bot" and not BOT_TOKEN:
        raise SystemExit("Set TELEGRAM_BOT_TOKEN, or set TELEGRAM_AUTH_MODE=user for history import")
    if not DATABASE_URL:
        raise SystemExit("Set DATABASE_URL")
    if not CHANNEL:
        raise SystemExit("Set TELEGRAM_CHANNEL_ID (for example -1001234567890)")

    try:
        channel_entity = int(CHANNEL)
    except ValueError:
        channel_entity = CHANNEL

    session_name = f"{SESSION}_bot" if AUTH_MODE == "bot" else SESSION
    client = TelegramClient(session_name, API_ID, API_HASH)
    if AUTH_MODE == "bot":
        await client.start(bot_token=BOT_TOKEN)
    else:
        await client.start()  # First user run asks for phone, code, and optional 2FA.
    entity = await client.get_entity(channel_entity)
    channel_id = str(utils.get_peer_id(entity))

    inserted = 0
    skipped = 0
    print(f"Indexing channel {channel_id} …")

    with psycopg.connect(DATABASE_URL, autocommit=True) as connection:
        with connection.cursor() as cursor:
            async for message in client.iter_messages(entity, reverse=True):
                if not message or not getattr(message, "file", None):
                    continue

                media_file = message.file
                physical_name = clean(
                    getattr(media_file, "name", None)
                    or f"telegram-file-{message.id}{getattr(media_file, 'ext', '') or ''}"
                )
                caption = (message.message or "").strip() or None
                group = parse_group_caption(caption)

                if MEDIA_BACKEND == "mtproto":
                    file_id = f"mtproto:{channel_id}:{message.id}"
                else:
                    try:
                        file_id = pack_bot_file_id(message.media)
                    except Exception:
                        file_id = None
                    if not file_id:
                        skipped += 1
                        continue

                file_name = clean((group or {}).get("original_file_name") or physical_name)
                title = clean(
                    (group or {}).get("title")
                    or (caption or "").split("\n")[0]
                    or file_name.rsplit(".", 1)[0]
                )
                mime_type = (group or {}).get("original_mime_type") or getattr(media_file, "mime_type", None)
                kind = file_kind(message, (group or {}).get("original_mime_type"))

                cursor.execute(
                    """
                    INSERT INTO telegram_files (
                        channel_id, message_id, file_id, file_name, title, caption,
                        mime_type, file_size, duration, width, height, kind,
                        group_key, part_index, part_count, original_file_name,
                        original_mime_type, original_file_size, created_at, indexed_at
                    ) VALUES (
                        %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                        %s, %s, %s, %s, %s, %s, %s, NOW()
                    )
                    ON CONFLICT (channel_id, message_id) DO UPDATE SET
                        file_id = EXCLUDED.file_id,
                        file_name = EXCLUDED.file_name,
                        title = EXCLUDED.title,
                        caption = EXCLUDED.caption,
                        mime_type = EXCLUDED.mime_type,
                        file_size = EXCLUDED.file_size,
                        duration = EXCLUDED.duration,
                        width = EXCLUDED.width,
                        height = EXCLUDED.height,
                        kind = EXCLUDED.kind,
                        group_key = EXCLUDED.group_key,
                        part_index = EXCLUDED.part_index,
                        part_count = EXCLUDED.part_count,
                        original_file_name = EXCLUDED.original_file_name,
                        original_mime_type = EXCLUDED.original_mime_type,
                        original_file_size = EXCLUDED.original_file_size,
                        indexed_at = NOW()
                    """,
                    (
                        channel_id,
                        message.id,
                        file_id,
                        file_name,
                        title,
                        caption,
                        mime_type,
                        getattr(media_file, "size", None),
                        getattr(media_file, "duration", None),
                        getattr(media_file, "width", None),
                        getattr(media_file, "height", None),
                        kind,
                        (group or {}).get("group_key"),
                        (group or {}).get("part_index"),
                        (group or {}).get("part_count"),
                        (group or {}).get("original_file_name"),
                        (group or {}).get("original_mime_type"),
                        (group or {}).get("original_file_size"),
                        message.date,
                    ),
                )
                inserted += 1
                if inserted % 50 == 0:
                    print(f"Indexed {inserted} files …")

    await client.disconnect()
    print(f"Done. Indexed/updated {inserted} files; skipped {skipped} unsupported items.")
    print("Note: imported posts use generated cover thumbnails. New webhook posts use Telegram thumbnails.")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nImport stopped. Already-imported rows are saved; run again to resume/update.")
