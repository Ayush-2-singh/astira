import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  const centre = await prisma.centre.upsert({
    where: { code: '13817' },
    update: {},
    create: { code: '13817', name: 'LAPETOS HEALTHCARE', city: 'Lucknow' },
  });

  const admin = await prisma.user.upsert({
    where: { email: 'admin@lapetos.in' },
    update: {},
    create: {
      email: 'admin@lapetos.in',
      name: 'LAPETOS-Admin',
      password: await bcrypt.hash('Admin@123', 10),
      role: 'SUPER_ADMIN',
      centreId: centre.id,
    },
  });

  // Phase 7: franchises that get B2B GST invoices (type Franchise in the portal).
  const franchises = [
    { code: 'FR-2201', name: 'Wellness Franchise — Gachibowli', commissionPct: 18, creditLimit: 80000 },
    { code: 'FR-2202', name: 'Lapetos Franchise — Banjara Hills', commissionPct: 16, creditLimit: 60000 },
    { code: 'FR-2203', name: 'Apex Hospitals', commissionPct: 8, creditLimit: 150000 },
  ];
  for (const f of franchises) {
    await prisma.referrer.upsert({
      where: { code: f.code },
      update: { commissionPct: f.commissionPct, creditLimit: f.creditLimit },
      create: { ...f, type: 'Franchise', email: `${f.code.toLowerCase()}@lapetos.in` },
    });
  }

  // Phase 8: the two legal entities. The hospital is GST-exempt healthcare; the
  // pathology lab is a different company (different GSTIN, different state).
  const entities = [
    {
      code: 'HSP', name: 'Lapetos Hospital', legalName: 'Lapetos Healthcare Pvt Ltd',
      type: 'HOSPITAL', gstin: '36AABCH1234M1ZQ', stateCode: '36', invoicePrefix: 'HSP',
      exempt: true, gstRate: 0, address: 'Jubilee Hills, Hyderabad 500033', isDefault: true,
      // Exempt healthcare: staff may waive a tenth of the bill, a rupee more needs an approver.
      discountAutoPct: 10, discountMaxPct: 25,
    },
    {
      code: 'PATH', name: 'Lapetos Pathology', legalName: 'Lapetos Diagnostics LLP',
      type: 'PATHOLOGY', gstin: '27AABCP4567N1ZX', stateCode: '27', invoicePrefix: 'PATH',
      exempt: false, gstRate: 5, address: 'Andheri East, Mumbai 400069', isDefault: false,
      // Taxable diagnostics: a tighter leash, because the 5% GST is due regardless of discount.
      discountAutoPct: 5, discountMaxPct: 15,
    },
  ];
  for (const e of entities) {
    await prisma.billingEntity.upsert({
      where: { code: e.code },
      update: { discountAutoPct: e.discountAutoPct, discountMaxPct: e.discountMaxPct },
      create: e,
    });
  }

  // Phase 9: credit is a per-entity fact. Apex Hospitals has a pathology credit
  // line but is cash-only with the hospital — the whole point of the feature is
  // that the hospital cap must not block lab billing, or the reverse.
  const creditLines = [
    { referrerCode: 'FR-2203', entityCode: 'PATH', creditLimit: 150000 },
    { referrerCode: 'FR-2203', entityCode: 'HSP', creditLimit: 0 },
    { referrerCode: 'FR-2201', entityCode: 'HSP', creditLimit: 40000 },
  ];
  for (const line of creditLines) {
    const entity = await prisma.billingEntity.findUnique({ where: { code: line.entityCode } });
    if (!entity) continue;
    await prisma.referrerCredit.upsert({
      where: { referrerCode_entityId: { referrerCode: line.referrerCode, entityId: entity.id } },
      update: { creditLimit: line.creditLimit },
      create: { referrerCode: line.referrerCode, entityId: entity.id, creditLimit: line.creditLimit },
    });
  }

  // ASTIRA CX400 (ASTM E1394) chemistry panel. Codes are the machine's own
  // parameter names, so bridge results match without a mapping file — check the
  // analyser printout during commissioning; anything else lands in the bridge
  // card as "unmapped" and can be pointed at a test via BRIDGE_MAP_FILE.
  const CX400_MACHINE = 'ASTIRA_CMS-467';
  const cx400Panel = [
    { code: 'CREAT(ENZ)', name: 'Creatinine (enzymatic)', price: 120, low: '0.7', high: '1.3', unit: 'mg/dL' },
    { code: 'UREA', name: 'Urea', price: 100, low: '15', high: '40', unit: 'mg/dL' },
    { code: 'URIC ACID', name: 'Uric acid', price: 120, low: '3.5', high: '7.2', unit: 'mg/dL' },
    { code: 'GLU', name: 'Glucose, fasting', price: 60, low: '70', high: '100', unit: 'mg/dL' },
    { code: 'ALT (SGPT)', name: 'ALT (SGPT)', price: 150, low: '7', high: '56', unit: 'U/L' },
    { code: 'AST (SGOT)', name: 'AST (SGOT)', price: 150, low: '10', high: '40', unit: 'U/L' },
    { code: 'ALP', name: 'Alkaline phosphatase', price: 150, low: '44', high: '147', unit: 'U/L' },
    { code: 'T.BIL', name: 'Bilirubin, total', price: 120, low: '0.3', high: '1.2', unit: 'mg/dL' },
    { code: 'D.BIL', name: 'Bilirubin, direct', price: 120, low: '0', high: '0.3', unit: 'mg/dL' },
    { code: 'TP', name: 'Total protein', price: 120, low: '6.4', high: '8.3', unit: 'g/dL' },
    { code: 'ALB', name: 'Albumin', price: 100, low: '3.5', high: '5.2', unit: 'g/dL' },
    { code: 'CHOL', name: 'Cholesterol, total', price: 150, low: '125', high: '200', unit: 'mg/dL' },
    { code: 'TG', name: 'Triglycerides', price: 150, low: '40', high: '150', unit: 'mg/dL' },
    { code: 'HDL', name: 'HDL cholesterol', price: 180, low: '40', high: '60', unit: 'mg/dL' },
    { code: 'CALCIUM', name: 'Calcium, total', price: 150, low: '8.4', high: '10.2', unit: 'mg/dL' },
    { code: 'NA+', name: 'Sodium', price: 150, low: '135', high: '145', unit: 'mmol/L' },
    { code: 'K+', name: 'Potassium', price: 150, low: '3.5', high: '5.1', unit: 'mmol/L' },
  ];

  for (const t of cx400Panel) {
    const test = await prisma.testMaster.upsert({
      where: { code: t.code },
      update: {
        name: t.name,
        department: 'Biochemistry',
        machine: CX400_MACHINE,
        price: t.price,
        isActive: true,
      },
      create: {
        code: t.code,
        name: t.name,
        department: 'Biochemistry',
        machine: CX400_MACHINE,
        price: t.price,
        tatHours: 8,
      },
    });

    // Re-seeding must not pile up ranges for the same centre/machine/test.
    await prisma.referenceRange.deleteMany({
      where: { centreId: centre.id, machine: CX400_MACHINE, testId: test.id },
    });
    await prisma.referenceRange.create({
      data: {
        test: t.code,
        testId: test.id,
        centreId: centre.id,
        machine: CX400_MACHINE,
        low: t.low,
        high: t.high,
        unit: t.unit,
      },
    });
  }

  console.log('Seeded admin:', admin.email);
  console.log(`Seeded billing entities: ${entities.map((e) => `${e.code} (${e.invoicePrefix})`).join(', ')}`);
  console.log(`Seeded franchises: ${franchises.map((f) => f.code).join(', ')}`);
  console.log(`Seeded credit lines: ${creditLines.map((c) => `${c.referrerCode}/${c.entityCode} = ${c.creditLimit}`).join(', ')}`);
  console.log(
    `Seeded CX400 panel (${CX400_MACHINE}): ${cx400Panel.map((t) => t.code).join(', ')}`,
  );
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
