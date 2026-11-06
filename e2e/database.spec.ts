import { existsSync } from "node:fs";
import { join } from "node:path";
import { test, expect } from "@playwright/test";
const previews = [
  ["fixture-dawn-ranger", "Verified Public"],
  ["fixture-copper-comet", "Probably Public"],
  ["fixture-gaslight-ghost", "Maybe Public"],
  ["fixture-daring-dart", "It's Complicated"],
] as const;
for (const [slug, label] of previews) {
  if (
    !existsSync(
      join(import.meta.dirname, "../dist/characters", slug, "index.html"),
    )
  )
    continue;
  test(`${label} reads stored screen inputs without JavaScript`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(`/characters/${slug}/`);
    await expect(
      page.getByText("Synthetic fixture preview.", { exact: true }),
    ).toBeVisible();
    const badge = page.locator("#rights details");
    await badge.locator("summary").click();
    await expect(badge.getByText(label, { exact: true })).toBeVisible();
    await expect(badge.getByText("Last screen", { exact: true })).toBeVisible();
    await expect(
      badge.getByRole("link", { name: "Read the verification standard" }),
    ).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex, nofollow",
    );
    await context.close();
  });
}
