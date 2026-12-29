# Frontend

React, Vite and Tailwind, from the `frontend-react` template. The screens follow the
Daylight design: one plastered wall, and window light that moves with the hour.

```sh
just dev            # from the repository root: backend and frontend
pnpm storybook      # every screen, and the whole app with shortened silences
pnpm test-e2e       # Playwright against the production build
```

- `src/App.tsx` moves between screens and talks to the server through a `Backend`
  (`src/lib/backend.ts`). Storybook and the tests pass `fakeBackend`, an in-memory
  server holding the sample passages.
- `src/session/` plans a prayer as a timeline and stitches its clips, bells and silence
  into one audio file. An iPhone keeps playing a file when the screen locks, but stops
  sound that a page makes live.
- `src/assets/audio/` holds the guide's lines in each voice (`female/`, `male/`) and the
  sample passages for Storybook (`samples/`). `src/assets/starters.json` lists the
  well-known passages everyone is offered. Passages people pray are recorded on the
  server. Scripture is the Berean Standard Bible, which is in the public domain.
