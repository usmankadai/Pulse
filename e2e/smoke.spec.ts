import { expect, test } from "@playwright/test";

/**
 * Live-data smoke tests: the app talks to real Binance streams, so these
 * assert the whole pipeline — socket manager, batcher, store, UI — against
 * production reality. If Binance is unreachable from CI these fail; that is
 * information, not flakiness (the app would be down for users too).
 */

test("engine connects, grid fills, HUD reports throughput", async ({ page }) => {
  await page.goto("/");

  // connection indicator reaches "live"
  await expect(page.getByText("live", { exact: true })).toBeVisible({ timeout: 20_000 });

  // the grid renders rows from real ticker data
  await expect(page.getByText("BTCUSDT", { exact: true })).toBeVisible({ timeout: 20_000 });

  // header symbol count climbs past a real market's floor
  await expect
    .poll(
      async () => {
        const title = await page.getByText("SYMBOLS LIVE").textContent();
        const match = title?.match(/([\d,]+)\s+SYMBOLS/);
        return match ? Number(match[1].replace(/,/g, "")) : 0;
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThan(50);

  // the HUD reports unpacked market updates flowing
  await expect
    .poll(
      async () => {
        const hud = await page.locator("aside").textContent();
        const match = hud?.match(/updates\/sec([\d,]+)/);
        return match ? Number(match[1].replace(/,/g, "")) : 0;
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThan(0);
});

test("pair detail opens with order book and trade tape streaming", async ({ page }) => {
  await page.goto("/");
  await page.getByText("BTCUSDT", { exact: true }).click({ timeout: 20_000 });

  await expect(page.getByText("Order Book")).toBeVisible();

  // depth levels render (bid/ask rows carry price + size)
  await expect(page.getByText(/^spread /)).toBeVisible({ timeout: 15_000 });

  // trades stream into the tape (rows render a <time> element each)
  await expect.poll(() => page.locator("time").count(), { timeout: 20_000 }).toBeGreaterThan(5);

  // closing unsubscribes and returns to the grid
  await page.keyboard.press("Escape");
  await expect(page.getByText("Order Book")).toHaveCount(0);
});
