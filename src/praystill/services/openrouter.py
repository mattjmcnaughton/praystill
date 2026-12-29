"""OpenRouter: checking a person's key, and reading text aloud with it.

Each call carries the key of the person who asked, never one from the server's
environment, and asks for providers with zero data retention.
"""

import asyncio
import base64

import httpx
from fastapi import HTTPException

from praystill.config import Settings


class OpenRouter:
    def __init__(self, settings: Settings, *, transport=None):
        self.settings = settings
        self.transport = transport

    def _client(self, key: str, timeout: float) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self.settings.openrouter_url.rstrip("/") + "/",
            transport=self.transport,
            timeout=timeout,
            headers={"Authorization": f"Bearer {key}"},
        )

    async def key_works(self, key: str) -> bool:
        """Whether OpenRouter accepts this key."""
        try:
            async with self._client(key, 15) as client:
                response = await client.get("key")
        except httpx.HTTPError:
            raise HTTPException(503, "OpenRouter could not be reached.") from None
        return response.status_code == 200

    async def speak(self, key: str, model: str, voice: str, text: str) -> dict:
        """MP3 bytes and word times (``{"text", "start", "end"}``) for ``text``."""
        body = {
            "model": model,
            "voice": voice,
            "input": text,
            "response_format": "mp3",
            "timestamp_granularities": ["word"],
            "provider": {"zdr": True, "data_collection": "deny"},
        }
        async with self._client(key, 120) as client:
            for attempt in range(4):
                try:
                    response = await client.post("audio/speech", json=body)
                except httpx.HTTPError:
                    response = None
                if response is not None and response.status_code == 200:
                    data = response.json()
                    return {
                        "audio": base64.b64decode(data["audio"]),
                        "words": data.get("words") or [],
                    }
                status = response.status_code if response is not None else 0
                if status == 401:
                    raise HTTPException(
                        409, "OpenRouter refused your key. Check it in Settings."
                    )
                if status == 402:
                    raise HTTPException(
                        409, "Your OpenRouter account is out of credit."
                    )
                if status not in (0, 429, 500, 502, 503) or attempt == 3:
                    raise HTTPException(502, "The recording did not finish. Try again.")
                await asyncio.sleep(2 * (attempt + 1))
        raise AssertionError("unreachable")
