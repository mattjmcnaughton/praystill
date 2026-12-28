# Voice lab

A page for comparing voices: record a passage once through OpenRouter, then replay it at
any pace, with silence added after each phrase. It is a spike and is never deployed.

```sh
just bootstrap-fe   # the page uses the app's font
PORT=8090 OPENROUTER_API_KEY=... python3 explore/voice-lab/server.py
```

It needs `ffmpeg` with the `rubberband` filter. `LAB_BUDGET` caps total spending in
dollars (default 2). Recordings go in `cache/`, which Git ignores, or in `LAB_CACHE`.

What it taught us, for the app's own recording code:

- Models report when each word is spoken, but can be off by half a second. Use those
  times only to know where to look, then pause at a real silence of 80 ms or more near
  the phrase's end (`quiet` in `lab.html`). If there is none, add no pause.
- Asking a voice to read "calmly" or "slowly" barely changes its pace. Slowing the audio
  to 90% and adding silence does.
- Grok and MiniMax were not on OpenRouter's zero data retention list. ElevenLabs,
  Speechify and Kokoro were.
