"""Import existing channel history into the MongoDB metadata index.

Usage:
  DATA_BACKEND=mongodb python scripts/import_telegram_mongo.py

Telegram media remains in the channel; this only stores searchable metadata.
"""

import asyncio
import os
from datetime import datetime, timezone

from dotenv import load_dotenv
from pymongo import ASCENDING, MongoClient
from telethon import TelegramClient, utils
from telethon.utils import pack_bot_file_id

from import_telegram import (  # noqa: E402
    API_HASH,
    API_ID,
    AUTH_MODE,
    BOT_TOKEN,
    CHANNEL,
    MEDIA_BACKEND,
    ROOT,
    SESSION,
    clean,
    file_kind,
    parse_group_caption,
)

load_dotenv(ROOT / ".env")
load_dotenv(ROOT / ".env.local")

MONGODB_URI = os.environ.get("MONGODB_URI", "")
MONGODB_DB = os.environ.get("MONGODB_DB", "filesathi")


async def main() -> None:
    if not API_ID or not API_HASH:
        raise SystemExit("Set TELEGRAM_API_ID and TELEGRAM_API_HASH")
    if AUTH_MODE == "bot" and not BOT_TOKEN:
        raise SystemExit("Set TELEGRAM_BOT_TOKEN, or set TELEGRAM_AUTH_MODE=user")
    if not MONGODB_URI:
        raise SystemExit("Set MONGODB_URI")
    if not CHANNEL:
        raise SystemExit("Set TELEGRAM_CHANNEL_ID")

    try:
        channel_entity = int(CHANNEL)
    except ValueError:
        channel_entity = CHANNEL

    session_name = f"{SESSION}_bot" if AUTH_MODE == "bot" else SESSION
    client = TelegramClient(session_name, API_ID, API_HASH)
    if AUTH_MODE == "bot":
        await client.start(bot_token=BOT_TOKEN)
    else:
        await client.start()
    entity = await client.get_entity(channel_entity)
    channel_id = str(utils.get_peer_id(entity))

    mongo = MongoClient(MONGODB_URI)
    collection = mongo[MONGODB_DB].telegram_files
    collection.create_index([("channel_id", ASCENDING), ("message_id", ASCENDING)], unique=True)
    collection.create_index([("created_at", -1)])
    collection.create_index([("group_key", ASCENDING), ("part_index", ASCENDING)])

    inserted = 0
    skipped = 0
    print(f"Indexing channel {channel_id} into MongoDB …")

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

        document = {
            "id": message.id,
            "channel_id": channel_id,
            "message_id": message.id,
            "file_id": file_id,
            "file_unique_id": None,
            "file_name": file_name,
            "title": title,
            "caption": caption,
            "mime_type": mime_type,
            "file_size": getattr(media_file, "size", None),
            "duration": getattr(media_file, "duration", None),
            "width": getattr(media_file, "width", None),
            "height": getattr(media_file, "height", None),
            "thumb_file_id": None,
            "kind": kind,
            "group_key": (group or {}).get("group_key"),
            "part_index": (group or {}).get("part_index"),
            "part_count": (group or {}).get("part_count"),
            "original_file_name": (group or {}).get("original_file_name"),
            "original_mime_type": (group or {}).get("original_mime_type"),
            "original_file_size": (group or {}).get("original_file_size"),
            "created_at": message.date,
            "indexed_at": datetime.now(timezone.utc),
        }
        collection.update_one(
            {"channel_id": channel_id, "message_id": message.id},
            {"$set": document},
            upsert=True,
        )
        inserted += 1
        if inserted % 50 == 0:
            print(f"Indexed {inserted} files …")

    await client.disconnect()
    mongo.close()
    print(f"Done. Indexed/updated {inserted} files; skipped {skipped} unsupported items.")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nImport stopped. Already-imported rows are saved; run again to resume/update.")
