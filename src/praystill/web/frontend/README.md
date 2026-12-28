# Frontend

React, Vite and Tailwind, from the `frontend-react` template. The screens follow the
Daylight design: one plastered wall, and window light that moves with the hour.

```sh
just dev            # from the repository root: backend and frontend
pnpm storybook      # every screen, and the whole app with shortened silences
pnpm test-e2e       # Playwright against the production build
```

- `src/App.tsx` moves between screens. It is still a mock: nothing is saved, and it
  pretends to record a passage that has no audio yet.
- `src/session/` plans a prayer as a timeline and stitches its clips, bells and silence
  into one audio file. An iPhone keeps playing a file when the screen locks, but stops
  sound that a page makes live.
- `src/assets/` holds the sample recordings and where each phrase sits in them.
  Scripture is the Berean Standard Bible, which is in the public domain.
