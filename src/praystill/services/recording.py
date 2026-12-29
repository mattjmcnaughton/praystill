"""Recording a passage once per voice, and finding where its phrases begin.

The voice reads the whole passage in one take. ffmpeg slows it to 90% without
lowering the pitch, which calms the pace far more than asking the voice to read
slowly. Voices report when each word is spoken but can be half a second off, so
those times only say where to look: each phrase ends at the nearest real silence
of 80 ms or more (the voice lab's `quiet`), or between the words if there is none.
"""

import array
import asyncio
import os
import re
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from praystill.config import Settings
from praystill.dtos.prayer import RecordingOut
from praystill.models import Passage, Recording, User
from praystill.services import model_keys
from praystill.services.openrouter import OpenRouter

# Each voice is an ElevenLabs reader on OpenRouter's zero data retention list.
VOICES = {
    "female": {"model": "elevenlabs/eleven-v4", "speaker": "sarah"},
    "male": {"model": "elevenlabs/eleven-v4", "speaker": "george"},
}
PRICE_PER_CHAR = Decimal("0.00008")
TEMPO = 0.9
RATE = 24000
# A recording this old that never finished was abandoned, and may be retried.
ABANDONED = timedelta(minutes=3)

letters = re.compile(r"[^a-z0-9]")


def _letters(text: str) -> str:
    return letters.sub("", text.lower())


def spoken(phrases: list[dict]) -> str:
    """What the voice is asked to read: a short pause marked between phrases,
    and LORD and GOD said as words rather than spelled out."""
    parts = []
    for i, p in enumerate(phrases):
        text = p["text"]
        if i < len(phrases) - 1 and not re.search(r"[.?!][”’\"')]*$", text):
            text += " ..."
        parts.append(text)
    return re.sub(r"\b(LORD|GOD)\b", lambda m: m[1].title(), " ".join(parts))


def align(text: str, timed: list[dict]) -> list[list[float]] | None:
    """Start and end of each whitespace-separated word of ``text``, however the
    voice split its own tokens; None when its words do not match the text."""
    chars: list[tuple[str, float, float]] = []
    for w in timed:
        if "[" in w["text"] or "]" in w["text"]:
            continue
        t = _letters(w["text"])
        step = (w["end"] - w["start"]) / max(1, len(t))
        chars += [
            (c, w["start"] + i * step, w["start"] + (i + 1) * step)
            for i, c in enumerate(t)
        ]
    if "".join(c[0] for c in chars) != _letters(text):
        return None
    out: list[list[float]] = []
    i = 0
    for word in text.split():
        n = len(_letters(word))
        if n:
            out.append([chars[i][1], chars[i + n - 1][2]])
        else:
            out.append([out[-1][1]] * 2 if out else [0.0, 0.0])
        i += n
    return out


def quiet(pcm: array.array, near: float) -> float | None:
    """The middle of the best silence near ``near`` seconds, or None.

    Scores favour long silences close to ``near``. A "t" or "k" goes quiet for
    under 80 ms, so shorter gaps never count.
    """
    hop = 220
    total = len(pcm)
    if not total:
        return None
    floor = (sum(s * s for s in pcm) / total) ** 0.5 * 0.08
    window = 0.65 / TEMPO
    run, best, at = 0, -9.0, None
    i = max(0, round((near - window) * RATE))
    end = min(total, round((near + window) * RATE))
    while i < end:
        chunk = pcm[i : i + hop]
        level = (sum(s * s for s in chunk) / max(1, len(chunk))) ** 0.5
        run = run + 1 if level < floor else 0
        long = run * hop / RATE
        mid = (i + hop) / RATE - long / 2
        score = long - abs(mid - near) * 0.3
        if long >= 0.08 / TEMPO and score > best:
            best, at = score, mid
        i += hop
    return at


def phrase_times(
    phrases: list[dict],
    words: list[list[float]] | None,
    pcm: array.array,
    duration: float,
) -> list[dict]:
    """Where each phrase sits in the file, as ``{"at", "dur"}``."""
    counts = [len(p["text"].split()) for p in phrases]
    if words is None:  # no usable word times: share the time by length
        chars = [len(p["text"]) for p in phrases]
        bounds = [0.0]
        for c in chars:
            bounds.append(bounds[-1] + duration * c / sum(chars))
    else:
        bounds, last = [0.0], -1
        for count in counts[:-1]:
            last += count
            near = (words[last][1] + words[last + 1][0]) / 2
            cut = quiet(pcm, near)
            if cut is None or cut <= bounds[-1] + 0.1:
                cut = near
            bounds.append(cut)
        bounds.append(duration)
    return [
        {"at": round(a, 3), "dur": round(b - a, 3)}
        for a, b in zip(bounds, bounds[1:], strict=False)
    ]


async def _ffmpeg(*args: str, data: bytes | None = None) -> bytes:
    process = await asyncio.create_subprocess_exec(
        "ffmpeg",
        "-v",
        "error",
        "-y",
        *args,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    out, err = await process.communicate(data)
    if process.returncode:
        raise RuntimeError(f"ffmpeg failed: {err.decode(errors='replace')[:300]}")
    return out


async def slow_down(source: bytes, target: Path) -> array.array:
    """Write the slowed, level MP3 to ``target``; return its samples."""
    tmp = target.with_suffix(".tmp.mp3")
    await _ffmpeg(
        "-i",
        "pipe:0",
        "-af",
        f"rubberband=tempo={TEMPO},loudnorm=I=-20:TP=-2",
        "-ac",
        "1",
        "-ar",
        str(RATE),
        "-b:a",
        "48k",
        str(tmp),
        data=source,
    )
    os.replace(tmp, target)
    raw = await _ffmpeg(
        "-i", str(target), "-f", "s16le", "-ac", "1", "-ar", str(RATE), "pipe:1"
    )
    pcm = array.array("h")
    pcm.frombytes(raw[: len(raw) - len(raw) % 2])
    return pcm


def recordings_dir(config: Settings) -> Path:
    path = Path(config.data_dir) / "recordings"
    path.mkdir(parents=True, exist_ok=True)
    return path


def as_out(row: Recording | None) -> RecordingOut | None:
    """A recording as the app sees it: playable once it is ready."""
    if row is None:
        return None
    ready = row.status == "ready"
    return RecordingOut(
        id=row.id,
        voice=row.voice,
        status=row.status,
        audio_url=f"/api/recordings/{row.id}.mp3" if ready else None,
        duration=row.duration,
        phrase_times=row.phrase_times if ready else None,
    )


async def find(session: AsyncSession, passage_id: int, voice: str) -> Recording | None:
    return await session.scalar(
        select(Recording).where(
            Recording.passage_id == passage_id, Recording.voice == voice
        )
    )


async def ensure(
    session: AsyncSession,
    user: User,
    passage: Passage,
    config: Settings,
    openrouter: OpenRouter,
) -> Recording:
    """The passage in the person's voice, recorded now if nobody has yet.

    Returns a ``recording`` row when someone else is recording it right now.
    """
    voice = user.voice
    found = await find(session, passage.id, voice)
    if found and (
        found.status == "ready" or found.started_at > datetime.now(UTC) - ABANDONED
    ):
        return found
    key = model_keys.read(user, config)
    if found:  # abandoned mid-recording, such as by a restart
        await session.execute(
            delete(Recording).where(
                Recording.id == found.id, Recording.status == "recording"
            )
        )
        await session.commit()
    text = spoken(passage.phrases)
    row = Recording(
        passage_id=passage.id,
        voice=voice,
        status="recording",
        model=VOICES[voice]["model"],
        speaker=VOICES[voice]["speaker"],
        tempo=TEMPO,
        spoken_text=text,
        recorded_by=user.id,
        started_at=datetime.now(UTC),
    )
    session.add(row)
    try:
        await session.commit()
    except IntegrityError:  # someone else started it a moment ago
        await session.rollback()
        again = await find(session, passage.id, voice)
        if again is None:
            raise
        return again

    target: Path | None = None
    try:
        said = await openrouter.speak(
            key.get_secret_value(), row.model, row.speaker, text
        )
        name = f"{uuid.uuid4().hex}.mp3"
        target = recordings_dir(config) / name
        pcm = await slow_down(said["audio"], target)
        duration = len(pcm) / RATE
        display = " ".join(p["text"] for p in passage.phrases)
        raw = align(display, said["words"])
        words = (
            [[round(a / TEMPO, 3), round(b / TEMPO, 3)] for a, b in raw]
            if raw
            else None
        )
        row.phrase_times = await asyncio.to_thread(
            phrase_times, passage.phrases, words, pcm, duration
        )
        row.word_times = words
        row.file_name = name
        row.duration = round(duration, 3)
        row.cost_usd = PRICE_PER_CHAR * len(text)
        row.status = "ready"
        row.finished_at = datetime.now(UTC)
        await session.commit()
    except BaseException as error:
        if target is not None:
            target.unlink(missing_ok=True)
        await session.rollback()
        await session.execute(delete(Recording).where(Recording.id == row.id))
        await session.commit()
        if isinstance(error, HTTPException):
            raise
        if isinstance(error, Exception):
            raise HTTPException(
                500, "The recording did not finish. Try again."
            ) from None
        raise
    return row
