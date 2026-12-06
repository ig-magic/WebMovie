#!/usr/bin/env python3
"""
Upload a local file to the configured Telegram channel, splitting it into
multiple messages if it is larger than TELEGRAM_PART_SIZE_MB. Each part's
caption carries a small "FSGROUP1|..." tag (see lib/group-caption.ts) so the
website can recombine the parts into one logical file for streaming and
downloading, with correct HTTP Range support across part boundaries.

Usage:
    pip install -r scripts/requirements.txt
    python scripts/upload_large_file.py /path/to/movie.mkv "Movie Title"
"""
import asyncio
import base64
import hashlib
import mimetypes
import os
import sys
import time
from pathlib import Path

from dotenv import load_dotenv
from telethon import TelegramClient
from telethon.sessions import StringSession

load_dotenv()


def env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name, default)
    return value.strip() if isinstance(value, str) else value


def required(name: str) -> str:
    value = env(name)
    if not value:
        print(f"Missing required environment variable: {name}", file=sys.stderr)
        sys.exit(1)
    return value


def encode_b64url(value: str) -> str:
    return base64.urlsafe_b64encode(value.encode("utf-8")).decode("ascii").rstrip("=")


def build_caption(group_key: str, part_index: int, part_count: int, original_size: int, file_name: str, mime_type: str, title: str) -> str:
    return "|".join(
        [
            "FSGROUP1",
            group_key,
            str(part_index),
            str(part_count),
            str(original_size),
            encode_b64url(file_name),
            encode_b64url(mime_type),
            encode_b64url(title),
        ]
    )


async def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: python scripts/upload_large_file.py <file-path> [title]", file=sys.stderr)
        sys.exit(1)

    file_path = Path(sys.argv[1]).expanduser()
    if not file_path.is_file():
        print(f"File not found: {file_path}", file=sys.stderr)
        sys.exit(1)
    title = sys.argv[2] if len(sys.argv) > 2 else file_path.stem

    api_id = int(required("TELEGRAM_API_ID"))
    api_hash = required("TELEGRAM_API_HASH")
    channel_id = required("TELEGRAM_CHANNEL_ID")
    auth_mode = (env("TELEGRAM_AUTH_MODE") or "bot").lower()
    part_size_mb = int(env("TELEGRAM_PART_SIZE_MB", "1900"))
    part_size = part_size_mb * 1024 * 1024

    file_size = file_path.stat().st_size
    mime_type = mimetypes.guess_type(file_path.name)[0] or "application/octet-stream"
    part_count = max(1, (file_size + part_size - 1) // part_size)
    group_key = hashlib.sha1(f"{file_path.name}:{file_size}:{time.time()}".encode()).hexdigest()[:20]

    session = StringSession(env("TELEGRAM_SESSION") or "") if auth_mode == "user" else StringSession("")
    client = TelegramClient(session, api_id, api_hash)

    if auth_mode == "bot":
        await client.start(bot_token=required("TELEGRAM_BOT_TOKEN"))
    else:
        await client.start()

    entity = await client.get_entity(int(channel_id)) if channel_id.lstrip("-").isdigit() else await client.get_entity(channel_id)

    if part_count == 1:
        caption = f"{title}" if part_count == 1 else ""
        print(f"Uploading '{file_path.name}' ({file_size} bytes) as a single message...")
        await client.send_file(entity, str(file_path), caption=title)
        print("Done.")
        await client.disconnect()
        return

    print(f"'{file_path.name}' is {file_size} bytes, splitting into {part_count} parts of up to {part_size_mb} MiB each...")
    with open(file_path, "rb") as handle:
        for part_index in range(part_count):
            chunk = handle.read(part_size)
            part_name = f"{file_path.stem}.part{part_index + 1:02d}{file_path.suffix}"
            caption = build_caption(group_key, part_index, part_count, file_size, file_path.name, mime_type, title)
            print(f"  uploading part {part_index + 1}/{part_count} ({len(chunk)} bytes)...")
            await client.send_file(entity, chunk, file_name=part_name, caption=caption, force_document=True)

    print(f"Done. Uploaded {part_count} parts tagged with group key {group_key}.")
    await client.disconnect()


if __name__ == "__main__":
    asyncio.run(main())
