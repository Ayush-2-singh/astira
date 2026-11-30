import { expect, test, type Page } from "@playwright/test";

/**
 * Visual-regression baselines.
 *
 * These guard the screens where layout is load-bearing: the dashboard shell, the
 * dense result-entry grid, the Levey-Jennings chart (fixed ±3SD domain, control
 * bands and 7 reference lines), the referrer portal and the phone-width
 * phlebotomy route.
 *
 * The system clock is frozen so "today"-derived copy cannot drift between runs.
 * Regenerate after an intentional UI change:
 *   npx playwright test e2e/visual.spec.ts --update-snapshots
 */

const FIXED_TIME = new Date("2026-03-02T10:30:00+05:30");

test.use({ colorScheme: "light" });

async function settle(page: Page, path: string) {
  await page.clock.setFixedTime(FIXED_TIME);
  await page.goto(path, { waitUntil: "networkidle" });
  await expect(page.locator("h1").first()).toBeVisible();
  // Charts animate on mount; wait for the SVG geometry to stop changing.
  await page.waitForTimeout(600);
}

test("dashboard shell", async ({ page }) => {
  await settle(page, "/");
  await expect(page).toHaveScreenshot("dashboard.png", { fullPage: true });
});

test("result entry grid", async ({ page }) => {
  await settle(page, "/laboratory/result-entry");
  await expect(page).toHaveScreenshot("result-entry.png", { fullPage: true });
});

test("mis analytics charts", async ({ page }) => {
  await settle(page, "/reports/mis-analytics");
  await expect(page).toHaveScreenshot("mis-analytics.png", { fullPage: true });
});

test("levey-jennings control chart", async ({ page }) => {
  await settle(page, "/laboratory/quality-control");
  await expect(page).toHaveScreenshot("quality-control.png", { fullPage: true });
});

test("referrer portal", async ({ page }) => {
  await settle(page, "/business/referrer-portal");
  await expect(page).toHaveScreenshot("referrer-portal.png", { fullPage: true });
});

test("franchise invoicing", async ({ page }) => {
  await settle(page, "/invoicing/franchise");
  await expect(page).toHaveScreenshot("franchise-invoicing.png", { fullPage: true });
});

test("switchover plan", async ({ page }) => {
  await settle(page, "/administrator/switchover");
  await expect(page).toHaveScreenshot("switchover.png", { fullPage: true });
});

test("report archive", async ({ page }) => {
  await settle(page, "/reports/archive");
  await expect(page).toHaveScreenshot("report-archive.png", { fullPage: true });
});

test("dual-entity billing", async ({ page }) => {
  await settle(page, "/invoicing/dual-billing");
  await expect(page).toHaveScreenshot("dual-billing.png", { fullPage: true });
});

test("billing entities master", async ({ page }) => {
  await settle(page, "/master/billing-entities");
  await expect(page).toHaveScreenshot("billing-entities.png", { fullPage: true });
});

test("phlebotomy route on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page, "/phlebotomy");
  await expect(page).toHaveScreenshot("phlebotomy-mobile.png", { fullPage: true });
});

test("credit control and discount policy", async ({ page }) => {
  await settle(page, "/invoicing/dual-billing");
  // The interesting state: one entity near its limit, the other cash-only, and a
  // discount that needs an approver. Locks the per-entity credit cards + verdict.
  await page.getByTestId("credit-account").selectOption("WELL");
  await page.getByLabel(/Add Cardiology consultation/i).click();
  await page.getByLabel(/Add Room charge/i).click();
  await page.getByTestId("discount-input").fill("600");
  await expect(page.getByTestId("discount-verdict")).toContainText(/Needs approval/i);
  await page.waitForTimeout(200);
  await expect(page.getByTestId("credit-panel")).toHaveScreenshot("credit-control.png");
});

test("fhir interoperability hub", async ({ page }) => {
  await settle(page, "/interop/fhir");
  // Lock the readiness cards and the R4/R5 delta table.
  await page.getByTestId("fhir-export").click();
  await expect(page.getByTestId("fhir-export-result")).toBeVisible();
  // Dismiss the toast so the baseline captures the page, not a transient message.
  await page.getByRole("button", { name: /Dismiss notification/i }).click();
  await page.waitForTimeout(200);
  await expect(page).toHaveScreenshot("fhir-hub.png", { fullPage: true });
});
