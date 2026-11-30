/**
 * Dual-entity billing checks: GSTIN validation, per-entity numbering, exempt vs
 * taxable treatment, the two-GSTIN guard, and inter-entity settlement.
 *
 * The guard tests matter most. If a hospital charge and a lab charge can end up
 * on one invoice, the output is a defective tax document — so every way of
 * mixing them is exercised, not just the happy path.
 */

const BACKEND_ROOT = require('node:path').resolve(__dirname, '..');
const base = BACKEND_ROOT + '/dist/entities';
const {
  gstinCheckDigit,
  isValidGstin,
  gstinStateCode,
  financialYear,
  formatBillNo,
  formatReceiptNo,
  parseSequence,
  taxTreatment,
  computeBillTax,
  offendingLines,
  validateEntity,
  settlementPositions,
  planBills,
} = require(`${base}/billing-entity.js`);
const { computeGst } = require(BACKEND_ROOT + '/dist/common/gst.js');

let fail = 0;
const check = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra !== undefined ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};

// The two entities the system ships with.
const HOSPITAL = {
  code: 'HSP', name: 'Lapetos Hospital', legalName: 'Lapetos Healthcare Pvt Ltd',
  type: 'HOSPITAL', gstin: '36AABCH1234M1ZQ', stateCode: '36',
  invoicePrefix: 'HSP', exempt: true, gstRate: 0, defaultSacCode: '999312',
};
const PATHOLOGY = {
  code: 'PATH', name: 'Lapetos Pathology', legalName: 'Lapetos Diagnostics LLP',
  type: 'PATHOLOGY', gstin: '27AABCP4567N1ZX', stateCode: '27',
  invoicePrefix: 'PATH', exempt: false, gstRate: 5, defaultSacCode: '999312',
};

// ── GSTIN structure + checksum ──
check('valid hospital GSTIN passes', isValidGstin(HOSPITAL.gstin) === true);
check('valid pathology GSTIN passes', isValidGstin(PATHOLOGY.gstin) === true);
check('check digit for 36AABCH1234M1Z is Q', gstinCheckDigit('36AABCH1234M1Z') === 'Q', gstinCheckDigit('36AABCH1234M1Z'));
check('state code read from GSTIN', gstinStateCode(PATHOLOGY.gstin) === '27');
check('lowercase GSTIN still validates', isValidGstin(PATHOLOGY.gstin.toLowerCase()) === true);
check('transposed PAN digit is rejected', isValidGstin('36AABCH1234M1ZQ'.replace('1234', '1243')) === false);
check('wrong check digit is rejected', isValidGstin('36AABCH1234M1ZZ') === false);
check('truncated GSTIN is rejected', isValidGstin('36AABCH1234M1Z') === false);
check('garbage is rejected', isValidGstin('NOT-A-GSTIN') === false);
check('14-char input has no check digit', gstinCheckDigit('36AABCH1234M1') === null);

// ── Numbering: two series that never interleave ──
check('FY is April–March (2026-03-31)', financialYear(new Date('2026-03-31')) === '2025-26');
check('FY is April–March (2026-04-01)', financialYear(new Date('2026-04-01')) === '2026-27');
check('hospital bill number', formatBillNo('HSP', '2026-27', 231) === 'HSP/2026-27/000231', formatBillNo('HSP', '2026-27', 231));
check('pathology bill number', formatBillNo('PATH', '2026-27', 1482) === 'PATH/2026-27/001482', formatBillNo('PATH', '2026-27', 1482));
check('series differ by prefix, never by counter', formatBillNo('HSP', '2026-27', 1) !== formatBillNo('PATH', '2026-27', 1));
check('receipt number is its own series', formatReceiptNo('PATH', '2026-27', 915) === 'PATH/RCPT/2026-27/000915', formatReceiptNo('PATH', '2026-27', 915));
check('sequence is 6 digits (grows past 999,999 safely)', formatBillNo('PATH', '2026-27', 1234567) === 'PATH/2026-27/1234567');
check('sequence parses back', parseSequence('PATH/2026-27/001482') === 1482, String(parseSequence('PATH/2026-27/001482')));
let threw = false;
try { formatBillNo('PATH', '2026-27', 0); } catch { threw = true; }
check('sequence 0 is rejected', threw);

// ── Tax treatment ──
{
  const hospital = taxTreatment(HOSPITAL);
  check('hospital is exempt', hospital.exempt === true && hospital.rate === 0);
  check('hospital exemption cites the notification', hospital.reason.includes('Notification 12/2017'), hospital.reason);
  const path = taxTreatment(PATHOLOGY);
  check('pathology is taxable at 5%', path.exempt === false && path.rate === 5);
  check('pathology reason names the SAC', path.reason.includes('999312'));
}

// ── Exempt bill: no tax at all, still rounded to the rupee ──
{
  const t = computeBillTax(HOSPITAL, 2450.4, '36');
  check('exempt bill has zero CGST/SGST/IGST', t.cgst === 0 && t.sgst === 0 && t.igst === 0);
  check('exempt bill total is the taxable amount rounded', t.grandTotal === 2450, String(t.grandTotal));
  check('exempt bill exposes the round-off', Math.abs(t.roundOff + 0.4) < 1e-9, String(t.roundOff));
  check('exempt bill still carries the GSTIN', t.gstin === HOSPITAL.gstin);
  check('exempt flag survives onto the bill', t.exempt === true);
}

// ── Taxable bill: intra-state (pathology is in 27, patient in 27) ──
{
  const t = computeBillTax(PATHOLOGY, 1200, '27');
  check('intra-state pathology splits CGST/SGST', t.cgst === 30 && t.sgst === 30 && t.igst === 0, `${t.cgst}/${t.sgst}/${t.igst}`);
  check('intra-state total is 1260', t.grandTotal === 1260, String(t.grandTotal));
  check('supply type labelled intra-state', t.supplyType === 'intra-state');
}
// ── Taxable bill: inter-state (patient from the hospital's state 36) ──
{
  const t = computeBillTax(PATHOLOGY, 1200, '36');
  check('inter-state pathology charges IGST', t.igst === 60 && t.cgst === 0 && t.sgst === 0, `${t.cgst}/${t.sgst}/${t.igst}`);
  check('inter-state supply labelled', t.supplyType === 'inter-state');
  check('grand total identical either way', t.grandTotal === 1260, String(t.grandTotal));
}
// ── Zero-rated but taxable entity stays taxable (a 0% taxable is not exempt) ──
{
  const zeroRated = { ...PATHOLOGY, gstRate: 0 };
  const t = computeBillTax(zeroRated, 500, '27');
  check('GST rate 0 is taxable-with-no-tax, not exempt', t.exempt === false && t.tax === 0);
}
// ── Round-off on a taxable bill ──
{
  const t = computeBillTax(PATHOLOGY, 999.5, '27');
  check('taxable grand total is a whole rupee', Number.isInteger(t.grandTotal), String(t.grandTotal));
  check('grand total = taxable + tax + roundOff', Math.abs(t.grandTotal - (t.taxable + t.tax + t.roundOff)) < 1e-9, `${t.taxable}+${t.tax}+${t.roundOff}`);
}

// ── The two-GSTIN guard ──
{
  const lines = [
    { description: 'Consultation — cardiology', amount: 800, entityCode: 'HSP' },
    { description: 'CBC', amount: 350, entityCode: 'PATH' },
    { description: 'Room charge — 1 day', amount: 4200, entityCode: 'HSP' },
  ];
  const foreign = offendingLines(lines, 'HSP');
  check('pathology line is flagged on a hospital bill', foreign.length === 1 && foreign[0].entityCode === 'PATH', `${foreign.length}`);
  check('own lines are never flagged', offendingLines(lines, 'PATH')[0].entityCode === 'HSP' && offendingLines(lines, 'PATH').length === 2);
  check('a clean bill has no offenders', offendingLines([{ description: 'CBC', amount: 350, entityCode: 'PATH' }], 'PATH').length === 0);

  // ...and the same visit is legitimately split into two bills.
  const plan = planBills(lines, [HOSPITAL, PATHOLOGY]);
  check('a mixed visit plans exactly two bills', plan.length === 2, `${plan.length}`);
  check('hospital bill carries only hospital lines', plan[0].entityCode === 'HSP' && plan[0].lines.length === 2);
  check('pathology bill carries only pathology lines', plan[1].entityCode === 'PATH' && plan[1].lines.length === 1);
  check('hospital portion is 5000', plan[0].taxable === 5000, String(plan[0].taxable));
  check('pathology portion is 350', plan[1].taxable === 350, String(plan[1].taxable));
  check('exempt flag carried into the plan', plan[0].exempt === true && plan[1].exempt === false);
}

// ── Entity validation ──
{
  const good = validateEntity({ ...HOSPITAL, existingPrefixes: [] });
  check('a complete entity validates', good.ok === true, good.errors.join('; '));

  const badGstin = validateEntity({ ...PATHOLOGY, gstin: '27AABCP4567N1ZY', existingPrefixes: [] });
  check('bad GSTIN checksum blocks save', badGstin.ok === false && badGstin.errors.some((e) => e.includes('checksum')));

  const stateMismatch = validateEntity({ ...PATHOLOGY, stateCode: '36', existingPrefixes: [] });
  check('GSTIN/state mismatch blocks save', stateMismatch.ok === false && stateMismatch.errors.some((e) => e.includes('does not match')));

  const clash = validateEntity({ ...PATHOLOGY, existingPrefixes: ['PATH'] });
  check('duplicate invoice prefix blocks save', clash.ok === false && clash.errors.some((e) => e.includes('already used')));

  const noPrefix = validateEntity({ ...PATHOLOGY, invoicePrefix: '' , existingPrefixes: [] });
  check('missing prefix blocks save', noPrefix.ok === false);

  const badState = validateEntity({ ...PATHOLOGY, stateCode: '3', existingPrefixes: [] });
  check('one-digit state code blocks save', badState.ok === false);

  const unregistered = validateEntity({ ...PATHOLOGY, gstin: null, existingPrefixes: [] });
  check('unregistered entity saves with a warning', unregistered.ok === true && unregistered.warnings.some((w) => w.includes('No GSTIN')));

  const exemptWithRate = validateEntity({ ...HOSPITAL, gstRate: 5, existingPrefixes: [] });
  check('exempt entity with a rate warns', exemptWithRate.warnings.some((w) => w.includes('ignored')));
}

// ── Inter-entity settlement ──
{
  const positions = settlementPositions([
    { collectorEntityCode: 'HSP', beneficiaryEntityCode: 'PATH', collected: 4200, remitted: 0 },
    { collectorEntityCode: 'HSP', beneficiaryEntityCode: 'PATH', collected: 1800, remitted: 0 },
    { collectorEntityCode: 'HSP', beneficiaryEntityCode: 'PATH', collected: 0, remitted: 2000 },
    { collectorEntityCode: 'PATH', beneficiaryEntityCode: 'PATH', collected: 900, remitted: 0 },
    { collectorEntityCode: 'PATH', beneficiaryEntityCode: 'HSP', collected: 500, remitted: 0 },
  ]);
  const hospOwesPath = positions.find((p) => p.collectorEntityCode === 'HSP' && p.beneficiaryEntityCode === 'PATH');
  check('same-entity collection is excluded', positions.length === 2, `${positions.length}`);
  check('collected sums across receipts', hospOwesPath.collected === 6000, String(hospOwesPath.collected));
  check('remittances subtract', hospOwesPath.outstanding === 4000, String(hospOwesPath.outstanding));
  check('direction is spelled out', hospOwesPath.direction === 'HSP owes PATH', hospOwesPath.direction);
  check('positions sorted by outstanding', positions[0].outstanding >= positions[1].outstanding);
  const reverse = positions.find((p) => p.collectorEntityCode === 'PATH' && p.beneficiaryEntityCode === 'HSP');
  check('both directions tracked separately', reverse.outstanding === 500, String(reverse.outstanding));
}

// ── Shared GST arithmetic (same code path as franchise invoicing) ──
{
  const g = computeGst(1000, 5, '36', '36');
  check('shared computeGst still splits intra-state', g.cgst === 25 && g.sgst === 25 && g.igst === 0);
  const i = computeGst(1000, 5, '36', '27');
  check('shared computeGst still splits inter-state', i.igst === 50 && i.cgst === 0);
}

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
process.exit(fail === 0 ? 0 : 1);
