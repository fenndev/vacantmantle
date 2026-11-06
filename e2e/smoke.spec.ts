import { expect, test } from "@playwright/test";
import { builtRoutes } from "./routes";

const routes = builtRoutes();

test("the sitemap lists at least the home page", () => {
  expect(routes).toContain("/");
});

for (const route of routes) {
  test.describe(`page ${route}`, () => {
    test("has one main and one h1, no overflow, no console errors", async ({
      page,
    }, testInfo) => {
      const errors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      page.on("pageerror", (e) => errors.push(e.message));

      const res = await page.goto(route);
      expect(res?.status()).toBe(200);
      await expect(page.locator("main")).toHaveCount(1);
      await expect(page.locator("h1")).toHaveCount(1);

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(0);
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await page.screenshot({
        path: testInfo.outputPath("route.png"),
        fullPage: true,
      });
      expect(errors).toEqual([]);
    });

    test("skip link moves focus to the main content", async ({ page }) => {
      await page.goto(route);
      await page.keyboard.press("Tab");
      const skip = page.getByRole("link", { name: "Skip to content" });
      await expect(skip).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.locator("#main-content")).toBeFocused();
    });
  });
}

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  for (const route of routes) {
    test(`${route} shows its heading and a working menu`, async ({ page }) => {
      await page.goto(route);
      await expect(page.locator("h1")).toBeVisible();
      // On narrow screens the menu is a native <details>; it must open without JS.
      const toggle = page.locator("summary", {
        hasText: "Explore Vacant Mantle",
      });
      if (await toggle.isVisible()) await toggle.click();
      const nav = page.getByRole("navigation", { name: "Main navigation" });
      await expect(nav.getByRole("link", { name: "The roster" })).toBeVisible();
    });
  }
});

test("unknown URLs get the 404 page", async ({ page }, testInfo) => {
  const res = await page.goto("/this-mantle-does-not-exist");
  expect(res?.status()).toBe(404);
  await expect(page.locator("h1")).toBeVisible();
  await expect(page).toHaveTitle(/not found/i);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({
    path: testInfo.outputPath("route.png"),
    fullPage: true,
  });
});
