"""Load the Berean Standard Bible into the database in DATABASE_URL, once.

    uv run python -m praystill.load_bible [complete.json]

Without a file it downloads bible.helloao.org's ``/api/BSB/complete.json``. It
does nothing when the verses are already there, so it is safe to run again.
"""

import asyncio
import json
import sys

import httpx
from sqlalchemy import func, insert, select

from praystill import db
from praystill.models import BibleBook, BibleVerse
from praystill.services.scripture import parse_bible

SOURCE = "https://bible.helloao.org/api/BSB/complete.json"


async def load(data: dict) -> int:
    """Insert every book and verse; return how many verses were added."""
    books, verses = parse_bible(data)
    async with db.async_session() as session, session.begin():
        if await session.scalar(select(func.count()).select_from(BibleVerse)):
            return 0
        await session.execute(insert(BibleBook), books)
        for start in range(0, len(verses), 2000):
            await session.execute(insert(BibleVerse), verses[start : start + 2000])
    return len(verses)


def main() -> None:
    if len(sys.argv) > 1:
        with open(sys.argv[1], encoding="utf-8") as f:
            data = json.load(f)
    else:
        response = httpx.get(SOURCE, timeout=120, follow_redirects=True)
        response.raise_for_status()
        data = response.json()
    added = asyncio.run(load(data))
    print(f"Added {added} verses." if added else "The Bible is already loaded.")


if __name__ == "__main__":
    main()
