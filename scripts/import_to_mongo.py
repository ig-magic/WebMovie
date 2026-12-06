#!/usr/bin/env python3
"""
Scan a private Telegram channel's full history and index every file/video
into MongoDB, using the same document shape the website reads
(see lib/mongo-files.ts). Run this once for historical backfill; new posts
after that are indexed automatically by the webhook.

Usage:
    pip install -r scripts/requirements.txt
    python scripts/import_to_mongo.py

Required environment variables (reads a local .env file if present):
    TELEGRAM_API_ID, TELEGRAM_API_HASH
    TELEGRAM_AUTH_MODE=bot  -> TELEGRAM_BOT_TOKEN
    TELEGRAM_AUTH_MODE=user -> TELEGRAM_SESSION (see scripts/create-session.mjs)
    TELEGRAM_CHANNEL_ID
    MONGODB_URI, MONGODB_DB (default "filesathi")

Bot accounts cannot call the regular "get chat history" method (Telegram
rejects it as BOT_METHOD_INVALID), so this script walks the channel by
message ID in bounded batches via the low-level GetMessagesRequest, the same
approach the website's own bot-safe scanner uses.
"""
import asyncio
import os
import re
import base64
import sys
from datetime import datetime, timezone

from dotenv import load_dotenv
from pymongo import MongoClient, UpdateOne
from telethon import TelegramClient
from telethon.sessions import StringSession
from telethon.tl.functions.channels import GetFullChannelRequest
from telethon.tl.functions.messages import GetMessagesRequest
from telethon.tl.types import (
    Channel,
    Chat,
    InputChannel,
    InputPeerChannel,
    MessageMediaDocument,
)

load_dotenv()

BATCH_SIZE = 200
CONCURRENCY = 3


def env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name, default)
    return value.strip() if isinstance(value, str) else value


def required(name: str) -> str:
    value = env(name)
    if not value:
        print(f"Missing required environment variable: {name}", file=sys.stderr)
        sys.exit(1)
    return value


def decode_b64url(value: str) -> str:
    try:
        padded = value + "=" * (-len(value) % 4)
        return base64.urlsafe_b64decode(padded.encode()).decode("utf-8")
    except Exception:
        return ""


def parse_group_caption(caption: str | None):
    if not caption:
        return None
    line = next((l for l in caption.split("\n") if l.startswith("FSGROUP1|")), None)
    if not line:
        return None
    parts = line.strip().split("|")
    if len(parts) < 8:
        return None
    group_key = parts[1]
    try:
        part_index = int(parts[2])
        part_count = int(parts[3])
        original_size = int(parts[4])
    except ValueError:
        return None
    if not re.fullmatch(r"[a-fA-F0-9]{16,64}", group_key):
        return None
    if part_index < 0 or part_count < 1 or part_index >= part_count or original_size < 1:
        return None
    return {
        "groupKey": group_key,
        "partIndex": part_index,
        "partCount": part_count,
        "originalFileSize": original_size,
        "originalFileName": decode_b64url(parts[5])[:240],
        "originalMimeType": decode_b64url(parts[6])[:120],
        "title": decode_b64url("|".join(parts[7:]))[:180],
    }


def kind_for(mime_type: str | None, has_video_attr: bool, has_audio_attr: bool) -> str:
    if has_video_attr or (mime_type or "").startswith("video/"):
        return "video"
    if has_audio_attr or (mime_type or "").startswith("audio/"):
        return "audio"
    return "document"


def extract_file(message) -> dict | None:
    if not message or not getattr(message, "media", None):
        return None
    if not isinstance(message.media, MessageMediaDocument) or not message.media.document:
        return None

    document = message.media.document
    file_name = None
    has_video_attr = False
    has_audio_attr = False
    duration = width = height = None
    for attr in document.attributes:
        type_name = type(attr).__name__
        if type_name == "DocumentAttributeFilename":
            file_name = attr.file_name
        elif type_name == "DocumentAttributeVideo":
            has_video_attr = True
            duration = int(attr.duration or 0) or None
            width = attr.w or None
            height = attr.h or None
        elif type_name == "DocumentAttributeAudio":
            has_audio_attr = True
            duration = int(attr.duration or 0) or None

    physical_name = file_name or f"telegram-file-{message.id}.bin"
    mime_type = document.mime_type or "application/octet-stream"
    caption = (message.message or "").strip() or None
    group = parse_group_caption(caption)
    kind = kind_for(group["originalMimeType"] if group else mime_type, has_video_attr, has_audio_attr)
    title = (
        (group["title"] if group else None)
        or (caption.split("\n")[0] if caption else None)
        or re.sub(r"\.[^.]+$", "", physical_name)
    )[:180]

    return {
        "messageId": message.id,
        "fileName": group["originalFileName"] if group else physical_name,
        "title": title,
        "caption": caption,
        "mimeType": group["originalMimeType"] if group else mime_type,
        "fileSize": group["originalFileSize"] if group else int(document.size or 0),
        "duration": duration,
        "width": width,
        "height": height,
        "kind": kind,
        "groupKey": group["groupKey"] if group else None,
        "partIndex": group["partIndex"] if group else None,
        "partCount": group["partCount"] if group else None,
        "originalFileName": group["originalFileName"] if group else None,
        "originalMimeType": group["originalMimeType"] if group else None,
        "originalFileSize": group["originalFileSize"] if group else None,
        "createdAt": (message.date or datetime.now(timezone.utc)).isoformat(),
    }


async def resolve_entity(client: TelegramClient, channel_id: str):
    try:
        return await client.get_entity(int(channel_id))
    except (ValueError, TypeError):
        return await client.get_entity(channel_id)
    except Exception:
        await client.get_dialogs()
        return await client.get_entity(int(channel_id))


async def top_message_id(client: TelegramClient, entity) -> int:
    full = await client(GetFullChannelRequest(channel=entity))
    chat_full = full.full_chat
    return max(
        int(getattr(chat_full, "read_inbox_max_id", 0) or 0),
        int(getattr(chat_full, "read_outbox_max_id", 0) or 0),
        int(getattr(chat_full, "pinned_msg_id", 0) or 0),
    )


async def fetch_batch(client: TelegramClient, input_channel, ids: list[int]):
    try:
        result = await client(GetMessagesRequest(channel=input_channel, id=ids))
        return getattr(result, "messages", [])
    except Exception as error:
        print(f"  batch {ids[-1]}-{ids[0]} failed: {error}", file=sys.stderr)
        return []


async def main() -> None:
    api_id = int(required("TELEGRAM_API_ID"))
    api_hash = required("TELEGRAM_API_HASH")
    channel_id = required("TELEGRAM_CHANNEL_ID")
    auth_mode = (env("TELEGRAM_AUTH_MODE") or "bot").lower()
    mongo_uri = required("MONGODB_URI")
    mongo_db_name = env("MONGODB_DB", "filesathi")

    session = StringSession(env("TELEGRAM_SESSION") or "") if auth_mode == "user" else StringSession("")
    client = TelegramClient(session, api_id, api_hash)

    if auth_mode == "bot":
        bot_token = required("TELEGRAM_BOT_TOKEN")
        await client.start(bot_token=bot_token)
    else:
        await client.start()

    entity = await resolve_entity(client, channel_id)
    input_channel = InputPeerChannel(entity.id, entity.access_hash) if isinstance(entity, Channel) else entity

    top_id = await top_message_id(client, entity)
    if top_id < 1:
        print("Could not determine the channel's top message ID. Is the bot an admin?", file=sys.stderr)
        await client.disconnect()
        sys.exit(1)

    print(f"Channel top message id: {top_id}. Scanning history in batches of {BATCH_SIZE}...")

    mongo = MongoClient(mongo_uri)
    collection = mongo[mongo_db_name]["files"]
    collection.create_index([("channelId", 1), ("messageId", 1)], unique=True)
    collection.create_index([("createdAt", -1)])
    collection.create_index([("groupKey", 1), ("partIndex", 1)])
    collection.create_index([("kind", 1)])

    ranges = []
    batch_end = top_id
    while batch_end >= 1:
        batch_start = max(1, batch_end - BATCH_SIZE + 1)
        ranges.append((batch_start, batch_end))
        batch_end -= BATCH_SIZE

    indexed = 0
    now = datetime.now(timezone.utc).isoformat()

    for wave_start in range(0, len(ranges), CONCURRENCY):
        wave = ranges[wave_start : wave_start + CONCURRENCY]
        results = await asyncio.gather(
            *[
                fetch_batch(client, input_channel, list(range(end, start - 1, -1)))
                for start, end in wave
            ]
        )

        operations = []
        for messages in results:
            for message in messages:
                file = extract_file(message)
                if not file:
                    continue
                file["channelId"] = str(channel_id)
                file["indexedAt"] = now
                operations.append(
                    UpdateOne(
                        {"channelId": file["channelId"], "messageId": file["messageId"]},
                        {"$set": file},
                        upsert=True,
                    )
                )

        if operations:
            collection.bulk_write(operations, ordered=False)
            indexed += len(operations)
            print(f"  indexed {indexed} files so far...")

    print(f"Done. Indexed {indexed} files into MongoDB database '{mongo_db_name}'.")
    await client.disconnect()


if __name__ == "__main__":
    asyncio.run(main())
