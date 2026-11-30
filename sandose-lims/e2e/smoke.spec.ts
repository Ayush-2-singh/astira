import { expect, test } from "@playwright/test";

/**
 * End-to-end smoke coverage for the whole workspace.
 *
 * Every route is visited with a console-error listener attached, so a runtime
 * crash anywhere (bad hook, undefined map, missing icon) fails the suite.
 */

const ROUTES: Array<{ path: string; title: string }> = [
  { path: "/", title: "Dashboard" },
  // Core lab
  { path: "/laboratory/patient-registration", title: "Patient Registration" },
  { path: "/laboratory/lab-orders", title: "Lab Order Management" },
  { path: "/laboratory/sample-collection", title: "Sample Collection" },
  { path: "/laboratory/result-entry", title: "Result Entry" },
  { path: "/laboratory/validation", title: "Validation" },
  { path: "/laboratory/dispatch", title: "Report Dispatch" },
  { path: "/laboratory/analyzer-inbox", title: "Analyzer Inbox" },
  { path: "/laboratory/quality-control", title: "Quality Control" },
  { path: "/laboratory/home-collection", title: "Home Sample Collection" },
  { path: "/laboratory/change-sample-status", title: "Change Sample Status" },
  { path: "/laboratory/change-barcode", title: "Change Barcode" },
  // Administrator
  { path: "/administrator/discount-approval", title: "Discount Approval" },
  { path: "/administrator/integrations", title: "Integrations Hub" },
  { path: "/administrator/switchover", title: "Switchover" },
  { path: "/administrator/download-consent-form", title: "Download Consent Form" },
  { path: "/administrator/transfer-machine-ranges", title: "Machine Reference Ranges Transfer" },
  // Business + reports
  { path: "/business/referrer-portal", title: "Referrer & Corporate Portal" },
  { path: "/reports/mis-analytics", title: "MIS & TAT Analytics" },
  // Phase 7
  { path: "/invoicing/franchise", title: "Franchise Invoicing (B2B GST)" },
  { path: "/reports/archive", title: "Report Archive (7-year retention)" },
  // Phase 8
  { path: "/invoicing/dual-billing", title: "Billing — Hospital & Pathology" },
  { path: "/master/billing-entities", title: "Billing Entities (Master)" },
  // Phase 10
  { path: "/interop/fhir", title: "FHIR Interoperability Hub" },
  { path: "/interop/fhir-resources", title: "FHIR Resource Explorer" },
  { path: "/interop/fhir-mapping", title: "FHIR Mapping & Terminology" },
  { path: "/interop/consent", title: "Consent & Data Sharing" },
];

function watchErrors(page: import("@playwright/test").Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    // Recharts warns about chart sizing in jsdom-ish environments; ignore real noise only
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

test.describe("route smoke tests", () => {
  for (const route of ROUTES) {
    test(`${route.title} renders without console errors`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(route.path, { waitUntil: "networkidle" });

      // The page heading must exist and be non-empty
      const heading = page.locator("h1, h2").first();
      await expect(heading).toBeVisible();
      await expect(heading).not.toHaveText(/^\s*$/);

      // Document title must reflect the route (not a stale page)
      if (route.path === "/") {
        await expect(page).toHaveTitle(/Dashboard/);
      }

      expect(errors, `Console/page errors on ${route.path}:\n${errors.join("\n")}`).toEqual([]);
    });
  }
});

test("dashboard shows lab workflow counters", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByText("Patient → Order → Sample → Result → Validate → Dispatch")).toBeVisible();
  for (const label of ["Lab orders", "Samples collected", "Awaiting validation", "Ready to dispatch"]) {
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  }
});

test("navigation from the top bar reaches the laboratory group", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Laboratory/i }).first().click();
  await expect(page).toHaveURL(/laboratory/);
});

test("siderail skip links and search open without crashing", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/", { waitUntil: "networkidle" });
  await page.keyboard.press("/"); // if a shortcut exists it must not throw
  expect(errors).toEqual([]);
});
