"""Upload a large file to Telegram, splitting it into resumable parts when needed.

Examples:
  python scripts/upload_large_file.py ./movie.mkv --title "My movie"
  python scripts/upload_large_file.py ./movie.mkv --part-size-mb 3900

Use --part-size-mb 3900 only on an account that can upload files that large.
The website joins the parts back into one download/stream, including HTTP Range requests.
"""

import argparse
import asyncio
import base64
import json
import math
import mimetypes
import os
import shutil
import tempfile
import uuid
from contextlib import ExitStack
from datetime import datetime, timezone
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from telethon import TelegramClient, utils

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
load_dotenv(ROOT / ".env.local")

API_ID = int(os.environ.get("TELEGRAM_API_ID", "0"))
API_HASH = os.environ.get("TELEGRAM_API_HASH", "")
BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")
AUTH_MODE = os.environ.get("TELEGRAM_AUTH_MODE", "bot").lower()
DATA_BACKEND = os.environ.get("DATA_BACKEND", "telegram").lower()
DATABASE_URL = os.environ.get("DATABASE_URL", "")
MONGODB_URI = os.environ.get("MONGODB_URI", "")
MONGODB_DB = os.environ.get("MONGODB_DB", "filesathi")
CHANNEL = os.environ.get("TELEGRAM_CHANNEL_ID", "")
SESSION = os.environ.get("TELETHON_SESSION", str(ROOT / "filesathi_import"))


def b64(value: str) -> str:
    return base64.urlsafe_b64encode((value or "").encode("utf-8")).decode("ascii").rstrip("=")


def group_caption(group_key, index, count, total_size, file_name, mime_type, title):
    return "|".join(
        [
            "FSGROUP1",
            group_key,
            str(index),
            str(count),
            str(total_size),
            b64(file_name[:240]),
            b64(mime_type[:120]),
            b64(title[:180]),
        ]
    )


def kind_for(mime_type: str) -> str:
    if mime_type.startswith("video/"):
        return "video"
    if mime_type.startswith("audio/"):
        return "audio"
    return "document"


def copy_range(source: Path, target: Path, start: int, length: int) -> None:
    remaining = length
    with source.open("rb") as src, target.open("wb") as dst:
        src.seek(start)
        while remaining:
            chunk = src.read(min(8 * 1024 * 1024, remaining))
            if not chunk:
                break
            dst.write(chunk)
            remaining -= len(chunk)
    if remaining:
        raise IOError(f"Could not read the complete part at offset {start}")


def upsert_part(cursor, values):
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
            kind = EXCLUDED.kind,
            group_key = EXCLUDED.group_key,
            part_index = EXCLUDED.part_index,
            part_count = EXCLUDED.part_count,
            original_file_name = EXCLUDED.original_file_name,
            original_mime_type = EXCLUDED.original_mime_type,
            original_file_size = EXCLUDED.original_file_size,
            indexed_at = NOW()
        """,
        values,
    )


def upsert_mongo_part(collection, values):
    keys = (
        "channel_id", "message_id", "file_id", "file_name", "title", "caption",
        "mime_type", "file_size", "duration", "width", "height", "kind",
        "group_key", "part_index", "part_count", "original_file_name",
        "original_mime_type", "original_file_size", "created_at",
    )
    document = dict(zip(keys, values))
    document["indexed_at"] = datetime.now(timezone.utc)
    collection.update_one(
        {"channel_id": document["channel_id"], "message_id": document["message_id"]},
        {"$set": document},
        upsert=True,
    )


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--title", default="")
    parser.add_argument(
        "--part-size-mb",
        type=int,
        default=int(os.environ.get("TELEGRAM_PART_SIZE_MB", "1900")),
    )
    parser.add_argument("--keep-parts", action="store_true")
    args = parser.parse_args()

    source = args.file.expanduser().resolve()
    if not source.is_file():
        raise SystemExit(f"File not found: {source}")
    if not API_ID or not API_HASH:
        raise SystemExit("Set TELEGRAM_API_ID and TELEGRAM_API_HASH")
    if AUTH_MODE == "bot" and not BOT_TOKEN:
        raise SystemExit("Set TELEGRAM_BOT_TOKEN for bot authentication")
    if not CHANNEL:
        raise SystemExit("Set TELEGRAM_CHANNEL_ID")
    if DATA_BACKEND == "postgres" and not DATABASE_URL:
        raise SystemExit("Set DATABASE_URL for DATA_BACKEND=postgres")
    if DATA_BACKEND == "mongodb" and not MONGODB_URI:
        raise SystemExit("Set MONGODB_URI for DATA_BACKEND=mongodb")
    if args.part_size_mb < 100:
        raise SystemExit("Use a part size of at least 100 MiB")

    total_size = source.stat().st_size
    part_size = args.part_size_mb * 1024 * 1024
    part_count = max(1, math.ceil(total_size / part_size))
    grouped = part_count > 1
    title = (args.title or source.stem).strip()[:180]
    mime_type = mimetypes.guess_type(source.name)[0] or "application/octet-stream"
    kind = kind_for(mime_type)
    state_path = Path(str(source) + ".filesathi-upload.json")

    state = None
    if grouped and state_path.exists():
        candidate = json.loads(state_path.read_text())
        if (
            candidate.get("source") == str(source)
            and candidate.get("total_size") == total_size
            and candidate.get("part_size") == part_size
            and candidate.get("title") == title
        ):
            state = candidate
            print(f"Resuming upload with {len(state.get('uploaded', {}))}/{part_count} parts already sent.")

    if state is None:
        state = {
            "source": str(source),
            "total_size": total_size,
            "part_size": part_size,
            "part_count": part_count,
            "title": title,
            "group_key": uuid.uuid4().hex if grouped else None,
            "uploaded": {},
        }

    group_key = state["group_key"]
    try:
        channel_entity = int(CHANNEL)
    except ValueError:
        channel_entity = CHANNEL

    session_name = f"{SESSION}_bot" if AUTH_MODE == "bot" else SESSION
    client = TelegramClient(session_name, API_ID, API_HASH)
    if AUTH_MODE == "bot":
        # The bot must be a channel admin with permission to post messages.
        await client.start(bot_token=BOT_TOKEN)
    else:
        await client.start()
    entity = await client.get_entity(channel_entity)
    channel_id = str(utils.get_peer_id(entity))
    temp_dir = Path(tempfile.mkdtemp(prefix="filesathi-parts-"))
    print(
        f"Uploading {source.name} ({total_size / 1024**3:.2f} GiB) "
        f"as {part_count} part(s) of up to {args.part_size_mb} MiB."
    )

    mongo_client = None
    cursor = None
    mongo_collection = None
    with ExitStack() as stack:
        if DATA_BACKEND == "postgres":
            connection = stack.enter_context(psycopg.connect(DATABASE_URL, autocommit=True))
            cursor = stack.enter_context(connection.cursor())
        elif DATA_BACKEND == "mongodb":
            from pymongo import MongoClient

            mongo_client = MongoClient(MONGODB_URI)
            mongo_collection = mongo_client[MONGODB_DB]["telegram_files"]
            mongo_collection.create_index([("channel_id", 1), ("message_id", 1)], unique=True)

        try:
            for index in range(part_count):
                start = index * part_size
                length = min(part_size, total_size - start)
                part_name = source.name if not grouped else f"{source.name}.part{index + 1:03d}"
                caption = (
                    group_caption(
                        group_key,
                        index,
                        part_count,
                        total_size,
                        source.name,
                        mime_type,
                        title,
                    )
                    if grouped
                    else title
                )

                saved = state["uploaded"].get(str(index))
                if saved:
                    message_id = int(saved["message_id"])
                    message_date = datetime.fromisoformat(saved["date"])
                    print(f"Part {index + 1}/{part_count}: already uploaded (message {message_id})")
                else:
                    upload_path = source
                    if grouped:
                        upload_path = temp_dir / part_name
                        copy_range(source, upload_path, start, length)

                    print(f"Part {index + 1}/{part_count}: uploading {length / 1024**2:.1f} MiB …")
                    sent = await client.send_file(
                        entity,
                        str(upload_path),
                        caption=caption,
                        force_document=grouped,
                        supports_streaming=not grouped,
                    )
                    message_id = int(sent.id)
                    message_date = sent.date
                    state["uploaded"][str(index)] = {
                        "message_id": message_id,
                        "date": message_date.isoformat(),
                    }
                    state_path.write_text(json.dumps(state, indent=2))
                    if grouped and not args.keep_parts:
                        upload_path.unlink(missing_ok=True)
                    print(f"Part {index + 1}/{part_count}: uploaded as message {message_id}")

                physical_name = source.name if not grouped else f"{source.name}.part{index + 1:03d}"
                values = (
                    channel_id,
                    message_id,
                    f"mtproto:{channel_id}:{message_id}",
                    physical_name,
                    title,
                    caption,
                    mime_type,
                    length,
                    None,
                    None,
                    None,
                    kind,
                    group_key,
                    index if grouped else None,
                    part_count if grouped else None,
                    source.name if grouped else None,
                    mime_type if grouped else None,
                    total_size if grouped else None,
                    message_date,
                )
                if cursor is not None:
                    upsert_part(cursor, values)
                elif mongo_collection is not None:
                    upsert_mongo_part(mongo_collection, values)
        finally:
            await client.disconnect()
            if mongo_client is not None:
                mongo_client.close()
            if args.keep_parts:
                print(f"Temporary parts kept in {temp_dir}")
            else:
                shutil.rmtree(temp_dir, ignore_errors=True)

    if state_path.exists():
        state_path.unlink()
    destination = {
        "postgres": "PostgreSQL",
        "mongodb": "MongoDB",
    }.get(DATA_BACKEND, "Telegram-only mode")
    print(f"Done. {part_count} part(s) uploaded; metadata destination: {destination}.")
    print(f"The website will show one continuous file: {title}")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nStopped. Run the same command again to resume uploaded parts.")
