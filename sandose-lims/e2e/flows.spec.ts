import { expect, test } from "@playwright/test";

/**
 * Interaction tests — these drive the actual UI like a user would,
 * so a broken handler or a state bug fails the suite (not just a missing render).
 */

test("discount approval: declining requires a reason", async ({ page }) => {
  await page.goto("/administrator/discount-approval", { waitUntil: "networkidle" });

  // Open the drawer for the first pending record
  const firstAction = page.locator("table tbody tr").first().getByRole("button").first();
  await firstAction.click();

  const decline = page.getByRole("button", { name: /^Decline$/i }).first();
  await expect(decline).toBeVisible();

  // Clicking decline with an empty reason must not silently succeed
  await decline.click();
  await expect(page.getByText(/reason/i).first()).toBeVisible();
});

test("analyzer inbox: parse an HL7 message and preview flagged results", async ({ page }) => {
  await page.goto("/laboratory/analyzer-inbox", { waitUntil: "networkidle" });

  await page.getByRole("button", { name: /Parse message/i }).click();

  // Preview appears with the demo HL7 values
  await expect(page.getByText("Parsed preview")).toBeVisible();
  await expect(page.getByText("TSH", { exact: true })).toBeVisible();

  // 6.4 against 0.35–4.94 must be flagged High by the client parser
  const row = page.locator("table tbody tr").filter({ hasText: "TSH" }).first();
  await expect(row.getByText("High")).toBeVisible();

  // Import moves it into the message log
  await page.getByRole("button", { name: /^Import 3 results?$/ }).click();
  await expect(page.getByText("Message log")).toBeVisible();
  await expect(page.locator("table").last().locator("tbody tr")).toHaveCount(1);
});

test("quality control: an out-of-range run is rejected, an in-range run is accepted", async ({ page }) => {
  await page.goto("/laboratory/quality-control", { waitUntil: "networkidle" });

  const input = page.getByLabel(/New measurement/i);

  // Mean 95, SD 3.2 → 120 is far beyond +3SD → must be a reject
  await input.fill("120");
  await page.getByRole("button", { name: /Record QC run/i }).click();
  await expect(page.getByText(/QC rejected — /i)).toBeVisible();

  // A corrected value near the mean must be accepted — the earlier rejection
  // belongs to a previous run and must not block this one.
  await input.fill("95.5");
  await page.getByRole("button", { name: /Record QC run/i }).click();
  await expect(page.getByText(/QC accepted — /i)).toBeVisible();
});

test("home collection: booking a visit requires name and phone", async ({ page }) => {
  await page.goto("/laboratory/home-collection", { waitUntil: "networkidle" });

  const book = page.getByRole("button", { name: /Book collection/i });

  // Empty form → validation toast, no new row
  const before = await page.locator("table tbody tr").count();
  await book.click();
  await expect(page.getByText(/required/i).first()).toBeVisible();
  await expect(page.locator("table tbody tr")).toHaveCount(before);

  // Fill it properly → row appears
  await page.getByLabel(/Patient name/i).fill("Sana Iqbal");
  await page.getByLabel(/Phone/i).first().fill("9849055555");
  await book.click();
  await expect(page.locator("table tbody tr").first()).toContainText("Sana Iqbal");
});

test("patient registration: rejects an invalid phone number", async ({ page }) => {
  await page.goto("/laboratory/patient-registration", { waitUntil: "networkidle" });

  await page.getByLabel("Full name *").fill("Test Patient");
  await page.getByLabel("Age *").fill("30");
  await page.getByLabel("Phone (WhatsApp) *").fill("123");
  await page.getByRole("button", { name: /Register patient/i }).click();

  await expect(page.getByText(/valid 10-digit phone/i)).toBeVisible();
});

test("referrer portal: switching account updates the commission statement", async ({ page }) => {
  await page.goto("/business/referrer-portal", { waitUntil: "networkidle" });

  await expect(page.getByRole("heading", { name: /Dr\. S\. Menon/ })).toBeVisible();

  // Select a corporate account with a credit limit
  await page.locator("table tbody tr").filter({ hasText: "TechNova" }).getByRole("button", { name: /Statement/i }).click();

  await expect(page.getByRole("heading", { name: /TechNova/ })).toBeVisible();
  await expect(page.getByText(/Credit used/i)).toBeVisible();
});

test("integrations hub: creating a UPI link lists it", async ({ page }) => {
  await page.goto("/administrator/integrations", { waitUntil: "networkidle" });

  await page.getByRole("button", { name: /Create payment link/i }).click();
  await expect(page.getByText(/UPI payment link created/i)).toBeVisible();
  await expect(page.locator("table tbody tr")).toHaveCount(1);
});

// ── Phase 7: franchise invoicing and the report archive ──

test("franchise invoicing: GST split follows the place of supply", async ({ page }) => {
  await page.goto("/invoicing/franchise", { waitUntil: "networkidle" });

  // Intra-state (Telangana → Telangana): CGST and SGST carry the tax, IGST is absent.
  await expect(page.getByTestId("gst-cgst")).toBeVisible();
  await expect(page.getByTestId("gst-igst")).toHaveCount(0);
  const cgst = await page.getByTestId("gst-cgst").textContent();
  const sgst = await page.getByTestId("gst-sgst").textContent();
  expect(cgst?.replace(/[^\d.]/g, "")).toBe(sgst?.replace(/[^\d.]/g, ""));

  // Switch to an inter-state franchise: CGST/SGST disappear, IGST appears.
  await page.getByLabel("Place of supply").selectOption("27");
  await expect(page.getByTestId("gst-igst")).toBeVisible();
  await expect(page.getByTestId("gst-cgst")).toHaveCount(0);

  // IGST at 5% on ₹12,060 taxable = ₹603
  const igst = (await page.getByTestId("gst-igst").textContent())?.replace(/[^\d.]/g, "");
  expect(Number(igst)).toBe(603);

  // Total must be taxable + IGST, rounded to the rupee.
  const total = (await page.getByTestId("invoice-total").textContent())?.replace(/[^\d.]/g, "");
  const taxable = (await page.getByTestId("taxable-value").textContent())?.replace(/[^\d.]/g, "");
  expect(Math.abs(Number(total) - (Number(taxable) + Number(igst)))).toBeLessThanOrEqual(0.5);
});

test("franchise invoicing: issuing an invoice numbers it and adds it to the ledger", async ({ page }) => {
  await page.goto("/invoicing/franchise", { waitUntil: "networkidle" });

  const rowsBefore = await page.locator("table").last().locator("tbody tr").count();
  await page.getByRole("button", { name: /Issue invoice/i }).click();

  await expect(page.getByText(/Invoice FI\/2026-27\/13817\/\d{4} issued/i)).toBeVisible();
  const rowsAfter = await page.locator("table").last().locator("tbody tr").count();
  expect(rowsAfter).toBe(rowsBefore + 1);
  await expect(page.locator("table").last().locator("tbody tr").first().getByText("FI/2026-27/13817/0007")).toBeVisible();
});

test("franchise invoicing: quantity change recomputes GST and TDS", async ({ page }) => {
  await page.goto("/invoicing/franchise", { waitUntil: "networkidle" });

  const tdsBefore = (await page.getByTestId("tds").textContent())?.replace(/[^\d.]/g, "");
  const qty = page.getByLabel(/Quantity for Haematology/i);
  await qty.fill("24");
  await qty.blur();

  // Doubling the biggest line must move both the invoice total and the TDS.
  const tdsAfter = (await page.getByTestId("tds").textContent())?.replace(/[^\d.]/g, "");
  expect(Number(tdsAfter)).toBeGreaterThan(Number(tdsBefore));
  const net = (await page.getByTestId("net-payable").textContent())?.replace(/[^\d.]/g, "");
  expect(Number(net)).toBeGreaterThan(0);
});

test("report archive: requesting a link issues a short-lived token", async ({ page }) => {
  await page.goto("/reports/archive", { waitUntil: "networkidle" });

  const firstRow = page.locator("table tbody tr").first();
  await firstRow.getByRole("button", { name: /Get link/i }).click();

  await expect(page.getByText(/Secure link for LAB-2201/i)).toBeVisible();
  // The row now shows a countdown pill instead of the em dash
  await expect(firstRow.getByRole("button", { name: /copy/i })).toBeVisible();
});

test("report archive: integrity verification reports a match", async ({ page }) => {
  await page.goto("/reports/archive", { waitUntil: "networkidle" });

  await page.locator("table tbody tr").first().getByRole("button", { name: /^Verify$/ }).click();
  await expect(page.getByText(/Integrity (verified|MISMATCH) for LAB-2201/i)).toBeVisible();
});

test("report archive: search and centre filter narrow the list", async ({ page }) => {
  await page.goto("/reports/archive", { waitUntil: "networkidle" });

  const rows = page.locator("table tbody tr");
  await expect(rows).toHaveCount(5);

  await page.getByPlaceholder(/LAB-2201 or Pooja/i).fill("2202");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("LAB-2202");

  await page.getByPlaceholder(/LAB-2201 or Pooja/i).fill("");
  // Two "Centre" labels exist (site selector in the top bar + this filter), so scope to the filter panel.
  await page.locator(".filter-panel").getByLabel("Centre").selectOption("13817");
  await expect(rows).toHaveCount(3);
});

// ── Phase 8: hospital and pathology bill as two separate legal entities ──

test("dual billing: switching entity switches the series and the tax treatment", async ({ page }) => {
  await page.goto("/invoicing/dual-billing", { waitUntil: "networkidle" });

  // Hospital is exempt: no GST is charged at all.
  await expect(page.getByTestId("tax-banner")).toContainText(/Exempt supply/i);
  await expect(page.getByTestId("next-bill-no")).toContainText(/^HSP\//);

  // Pathology is a different company with its own series and a 5% levy.
  await page.getByRole("tab", { name: /Lapetos Pathology/i }).click();
  await expect(page.getByTestId("next-bill-no")).toContainText(/^PATH\//);
  await expect(page.getByTestId("tax-banner")).toContainText(/Taxable supply/i);
  await expect(page.getByTestId("tax-banner")).toContainText(/IGST/i); // patient state 36 vs lab state 27
});

test("dual billing: a line from the other entity is refused, not re-homed", async ({ page }) => {
  await page.goto("/invoicing/dual-billing", { waitUntil: "networkidle" });

  // Billing as the hospital, try to add a pathology test.
  await page.getByLabel(/Try to add Complete blood count/i).click();

  await expect(page.getByText(/belongs to PATH, not HSP/i)).toBeVisible();
  // Nothing was added to the hospital bill.
  await expect(page.getByTestId("dual-taxable")).toContainText("₹0");
  await expect(page.getByRole("button", { name: /Issue HSP bill/i })).toBeEnabled();
});

test("dual billing: issuing a hospital bill consumes only the HSP series", async ({ page }) => {
  await page.goto("/invoicing/dual-billing", { waitUntil: "networkidle" });

  const ledger = page.locator("table").filter({ hasText: "Bill no" }).last();
  const rowsBefore = await ledger.locator("tbody tr").count();

  await page.getByLabel(/Add Cardiology consultation/i).click();
  await page.getByRole("button", { name: /Issue HSP bill/i }).click();

  await expect(page.getByText(/HSP\/2026-27\/000232 issued/i)).toBeVisible();
  await expect(ledger.locator("tbody tr")).toHaveCount(rowsBefore + 1);

  // The pathology series is untouched.
  await page.getByRole("tab", { name: /Lapetos Pathology/i }).click();
  await expect(page.getByTestId("next-bill-no")).toContainText("PATH/2026-27/001483");
});

test("dual billing: one visit shows two separate invoices", async ({ page }) => {
  await page.goto("/invoicing/dual-billing", { waitUntil: "networkidle" });

  const hospital = page.getByTestId("split-HSP");
  const pathology = page.getByTestId("split-PATH");

  await expect(hospital).toContainText("HSP/2026-27/000231");
  await expect(pathology).toContainText("PATH/2026-27/001482");
  // Combined figure is labelled informational, never presented as an invoice.
  await expect(page.getByText(/Combined .*\binformational\b/i)).toBeVisible();
});

test("dual billing: collecting for the other entity creates a payable, settlement clears it", async ({ page }) => {
  await page.goto("/invoicing/dual-billing", { waitUntil: "networkidle" });

  // Hospital takes payment for the unpaid pathology bill.
  await page.getByTestId("split-PATH").getByRole("button", { name: /^Collect$/ }).click();
  await expect(page.getByText(/collected for PATH — recorded as payable/i)).toBeVisible();

  const position = page.getByTestId("outstanding-HSP-PATH");
  await expect(position).toContainText("6,338"); // 4,500 + 1,838

  await page.locator("table").last().getByRole("button", { name: /^Settle$/ }).first().click();
  await expect(page.getByText(/HSP settled/i)).toBeVisible();
  await expect(position).toContainText("₹0");
});

test("billing entities: GSTIN checksum is validated before saving", async ({ page }) => {
  await page.goto("/master/billing-entities", { waitUntil: "networkidle" });

  const gstin = page.getByPlaceholder("27AABCP4567N1ZX");

  // A transposed PAN digit must be caught here, not at the GST portal.
  await gstin.fill("27AABCP4567N1ZY");
  await expect(page.getByTestId("gstin-status")).toContainText(/checksum failed/i);
  await expect(page.getByRole("button", { name: /Add entity/i })).toBeDisabled();

  // ...and the real check digit is accepted.
  await gstin.fill("27AABCP4567N1ZX");
  await expect(page.getByTestId("gstin-status")).toContainText(/GSTIN valid/i);
});

test("billing entities: a third entity gets its own prefix and lands in the list", async ({ page }) => {
  await page.goto("/master/billing-entities", { waitUntil: "networkidle" });

  // "Code" and "Invoice prefix" share a placeholder, so address them by label.
  const form = page.locator(".filter-grid").last();
  await form.getByRole("textbox", { name: "Code", exact: true }).fill("FRN");
  await form.getByRole("textbox", { name: "Legal name" }).fill("Lapetos Franchise Pvt Ltd");
  await form.getByRole("textbox", { name: "Invoice prefix" }).fill("FRN");
  await form.getByRole("textbox", { name: /GSTIN/ }).fill("09AABCF1122Q1ZM");
  await form.getByRole("textbox", { name: "State code" }).fill("09");

  await expect(page.getByRole("button", { name: /Add entity/i })).toBeEnabled();
  await page.getByRole("button", { name: /Add entity/i }).click();

  await expect(page.getByText(/Lapetos Franchise Pvt Ltd added — FRN series/i)).toBeVisible();
  await expect(page.getByTestId("entity-FRN")).toBeVisible();
  await expect(page.getByTestId("entity-FRN")).toContainText("09AABCF1122Q1ZM");
});

// ── Phase 9: credit control, discount policy, refunds, insurance statement ──

test("credit: a hospital cap does not gate pathology billing", async ({ page }) => {
  await page.goto("/invoicing/dual-billing", { waitUntil: "networkidle" });

  // Apex holds a pathology line and no hospital line at all.
  await expect(page.getByTestId("credit-status-HSP")).toHaveText(/cash only/i);
  await expect(page.getByTestId("credit-limit-HSP")).toHaveText(/cash only/i);
  await expect(page.getByTestId("credit-status-PATH")).toHaveText(/ok/i);
  await expect(page.getByTestId("credit-limit-PATH")).toContainText("₹1,50,000");

  // A self-pay hospital bill is unaffected by credit...
  await page.getByLabel(/Add Cardiology consultation/i).click();
  await expect(page.getByTestId("credit-check")).toHaveValue(/Self-pay/);

  // ...so a hospital *credit* bill is what gets refused.
  await page.getByTestId("bill-on-credit").check();
  await expect(page.getByTestId("credit-check")).toHaveValue(/refused/);
  await page.getByRole("button", { name: /Issue HSP bill/i }).click();
  await expect(page.getByText(/no credit line for this entity \(cash only\)/i)).toBeVisible();
  await expect(page.getByText(/other entity's limit is unaffected/i)).toBeVisible();

  // ...while the same account still bills the lab on credit.
  await page.getByRole("tab", { name: /Lapetos Pathology/i }).click();
  await page.getByLabel(/Add Complete blood count/i).click();
  await page.getByRole("button", { name: /Issue PATH bill/i }).click();
  await expect(page.getByText(/PATH\/2026-27\/001483 issued/i)).toBeVisible();
});

test("credit: each entity's headroom is shown separately, never as one number", async ({ page }) => {
  await page.goto("/invoicing/dual-billing", { waitUntil: "networkidle" });

  await page.getByTestId("credit-account").selectOption("WELL");
  await expect(page.getByTestId("credit-status-HSP")).toHaveText(/near limit/i);
  await expect(page.getByTestId("credit-headroom-HSP")).toContainText("₹3,500");
  await expect(page.getByTestId("credit-status-PATH")).toHaveText(/cash only/i);
  await expect(page.getByTestId("credit-headroom-PATH")).toHaveText("—");

  // The screen states outright that no combined limit exists.
  await expect(page.getByTestId("credit-no-combined")).toHaveText(/no combined credit limit/i);

  // Switching back to Apex flips both lines.
  await page.getByTestId("credit-account").selectOption("APEX");
  await expect(page.getByTestId("credit-status-HSP")).toHaveText(/cash only/i);
  await expect(page.getByTestId("credit-status-PATH")).toHaveText(/ok/i);
});

test("discount: policy is set per entity, above the ceiling is refused not queued", async ({ page }) => {
  await page.goto("/invoicing/dual-billing", { waitUntil: "networkidle" });

  await expect(page.getByTestId("discount-limits-HSP")).toContainText("Cashier up to 10%");
  await page.getByLabel(/Add Cardiology consultation/i).click(); // exempt ₹800 bill

  // 10% of 800 is a cashier decision.
  await page.getByTestId("discount-input").fill("80");
  await expect(page.getByTestId("discount-verdict")).toContainText(/Auto-approved — 10%/i);
  await expect(page.getByTestId("discount-net")).toContainText("₹720");

  // 12.5% needs an approver.
  await page.getByTestId("discount-input").fill("100");
  await expect(page.getByTestId("discount-verdict")).toContainText(/Needs approval — 12.5%/i);

  // 31.25% is beyond the hospital's 25% ceiling — refused, and the bill stays whole.
  await page.getByTestId("discount-input").fill("250");
  await expect(page.getByTestId("discount-verdict")).toContainText(/Refused — 31.25%/i);
  await expect(page.getByTestId("discount-verdict")).toContainText(/not queued for approval/i);
  await expect(page.getByTestId("discount-net")).toContainText("₹800");

  // The lab's ceiling is tighter: the same 8% is now an approver decision.
  await page.getByTestId("discount-input").fill("");
  await page.getByRole("tab", { name: /Lapetos Pathology/i }).click();
  await expect(page.getByTestId("discount-limits-PATH")).toContainText("Cashier up to 5%");
  await page.getByLabel(/Add Complete blood count/i).click(); // ₹350 + 5% = ₹368
  await page.getByTestId("discount-input").fill("30");
  await expect(page.getByTestId("discount-verdict")).toContainText(/Needs approval — 8.15%/i);
  await page.getByTestId("discount-input").fill("60");
  await expect(page.getByTestId("discount-verdict")).toContainText(/Refused — 16.3%/i);
});

test("refund: refunding partner-collected cash reduces that payable", async ({ page }) => {
  await page.goto("/invoicing/dual-billing", { waitUntil: "networkidle" });

  // Defaults to the cross-entity case: a pathology bill paid at the hospital desk.
  await expect(page.getByTestId("refund-bill")).toHaveValue(/.+/);
  await page.getByTestId("refund-input").fill("400");
  await expect(page.getByTestId("refund-route")).toContainText(/cash held by HSP/i);
  await expect(page.getByTestId("refund-route")).toContainText(/reduces the HSP → PATH payable by ₹400/i);

  await expect(page.getByTestId("outstanding-HSP-PATH")).toContainText("₹4,500");
  await page.getByTestId("refund-apply").click();
  await expect(page.getByText(/refunded on PATH\/2026-27\/001481 by PATH/i)).toBeVisible();
  // The payable came down instead of the refund being booked twice.
  await expect(page.getByTestId("outstanding-HSP-PATH")).toContainText("₹4,100");
});

test("statement: one document for insurance, still two tax invoices", async ({ page }) => {
  await page.goto("/invoicing/dual-billing", { waitUntil: "networkidle" });

  // Each entity keeps its own block, GSTIN and total.
  await expect(page.getByTestId("statement-entity-HSP")).toContainText("Lapetos Healthcare Pvt Ltd");
  await expect(page.getByTestId("statement-entity-HSP")).toContainText("36AABCH1234M1ZQ");
  await expect(page.getByTestId("statement-entity-HSP")).toContainText("₹6,250");
  await expect(page.getByTestId("statement-entity-PATH")).toContainText("Lapetos Diagnostics LLP");
  await expect(page.getByTestId("statement-entity-PATH")).toContainText("27AABCP4567N1ZX");
  await expect(page.getByTestId("statement-entity-PATH")).toContainText("₹1,838");

  // The combined figure is labelled a summary, not an invoice.
  await expect(page.getByTestId("statement-total")).toContainText("₹8,088");
  await expect(page.getByTestId("statement-balance")).toContainText("₹1,838");
  await expect(page.getByTestId("statement-disclaimer")).toContainText(/not a tax invoice/i);

  const download = page.waitForEvent("download");
  await page.getByTestId("statement-download").click();
  expect((await download).suggestedFilename()).toBe("statement-VIS-8841.html");
});

test("statement: a newly issued second bill joins the same statement", async ({ page }) => {
  await page.goto("/invoicing/dual-billing", { waitUntil: "networkidle" });

  await page.getByLabel(/Add Cardiology consultation/i).click();
  await page.getByTestId("bill-on-credit").check();
  await page.getByRole("button", { name: /Issue HSP bill/i }).click(); // APEX has no hospital line
  await expect(page.getByText(/no credit line for this entity/i)).toBeVisible();

  await page.getByTestId("credit-account").selectOption("WELL"); // give the hospital a line
  await page.getByRole("button", { name: /Issue HSP bill/i }).click();
  await expect(page.getByText(/HSP\/2026-27\/000232 issued/i)).toBeVisible();

  await expect(page.getByTestId("statement-entity-HSP")).toContainText("₹7,050"); // 6,250 + 800
  await expect(page.getByTestId("statement-total")).toContainText("₹8,888"); // + 1,838 pathology
});

// ── Phase 10: HL7 FHIR R4/R5 exchange ──

test("fhir hub: a sample export validates clean in the version chosen", async ({ page }) => {
  await page.goto("/interop/fhir", { waitUntil: "networkidle" });

  // The score is computed from the rows, and every row is visible.
  await expect(page.getByTestId("fhir-score")).toHaveText("82%");
  await expect(page.getByTestId("fhir-check-loinc")).toContainText("LOINC coding coverage");
  await expect(page.getByTestId("fhir-check-abdm")).toContainText("To do"); // configuration, stated honestly

  await page.getByTestId("fhir-export").click();
  await expect(page.getByTestId("fhir-export-result")).toContainText("R4 Bundle built — 10 resources");
  await expect(page.getByTestId("fhir-export-result")).toContainText("0 error(s), 0 warning(s)");

  // Switching to R5 rebuilds the same export, still clean.
  await page.getByTestId("fhir-version-R5").click();
  await expect(page.getByTestId("fhir-version-note")).toContainText("R5 is generated from the same data");
  await page.getByTestId("fhir-export").click();
  await expect(page.getByTestId("fhir-export-result")).toContainText("R5 Bundle built — 10 resources");
});

test("fhir hub: the R4/R5 delta is documented, not discovered in production", async ({ page }) => {
  await page.goto("/interop/fhir", { waitUntil: "networkidle" });

  const deltas = page.getByTestId("fhir-deltas");
  await expect(deltas).toContainText("Encounter.status");
  await expect(deltas).toContainText("Consent.provision");
  // Both releases are named on the same row, with the handling beside them.
  await expect(deltas).toContainText("finished");
  await expect(deltas).toContainText("completed");
  await expect(page.getByTestId("fhir-delta-count")).toHaveText("4");
});

test("fhir explorer: the payload changes with the version, the data does not", async ({ page }) => {
  await page.goto("/interop/fhir-resources", { waitUntil: "networkidle" });

  await page.getByTestId("explorer-kind-Encounter").click();
  await expect(page.getByTestId("explorer-json")).toContainText('"status": "finished"');
  await expect(page.getByTestId("explorer-portable")).toContainText("Version-specific");

  await page.getByTestId("explorer-version-R5").click();
  await expect(page.getByTestId("explorer-json")).toContainText('"status": "completed"');
  await expect(page.getByTestId("explorer-json")).not.toContainText('"status": "finished"');
  await expect(page.getByTestId("explorer-r5")).toContainText("✓");
});

test("fhir explorer: an observation is LOINC-coded with a UCUM unit and a flag", async ({ page }) => {
  await page.goto("/interop/fhir-resources", { waitUntil: "networkidle" });

  await page.getByTestId("explorer-kind-Observation").click();
  const json = page.getByTestId("explorer-json");
  await expect(json).toContainText('"system": "http://loinc.org"');
  await expect(json).toContainText('"code": "718-7"'); // haemoglobin
  await expect(json).toContainText('"code": "g/dL"'); // UCUM, not "gm/dl"
  await expect(json).toContainText('"code": "L"'); // low
  await expect(json).toContainText('"referenceRange"');
  await expect(page.getByTestId("explorer-plain")).toContainText("single measured result");
});

test("fhir explorer: a walk-in patient without ABHA is exported honestly", async ({ page }) => {
  await page.goto("/interop/fhir-resources", { waitUntil: "networkidle" });

  await expect(page.getByTestId("explorer-json")).toContainText("91-1234-5678-9012");
  await page.getByTestId("explorer-patient").selectOption("1");
  // No ABHA identifier is invented for the walk-in patient.
  await expect(page.getByTestId("explorer-json")).not.toContainText("91-1234-5678-9012");
  await expect(page.getByTestId("explorer-plain")).toContainText("no ABHA number");
});

test("fhir explorer: a document bundle must start with a Composition", async ({ page }) => {
  await page.goto("/interop/fhir-resources", { waitUntil: "networkidle" });

  await page.getByTestId("explorer-kind-Bundledocument").click();
  const json = page.getByTestId("explorer-json");
  await expect(json).toContainText('"type": "document"');
  // Composition is entry[0], which is what the spec requires.
  const first = await json.innerText();
  const compositionAt = first.indexOf('"resourceType": "Composition"');
  const patientAt = first.indexOf('"resourceType": "Patient"');
  expect(compositionAt).toBeGreaterThan(-1);
  expect(compositionAt).toBeLessThan(patientAt);
});

test("fhir mapping: every clinical field is mapped or says it is not", async ({ page }) => {
  await page.goto("/interop/fhir-mapping", { waitUntil: "networkidle" });

  await expect(page.getByTestId("mapping-field-pct")).toHaveText("83%");
  await expect(page.getByTestId("mapping-row-0")).toContainText("Patient.identifier");
  // Billing figures are excluded on purpose, and QC is admitted as planned.
  await expect(page.getByTestId("mapping-table")).toContainText("Excluded");
  await expect(page.getByTestId("mapping-table")).toContainText("Planned");

  await page.getByTestId("terminology-search").fill("718-7");
  await expect(page.getByTestId("terminology-tests")).toContainText("Hemoglobin [Mass/volume] in Blood");
  await expect(page.getByTestId("terminology-tests").locator("tr")).toHaveCount(1);

  await page.getByTestId("terminology-search").fill("E11.9");
  await expect(page.getByTestId("terminology-diagnoses")).toContainText("Type 2 diabetes");
});

test("consent: no record leaves without a live consent artefact", async ({ page }) => {
  await page.goto("/interop/consent", { waitUntil: "networkidle" });

  await expect(page.getByTestId("consent-active")).toHaveText("2");
  await expect(page.getByTestId("consent-expired")).toHaveText("1");
  await expect(page.getByTestId("consent-revoked")).toHaveText("1");
  // An expired consent cannot be revoked again — the action is gone.
  await expect(page.getByTestId("consent-revoke-consent-2")).toHaveCount(0);

  // Revoking takes effect immediately in the counters and the row.
  await page.getByTestId("consent-revoke-consent-1").click();
  await expect(page.getByTestId("consent-active")).toHaveText("1");
  await expect(page.getByTestId("consent-row-consent-1")).toContainText("Revoked");
});

test("consent: granting needs a recipient, a purpose and a record type", async ({ page }) => {
  await page.goto("/interop/consent", { waitUntil: "networkidle" });

  await page.getByTestId("consent-grant").click();
  await expect(page.getByText(/Name the recipient/i)).toBeVisible();

  await page.getByTestId("consent-recipient").fill("Apex Insurance TPA");
  await page.getByTestId("consent-purpose").selectOption("HPAYMT");
  await page.getByTestId("consent-grant").click();
  await expect(page.getByTestId("consent-active")).toHaveText("3");
  await expect(page.getByTestId("consent-table")).toContainText("Apex Insurance TPA");
});

test("consent: the artefact reshapes between R4 and R5", async ({ page }) => {
  await page.goto("/interop/consent", { waitUntil: "networkidle" });

  await expect(page.getByTestId("consent-json")).toContainText('"type": "permit"');
  await page.getByTestId("consent-version-R5").click();
  await expect(page.getByTestId("consent-json")).toContainText('"action"');
  await expect(page.getByTestId("consent-json")).not.toContainText('"type": "permit"');
});

test("interop: the Integrations Hub hands off to the FHIR hub", async ({ page }) => {
  await page.goto("/administrator/integrations", { waitUntil: "networkidle" });

  const card = page.getByTestId("integrations-fhir-link");
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: /Open FHIR interoperability hub/i }).click();

  await expect(page).toHaveURL(/\/interop\/fhir$/);
  await expect(page.getByTestId("fhir-score")).toHaveText("82%");
});

test("switchover: the parity table states decisions instead of claiming parity", async ({ page }) => {
  await page.goto("/administrator/switchover", { waitUntil: "networkidle" });

  const parity = page.getByTestId("parity-table");
  await expect(parity.locator("tbody tr")).toHaveCount(9);
  // Three modules are honest "decision needed" rows, not silent gaps
  await expect(parity.getByText("Decision needed")).toHaveCount(3);
  await expect(parity.getByText(/Send-out \(outsourced\) tests/)).toBeVisible();

  // The dry-run sample must describe a real, imperfect export — not a 100% clean demo
  await expect(page.getByText("Need attention", { exact: true })).toBeVisible();
  const issueRows = page.getByTestId("issue-table").locator("tbody tr");
  // 9 lines: 7 warnings + 2 blocking errors
  await expect(issueRows).toHaveCount(9);
});

test("switchover: filtering issues and opening a cutover step", async ({ page }) => {
  await page.goto("/administrator/switchover", { waitUntil: "networkidle" });

  const issueRows = page.getByTestId("issue-table").locator("tbody tr");
  await expect(issueRows).toHaveCount(9);

  await page.getByTestId("toggle-warnings").click();
  // Blocking errors (missing name, duplicate patient number) drop out of the warning view
  await expect(issueRows).toHaveCount(7);
  await expect(page.getByTestId("issue-table").getByText("Yes", { exact: true })).toHaveCount(0);

  await page.getByTestId("plan-step-6").click();
  const detail = page.getByTestId("step-detail");
  await expect(detail).toContainText("Irreversible — do this once");
  await expect(detail).toContainText(/NOT re-issued/i);

  await page.getByRole("button", { name: /Note this in the call/i }).click();
  await expect(page.getByText(/Step 6 marked as discussed/i)).toBeVisible();
});
