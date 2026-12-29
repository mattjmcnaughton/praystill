import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import passages from "../../src/assets/passages.json" with { type: "json" };

const sample = passages[0];
const recorded = {
  id: 1,
  reference: sample.ref,
  phrases: sample.phrases.map(({ text, indent }) => ({ text, indent })),
  recording: {
    id: 1,
    voice: "male",
    status: "ready",
    audio_url: "/api/recordings/1.mp3",
    duration: null,
    phrase_times: sample.phrases.map(({ at, dur }) => ({ at, dur })),
  },
};

test("a signed-out visitor is asked to sign in", async ({ page }) => {
  await page.route("**/api/auth/session", (r) => r.fulfill({ status: 401, json: {} }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("a lectio of a recorded passage plays from the opening screen", async ({ page }) => {
  // A stand-in server: one passage, recorded in the reader's voice.
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = {
      "/api/auth/session": { email: "friend@example.test", csrf_token: "t" },
      "/api/me": {
        email: "friend@example.test",
        voice: "male",
        model_key_hint: null,
        keys_enabled: true,
        kept: null,
        last_passage: null,
      },
      "/api/passages": [{ id: 1, reference: sample.ref, ready: true }],
      "/api/passages/1": recorded,
    }[path];
    if (path === "/api/recordings/1.mp3")
      return route.fulfill({
        contentType: "audio/mpeg",
        body: readFileSync(
          new URL(`../../src/assets/audio/samples/${sample.id}.mp3`, import.meta.url),
        ),
      });
    return json ? route.fulfill({ json }) : route.fulfill({ status: 404, json: {} });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /^Lectio divina/ }).click();
  await page.getByRole("button", { name: /^Psalm 130/ }).click();
  await page.getByRole("button", { name: "Begin" }).click();

  // The whole prayer is stitched into one audio file and played, not run on timers.
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible({ timeout: 30_000 });
});
