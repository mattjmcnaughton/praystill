import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import passages from "../../src/assets/passages.json" with { type: "json" };

const sample = passages[0];
// Long enough to be taller than the wall.
const phrases = [1, 2, 3].flatMap((n) =>
  sample.phrases.map((p) => ({ ...p, text: `${n} ${p.text}` })),
);
const recorded = {
  id: 1,
  reference: sample.ref,
  phrases: phrases.map(({ text, indent }) => ({ text, indent })),
  recording: {
    id: 1,
    voice: "male",
    status: "ready",
    audio_url: "/api/recordings/1.mp3",
    duration: null,
    phrase_times: phrases.map(({ at, dur }) => ({ at, dur })),
  },
};

test("a signed-out visitor prays the examen, and nothing is sent", async ({ page }) => {
  test.setTimeout(90_000);
  const writes: string[] = [];
  await page.route("**/api/**", (r) => {
    if (r.request().method() !== "GET") writes.push(r.request().url());
    return r.fulfill({ status: 401, json: {} });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in" }).first()).toBeVisible();
  await page.getByRole("button", { name: /^Examen/ }).click();
  await page.getByRole("button", { name: "at my own pace" }).click();
  await page.getByRole("button", { name: "Begin" }).click();
  await expect(page.getByRole("heading", { name: "Be still" })).toBeVisible({ timeout: 30_000 });
  for (const name of ["Give thanks", "Walk back through the day", "Talk to God"]) {
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Amen" }).click();
  await expect(page.getByText("Not saved, because you are not signed in.")).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("heading", { name: "Be still, and pray." })).toBeVisible();
  expect(writes).toEqual([]);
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

  // A passage taller than the wall scrolls. It must not push the controls off the screen.
  await expect(page.getByText(phrases[phrases.length - 1].text)).toBeAttached({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Pause" })).toBeInViewport();
});

test("an examen at your own pace waits at each step, then is saved", async ({ page }) => {
  test.setTimeout(90_000);
  let prayer: Record<string, unknown> | undefined;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/prayers" && route.request().method() === "POST")
      prayer = route.request().postDataJSON();
    const me = { email: "friend@example.test", voice: "female", keys_enabled: true };
    const json = {
      "/api/auth/session": { email: me.email, csrf_token: "t" },
      "/api/me": { ...me, model_key_hint: null, kept: null, last_passage: null },
      "/api/prayers": {},
    }[path];
    return json ? route.fulfill({ json }) : route.fulfill({ status: 404, json: {} });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /^Examen/ }).click();
  await page.getByRole("button", { name: "at my own pace" }).click();
  await page.getByRole("button", { name: "Begin" }).click();

  const step = (name: string) => page.getByRole("heading", { name });
  await expect(step("Be still")).toBeVisible({ timeout: 30_000 });
  // The bell, the line and the pause after it are about 15 seconds. It must not move on.
  await page.waitForTimeout(20_000);
  await expect(step("Be still")).toBeVisible();
  for (const name of ["Give thanks", "Walk back through the day", "Talk to God"]) {
    await page.getByRole("button", { name: "Next" }).click();
    await expect(step(name)).toBeVisible();
  }
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Amen" }).click();
  await expect(step("Good night")).toBeVisible({ timeout: 20_000 });
  expect(prayer).toMatchObject({ practice: "examen", completed: true });
});
