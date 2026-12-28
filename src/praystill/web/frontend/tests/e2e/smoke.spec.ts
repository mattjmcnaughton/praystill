import { expect, test } from "@playwright/test";

test("a lectio plays from the opening screen", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Lectio divina/ }).click();
  await page.getByRole("button", { name: /^Psalm 130/ }).click();
  await page.getByRole("button", { name: "Begin" }).click();

  // The whole prayer is stitched into one audio file and played, not run on timers.
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible({ timeout: 30_000 });
});
