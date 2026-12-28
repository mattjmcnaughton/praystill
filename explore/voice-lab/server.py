"""Voice lab: records text through OpenRouter once, caches it, and serves it at any pace.
The key stays here. Needs PORT and OPENROUTER_API_KEY; LAB_BUDGET (dollars) caps total spend.
LAB_CACHE is where recordings are kept."""

import base64
import hashlib
import json
import os
import re
import subprocess
import threading
import time
import urllib.error
import urllib.request
from collections import defaultdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
FRONTEND = os.path.join(HERE, "../../src/praystill/web/frontend")
CACHE = os.environ.get("LAB_CACHE") or os.path.join(HERE, "cache")
os.makedirs(CACHE, exist_ok=True)
KEY = os.environ["OPENROUTER_API_KEY"]
BUDGET = float(os.environ.get("LAB_BUDGET", "2"))
MAX_CHARS = 1500
TAGS = ["", "calm", "warmly", "softly", "slowly", "whispers"]
ELEVEN = [
    "george",
    "sarah",
    "adam",
    "alice",
    "bella",
    "bill",
    "brian",
    "callum",
    "charlie",
    "chris",
    "daniel",
    "eric",
    "harry",
    "jessica",
    "laura",
    "liam",
    "lily",
    "matilda",
    "river",
    "roger",
    "will",
]
MODELS: dict[
    str, dict[str, Any]
] = {  # each of these returns word timings, which the phrase pauses need
    "elevenlabs/eleven-v4": dict(
        name="ElevenLabs v4", price=0.00008, voices=ELEVEN, tags=True, zdr=True
    ),
    "elevenlabs/eleven-v4-turbo": dict(
        name="ElevenLabs Turbo", price=0.00004, voices=ELEVEN, tags=True, zdr=True
    ),
    "speechify/simba-3.5": dict(
        name="Speechify",
        price=0.000015,
        zdr=True,
        voices=[
            "geffen_32",
            "beatrice_32",
            "alec",
            "alicia",
            "alton",
            "anthony",
            "archie",
            "belinda",
            "benjamin",
            "bertha",
            "beth",
            "beverly",
            "brenda",
            "bridget",
        ],
    ),
    "x-ai/grok-voice-tts-1.0": dict(
        name="Grok", price=0.000015, voices=["eve", "ara", "rex", "sal", "leo"]
    ),
    "hexgrad/kokoro-82m": dict(
        name="Kokoro",
        price=0.00000099,
        zdr=True,
        voices=[
            "af_heart",
            "af_bella",
            "af_nicole",
            "af_sarah",
            "am_michael",
            "am_fenrir",
            "am_onyx",
            "bf_emma",
            "bf_isabella",
            "bf_alice",
            "bm_george",
            "bm_fable",
            "bm_daniel",
            "bm_lewis",
        ],
    ),
    "minimax/speech-2.8-hd": dict(
        name="MiniMax",
        price=0.0001,
        voices=[
            "English_" + v
            for v in [
                "CalmWoman",
                "SereneWoman",
                "Wiselady",
                "Graceful_Lady",
                "PatientMan",
                "WiseScholar",
                "Gentle-voiced_man",
                "ManWithDeepVoice",
                "Steadymentor",
                "CaptivatingStoryteller",
            ]
        ],
    ),
}
locks, money = defaultdict(threading.Lock), threading.Lock()
letters = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())


def bsb(url):
    path = os.path.join(CACHE, "bsb-" + url.replace("/", "-") + ".json")
    if not os.path.exists(path):
        data = urllib.request.urlopen(
            f"https://bible.helloao.org/api/BSB/{url}.json", timeout=30
        ).read()
        json.loads(data)
        open(path, "wb").write(data)
    return json.load(open(path))


def passage(book, ch, a, b):
    out = []
    for c in bsb(f"{book}/{ch}")["chapter"]["content"]:
        if c["type"] == "verse" and a <= c["number"] <= b:
            text = " ".join(
                x if isinstance(x, str) else x.get("text", "") for x in c["content"]
            )
            out.append(
                {
                    "v": c["number"],
                    "text": re.sub(
                        r"\s+([,.;:?!”’])", r"\1", re.sub(r"\s+", " ", text)
                    ).strip(),
                }
            )
    return out


def align(text, timed):
    """Start and end of each whitespace-separated word, however the model split its own tokens."""
    chars = []
    for w in timed:
        if "[" in w["text"] or "]" in w["text"]:
            continue
        t = letters(w["text"])
        step = (w["end"] - w["start"]) / max(1, len(t))
        chars += [
            (c, w["start"] + i * step, w["start"] + (i + 1) * step)
            for i, c in enumerate(t)
        ]
    if "".join(c[0] for c in chars) != letters(text):
        return None
    out, i = [], 0
    for w in text.split():
        n = len(letters(w))
        out.append(
            [round(chars[i][1], 3), round(chars[i + n - 1][2], 3)]
            if n
            else [out[-1][1]] * 2
            if out
            else [0, 0]
        )
        i += n
    return out


def spend(add=0):
    p = os.path.join(CACHE, "spend.json")
    total = json.load(open(p)) if os.path.exists(p) else 0
    if add:
        total += add
        json.dump(total, open(p, "w"))
    return total


class Refused(Exception):
    pass


def record(model, voice, tag, text):
    m = MODELS.get(model)
    text = re.sub(r"\s+", " ", text).strip()
    if (
        not m
        or voice not in m["voices"]
        or tag not in (TAGS if m.get("tags") else [""])
    ):
        raise Refused("That voice is not in the lab.")
    if not letters(text) or len(text) > MAX_CHARS:
        raise Refused(f"Use between 1 and {MAX_CHARS} characters.")
    if "[" in text or "]" in text:
        raise Refused("Leave out square brackets. Use the delivery menu instead.")
    id = hashlib.sha256(json.dumps([model, voice, tag, text]).encode()).hexdigest()[:24]
    meta = os.path.join(CACHE, id + ".json")
    with locks[id]:  # two requests for the same clip pay once
        if os.path.exists(meta):
            return {**json.load(open(meta)), "cached": True}
        said = (f"[{tag}] " if tag else "") + text.replace("LORD", "Lord").replace(
            "GOD", "God"
        )
        cost = len(said) * m["price"]
        body = {
            "model": model,
            "voice": voice,
            "input": said,
            "response_format": "mp3",
            "timestamp_granularities": ["word"],
        }
        if m.get("zdr"):
            body["provider"] = {"zdr": True}
        with money:
            if spend() + cost > BUDGET:
                raise Refused(
                    f"The lab’s ${BUDGET:.2f} limit is used up. Saved recordings still play."
                )
            for attempt in range(4):
                try:
                    r = urllib.request.urlopen(
                        urllib.request.Request(
                            "https://openrouter.ai/api/v1/audio/speech",
                            json.dumps(body).encode(),
                            {
                                "Authorization": "Bearer " + KEY,
                                "Content-Type": "application/json",
                            },
                        ),
                        timeout=120,
                    )
                    d = json.loads(r.read())
                    break
                except urllib.error.HTTPError as e:
                    print(
                        "openrouter", e.code, model, voice, e.read()[:400], flush=True
                    )
                    if e.code not in (402, 429, 502, 503) or attempt == 3:
                        raise Refused(f"OpenRouter refused this recording ({e.code}).")
                    time.sleep(3)
            spend(cost)
        open(os.path.join(CACHE, id + ".src"), "wb").write(base64.b64decode(d["audio"]))
        out = {
            "id": id,
            "model": model,
            "voice": voice,
            "tag": tag,
            "text": text,
            "cost": cost,
            "at": time.time(),
            "words": align(text, d.get("words") or []),
        }
        json.dump(out, open(meta, "w"), ensure_ascii=False)
        return {**out, "cached": False}


def audio(id, rate):
    out = os.path.join(CACHE, f"{id}-{rate}.mp3")
    with locks[out]:
        if not os.path.exists(out):
            f = (
                f"rubberband=tempo={rate / 100}," if rate != 100 else ""
            ) + "loudnorm=I=-20:TP=-2"
            tmp = out + ".tmp.mp3"
            subprocess.run(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-y",
                    "-i",
                    os.path.join(CACHE, id + ".src"),
                    "-af",
                    f,
                    "-ac",
                    "1",
                    "-ar",
                    "44100",
                    "-b:a",
                    "96k",
                    tmp,
                ],
                check=True,
            )
            os.replace(tmp, out)
    return open(out, "rb").read()


def library():
    return sorted(
        (
            json.load(open(os.path.join(CACHE, f)))
            for f in os.listdir(CACHE)
            if re.fullmatch(r"[0-9a-f]{24}\.json", f)
        ),
        key=lambda x: x["at"],
    )


class H(BaseHTTPRequestHandler):
    def send(self, code, body, kind="application/json"):
        if kind == "application/json":
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header(
            "Cache-Control",
            "private, max-age=86400"
            if kind.startswith(("audio", "font"))
            else "no-store",
        )
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == "/":
                return self.send(
                    200,
                    open(os.path.join(HERE, "lab.html"), "rb").read(),
                    "text/html; charset=utf-8",
                )
            if u.path == "/font.woff2":
                return self.send(
                    200,
                    open(
                        os.path.join(
                            FRONTEND,
                            "node_modules/@fontsource-variable/libre-franklin/files/libre-franklin-latin-wght-normal.woff2",
                        ),
                        "rb",
                    ).read(),
                    "font/woff2",
                )
            if u.path in ("/wall-sun.webp", "/wall-shade.webp"):
                return self.send(
                    200,
                    open(os.path.join(FRONTEND, "src/assets" + u.path), "rb").read(),
                    "image/webp",
                )
            if u.path == "/api/config":
                return self.send(
                    200,
                    {
                        "models": MODELS,
                        "tags": TAGS,
                        "budget": BUDGET,
                        "spent": spend(),
                        "max": MAX_CHARS,
                        "library": library(),
                        "books": [
                            [b["id"], b["commonName"]] for b in bsb("books")["books"]
                        ],
                    },
                )
            if u.path == "/api/passage" and re.fullmatch(r"[A-Z0-9]{3}", q["book"]):
                v = passage(q["book"], int(q["ch"]), int(q["from"]), int(q["to"]))
                return (
                    self.send(200, v)
                    if v
                    else self.send(404, {"error": "No such verses in the BSB."})
                )
            m = re.fullmatch(r"/audio/([0-9a-f]{24})\.mp3", u.path)
            rate = int(q.get("rate", 100))
            if (
                m
                and rate in range(70, 101, 5)
                and os.path.exists(os.path.join(CACHE, m[1] + ".json"))
            ):
                return self.send(200, audio(m[1], rate), "audio/mpeg")
            self.send(404, {"error": "Not found."})
        except (KeyError, ValueError, urllib.error.HTTPError):
            self.send(400, {"error": "No such passage in the BSB."})

    def do_POST(self):
        try:
            n = int(self.headers.get("Content-Length", 0))
            if (
                self.path != "/api/record"
                or n > 20000
                or "application/json" not in self.headers.get("Content-Type", "")
            ):
                return self.send(400, {"error": "Bad request."})
            b = json.loads(self.rfile.read(n))
            self.send(
                200,
                {
                    **record(b["model"], b["voice"], b.get("tag", ""), b["text"]),
                    "spent": spend(),
                },
            )
        except Refused as e:
            self.send(400, {"error": str(e)})
        except Exception as e:
            print("record failed", repr(e), flush=True)
            self.send(500, {"error": "The recording did not finish. Try again."})

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(
        ("0.0.0.0", int(os.environ.get("PORT", 8080))), H
    ).serve_forever()
