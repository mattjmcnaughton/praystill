"""The Berean Standard Bible: loading it, and turning chosen verses into a passage."""

import re

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.models import BibleBook, BibleVerse, Passage

# Longer passages cost more to record and stop fitting a ten-minute lectio,
# which reads the passage four times.
MAX_VERSES = 12
MAX_CHARS = 900
# A prose phrase this long is split again before a joining word near its middle.
LONG_PHRASE = 9
# Longer than this, a line beside poetry is prose: Romans 8:35 introducing a psalm.
LONG_LINE = 14
JOINERS = {
    "and",
    "but",
    "for",
    "so",
    "that",
    "yet",
    "because",
    "when",
    "while",
    "than",
    "unless",
}


def tidy(text: str) -> str:
    """One space between words and none before closing punctuation.

    The source writes a closing double quote as two single ones (’’), which
    would hide it from ``balance_quotes``; ’’’ is a single inside a double.
    """
    text = re.sub(r"\s+([,.;:?!”’])", r"\1", re.sub(r"\s+", " ", text)).strip()
    return re.sub(r"’’(?!’)", "”", text)


def verse_lines(content: list) -> list[dict]:
    """A verse from bible.helloao.org's JSON as lines: each line of poetry, or
    the prose as one line. Superscriptions and footnote markers are left out."""
    lines: list[dict] = []
    prose: list[str] = []
    for part in content:
        if isinstance(part, str):
            prose.append(part)
        elif (
            isinstance(part, dict) and part.get("text") and not part.get("descriptive")
        ):
            if part.get("poem"):
                if prose:
                    lines.append({"text": tidy(" ".join(prose)), "indent": False})
                    prose = []
                lines.append({"text": tidy(part["text"]), "indent": part["poem"] > 1})
            else:
                prose.append(part["text"])
    if prose and tidy(" ".join(prose)):
        lines.append({"text": tidy(" ".join(prose)), "indent": False})
    return [line for line in lines if line["text"]]


def parse_bible(data: dict) -> tuple[list[dict], list[dict]]:
    """Books and verses from bible.helloao.org's ``complete.json``."""
    books, verses = [], []
    for book in data["books"]:
        books.append(
            {
                "code": book["id"],
                "name": book["name"],
                "common_name": book["commonName"],
                "position": book["order"],
                "chapters": book["numberOfChapters"],
            }
        )
        for chapter in book["chapters"]:
            number = chapter["chapter"]["number"]
            for item in chapter["chapter"]["content"]:
                if item.get("type") != "verse":
                    continue
                lines = verse_lines(item["content"])
                if lines:
                    verses.append(
                        {
                            "book_code": book["id"],
                            "chapter": number,
                            "verse": item["number"],
                            "lines": lines,
                        }
                    )
    return books, verses


def _split_prose(text: str) -> list[str]:
    """Breath-sized phrases: after punctuation, and long ones before a joiner."""
    pieces = re.findall(r".+?(?:[,;:.?!—][”’\"')]*(?=\s|$)|$)", text)
    pieces = [p.strip() for p in pieces if p.strip()]
    out: list[str] = []
    for piece in pieces:
        words = piece.split()
        while len(words) > LONG_PHRASE:
            middle = len(words) / 2
            cuts = [
                i
                for i in range(3, len(words) - 2)
                if words[i].lower().strip("“‘") in JOINERS
            ]
            if not cuts:
                break
            cut = min(cuts, key=lambda i: abs(i - middle))
            out.append(" ".join(words[:cut]))
            words = words[cut:]
        out.append(" ".join(words))
    # A fragment of one or two words joins the phrase before it, or the one
    # after it when it begins a sentence ("Behold, the LORD is about to pass by").
    merged: list[str] = []
    carry = ""
    for phrase in out:
        if len(phrase.split()) <= 2:
            if merged and not re.search(r"[.?!][”’\"')]*$", merged[-1]):
                merged[-1] += " " + phrase
            else:
                carry += phrase + " "
            continue
        merged.append(carry + phrase)
        carry = ""
    if carry:
        merged.append(carry.strip())
    return merged


def balance_quotes(text: str) -> str:
    """Drop quotation marks whose partner lies outside the chosen verses."""
    keep = [True] * len(text)
    opened: dict[str, list[int]] = {"“": [], "‘": []}
    for i, c in enumerate(text):
        if c in opened:
            opened[c].append(i)
        elif c == "”" or (
            # ’ is also the apostrophe: it closes a quote only at a word's end,
            # and after an s it may be a plural possessive ("his sons’ wives").
            c == "’" and not text[i + 1 : i + 2].isalnum()
        ):
            mine = opened["“" if c == "”" else "‘"]
            if mine:
                mine.pop()
            elif c == "”" or text[i - 1 : i] not in ("s", ""):
                keep[i] = False
    for i in opened["“"] + opened["‘"]:
        keep[i] = False
    return "".join(c for c, k in zip(text, keep, strict=True) if k)


def _join_broken(lines: list[dict]) -> list[dict]:
    """Poetry whose lines the source breaks at a footnote, put back together:
    "Blessed" / "are the poor in spirit," and "from the evil" / "one." / "’"."""
    out: list[dict] = []
    carry: dict | None = None
    for line in lines:
        text = line["text"]
        if carry:
            line = {"text": f"{carry['text']} {text}", "indent": carry["indent"]}
            carry = None
        if not any(c.isalnum() for c in text) and out:
            out[-1] = {**out[-1], "text": out[-1]["text"] + text}
            continue
        ends = re.search(r"[,;:.?!—][”’\"')]*$", text)
        words = len(line["text"].split())
        if words <= 3 and not ends:
            carry = line
        elif words <= 2 and out and not re.search(r"[.?!][”’\"')]*$", out[-1]["text"]):
            out[-1] = {**out[-1], "text": f"{out[-1]['text']} {line['text']}"}
        else:
            out.append(line)
    return [*out, carry] if carry else out


def phrases_of(lines: list[dict]) -> list[dict]:
    """The phrases a passage shows, one at a time, as it is read."""
    if _is_poetry(lines):
        lines = _join_broken(lines)
    texts = balance_quotes("\n".join(line["text"] for line in lines)).split("\n")
    lines = [{**line, "text": t} for line, t in zip(lines, texts, strict=True)]
    out: list[dict] = []
    poetry = _is_poetry(lines)
    for line in lines:
        if line["indent"] or (poetry and len(line["text"].split()) <= LONG_LINE):
            out.append(line)
        else:
            out += [{"text": p, "indent": False} for p in _split_prose(line["text"])]
    return out


def _is_poetry(lines: list[dict]) -> bool:
    return any(line["indent"] for line in lines)


def reference(name: str, chapter: int, first: int, last: int, whole: bool) -> str:
    """ "Psalm 131" for a whole chapter, "Psalm 130:5–6", or "John 3:16"."""
    if whole:
        return f"{name} {chapter}"
    return f"{name} {chapter}:{first}" + (f"–{last}" if last != first else "")


async def find_or_make_passage(
    session: AsyncSession, book_code: str, chapter: int, first: int, last: int
) -> Passage:
    """The passage for these verses, made the first time anyone chooses them."""
    if last < first:
        first, last = last, first
    if last - first + 1 > MAX_VERSES:
        raise HTTPException(422, f"Choose up to {MAX_VERSES} verses.")
    key = (
        Passage.book_code == book_code,
        Passage.chapter == chapter,
        Passage.first_verse == first,
        Passage.last_verse == last,
    )
    found = await session.scalar(select(Passage).where(*key))
    if found:
        return found
    book = await session.get(BibleBook, book_code)
    if book is None:
        raise HTTPException(404, "No such book in the BSB.")
    in_chapter = (
        await session.scalars(
            select(BibleVerse)
            .where(BibleVerse.book_code == book_code, BibleVerse.chapter == chapter)
            .order_by(BibleVerse.verse)
        )
    ).all()
    chosen = [v for v in in_chapter if first <= v.verse <= last]
    if not chosen:
        raise HTTPException(404, "No such verses in the BSB.")
    lines = [line for v in chosen for line in v.lines]
    if sum(len(line["text"]) for line in lines) > MAX_CHARS:
        raise HTTPException(422, "That is too long to pray with. Choose fewer verses.")
    whole = len(chosen) == len(in_chapter)
    passage = Passage(
        book_code=book_code,
        chapter=chapter,
        first_verse=chosen[0].verse,
        last_verse=chosen[-1].verse,
        reference=reference(
            book.name, chapter, chosen[0].verse, chosen[-1].verse, whole
        ),
        phrases=phrases_of(lines),
    )
    session.add(passage)
    try:
        await session.commit()
    except IntegrityError:  # someone chose the same verses at the same moment
        await session.rollback()
        found = await session.scalar(select(Passage).where(*key))
        if found is None:
            raise
        return found
    return passage
