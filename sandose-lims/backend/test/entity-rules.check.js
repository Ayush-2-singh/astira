/**
 * Phase 9 rules: per-entity credit control, entity discount policy, refund
 * routing through inter-entity payables, and the consolidated insurance
 * statement.
 *
 * These are pure functions on purpose — the money maths is the part that must be
 * provably right, so it is tested without a database in the way. The single
 * recurring theme: **nothing may silently migrate between the two entities.**
 * A hospital limit cannot block pathology billing, a hospital discount cannot
 * reduce pathology revenue, and a refund of pathology money taken at the
 * hospital desk must come back out of the hospital's payable.
 */

const BACKEND_ROOT = require('node:path').resolve(__dirname, '..');
const base = BACKEND_ROOT + '/dist/entities';
const { creditPosition, evaluateCredit, creditPortfolio } = require(`${base}/credit.js`);
const { evaluateDiscount, defaultPolicy, discountImpact } = require(`${base}/discount-policy.js`);
const { planRefund, validateRefundAmount } = require(`${base}/refund-routing.js`);
const { summariseStatement, patientStatementPdfBuffer } = require(`${base}/patient-statement.js`);

let fail = 0;
const check = (name, cond, extra) => {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra !== undefined ? ' — ' + extra : ''}`);
  if (!cond) fail++;
};

// ── 1. Credit is per (account, entity) ────────────────────────────────────────
{
  const apexPath = { accountCode: 'APEX', entityCode: 'PATH', creditLimit: 400000, outstanding: 100000 };
  const apexHosp = { accountCode: 'APEX', entityCode: 'HSP', creditLimit: 0, outstanding: 0 };

  const pathBill = evaluateCredit(apexPath, 50000);
  check('pathology credit line allows a 50,000 bill', pathBill.allowed === true);
  check('headroom is leftover after this bill', pathBill.headroom === 250000, String(pathBill.headroom));
  check('utilisation includes the prospective bill', pathBill.utilisationPct === 37.5, String(pathBill.utilisationPct));
  check('fits inside the line so nothing exceeds', pathBill.wouldExceedBy === 0);

  // The same account has no hospital credit at all.
  const hospBill = evaluateCredit(apexHosp, 50000);
  check('hospital limit 0 blocks hospital credit', hospBill.allowed === false);
  check('limit 0 is cash-only, not unlimited', hospBill.status === 'cash-only', hospBill.status);
  check('cash-only reason is scoped to this entity', /for this entity/.test(hospBill.reason), hospBill.reason);
  check('cash-only reason tells the cashier to collect', /paid in full at the counter/.test(hospBill.reason));
  check('cash-only reports the whole bill as unusable', hospBill.wouldExceedBy === 50000, String(hospBill.wouldExceedBy));

  // …and the block does not leak sideways.
  check('hospital block does not affect the pathology line', pathBill.allowed === true);
  const nearReason = evaluateCredit({ ...apexPath, outstanding: 380000 }, 5000);
  check('near-limit reason names the entity whose limit is at play', /PATH credit line/.test(nearReason.reason), nearReason.reason);
  check('near-limit warning quotes the projection', /96\.3%|96\.25%/.test(nearReason.reason), nearReason.reason);

  // Exactly on the limit is allowed; one paisa more is not.
  const onLimit = evaluateCredit({ ...apexPath, outstanding: 350000 }, 50000);
  check('bill landing exactly on the limit is allowed', onLimit.allowed === true);
  check('exactly-on-limit leaves zero headroom', onLimit.headroom === 0, String(onLimit.headroom));
  const over = evaluateCredit({ ...apexPath, outstanding: 350000 }, 50000.01);
  check('one paisa over the limit is refused', over.allowed === false);
  check('overshoot amount is reported', over.wouldExceedBy === 0.01, String(over.wouldExceedBy));

  // Utilisation warning band.
  const near = evaluateCredit({ ...apexPath, outstanding: 320000 }, 10000);
  check('80% utilisation is near-limit', near.status === 'near-limit', `${near.utilisationPct}%`);
  check('near-limit still allows the bill', near.allowed === true);
  const atLimit = creditPosition({ ...apexPath, outstanding: 400000 });
  check('fully drawn position is blocked', atLimit.status === 'blocked' && atLimit.allowed === false);

  // Comparing across entities — the point of the feature.
  const portfolio = creditPortfolio([apexPath, apexHosp]);
  check('portfolio has one line per entity', portfolio.length === 2, String(portfolio.length));
  const pathLine = portfolio.find((l) => l.entityCode === 'PATH');
  const hospLine = portfolio.find((l) => l.entityCode === 'HSP');
  check('pathology line keeps its own limit', pathLine.limit === 400000, String(pathLine.limit));
  check('pathology headroom is 3,00,000', pathLine.headroom === 300000, String(pathLine.headroom));
  check('hospital line has no limit of its own', hospLine.limit === 0, String(hospLine.limit));
  check('hospital credit line counts as cash-only', hospLine.cashOnly === 1, String(hospLine.cashOnly));
  check('no combined limit is ever produced', !portfolio.some((l) => 'combinedLimit' in l));
}

// ── 2. Discount policy belongs to the entity whose revenue it reduces ────────
{
  const hospPolicy = defaultPolicy('HSP', true);
  const pathPolicy = defaultPolicy('PATH', false);

  check('exempt hospital default auto-approve is 10%', hospPolicy.autoApprovePct === 10);
  check('exempt hospital default ceiling is 25%', hospPolicy.approvalPct === 25);
  check('taxable pathology default auto-approve is 5%', pathPolicy.autoApprovePct === 5);
  check('taxable pathology default ceiling is 15%', pathPolicy.approvalPct === 15);

  const auto = evaluateDiscount({ policy: hospPolicy, billAmount: 10000, discountAmount: 800 });
  check('8% at the hospital is auto-approved', auto.status === 'auto-approved', auto.status);
  check('discount percentage is computed', auto.pct === 8, String(auto.pct));
  check('net amount is bill minus discount', auto.netAmount === 9200, String(auto.netAmount));

  const exactlyAuto = evaluateDiscount({ policy: hospPolicy, billAmount: 10000, discountAmount: 1000 });
  check('exactly the auto-approve limit needs no approver', exactlyAuto.status === 'auto-approved');

  const needsApproval = evaluateDiscount({ policy: hospPolicy, billAmount: 10000, discountAmount: 1500 });
  check('15% at the hospital routes to an approver', needsApproval.status === 'needs-approval', needsApproval.status);
  check('approval reason names the entity', /HSP/.test(needsApproval.reason), needsApproval.reason);

  const tooMuch = evaluateDiscount({ policy: hospPolicy, billAmount: 10000, discountAmount: 3000 });
  check('30% is declined, never queued', tooMuch.status === 'declined', tooMuch.status);
  check('declined reason names the ceiling', /25/.test(tooMuch.reason), tooMuch.reason);

  const exactCeiling = evaluateDiscount({ policy: hospPolicy, billAmount: 10000, discountAmount: 2500 });
  check('exactly the ceiling is still approvable', exactCeiling.status === 'needs-approval', exactCeiling.status);

  // The same 8% that was routine at the hospital is over pathology's ceiling.
  const pathSame = evaluateDiscount({ policy: pathPolicy, billAmount: 10000, discountAmount: 800 });
  check('8% at pathology needs approval, not auto', pathSame.status === 'needs-approval', pathSame.status);
  const pathOver = evaluateDiscount({ policy: pathPolicy, billAmount: 10000, discountAmount: 2000 });
  check('20% exceeds pathology ceiling and is declined', pathOver.status === 'declined', pathOver.status);

  // SUPER_ADMIN may go to the ceiling without a second approver.
  const adminAuto = evaluateDiscount({ policy: hospPolicy, billAmount: 10000, discountAmount: 2000, role: 'SUPER_ADMIN' });
  check('SUPER_ADMIN auto-approves up to the ceiling', adminAuto.status === 'auto-approved', adminAuto.status);
  const adminOver = evaluateDiscount({ policy: hospPolicy, billAmount: 10000, discountAmount: 2600, role: 'SUPER_ADMIN' });
  check('SUPER_ADMIN is still bound by the ceiling', adminOver.status === 'declined', adminOver.status);

  // Degenerate inputs must not produce a free discount.
  const zeroBill = evaluateDiscount({ policy: hospPolicy, billAmount: 0, discountAmount: 500 });
  check('discount on a zero bill is refused', zeroBill.status === 'declined', zeroBill.status);
  const negative = evaluateDiscount({ policy: hospPolicy, billAmount: 10000, discountAmount: -500 });
  check('negative discount is refused', negative.status === 'declined', negative.status);
  const full = evaluateDiscount({ policy: hospPolicy, billAmount: 10000, discountAmount: 10000 });
  check('100% discount is declined', full.status === 'declined');
  const rounded = evaluateDiscount({ policy: hospPolicy, billAmount: 1234.56, discountAmount: 100 });
  check('paisa-level discount percentage is 8.1%', rounded.pct === 8.1, String(rounded.pct));

  const impact = discountImpact({ entityCode: 'PATH', billAmount: 10000, discountAmount: 800 });
  check('impact says whose revenue drops', impact.revenueReducedBy === 800 && /PATH/.test(impact.note), impact.note);
  check(
    "impact says the other entity's books are untouched",
    /does not touch the other entity/.test(impact.note),
  );
}

// ── 3. Refunds follow the money back to whoever holds it ─────────────────────
{
  // Pathology bill 1,838 paid 1,238 at the hospital desk and 600 at the lab.
  const receipts = [
    { receiptNo: 'RCPT/1', amount: 1238, collectedByEntityCode: 'HSP' },
    { receiptNo: 'RCPT/2', amount: 600, collectedByEntityCode: 'PATH' },
  ];
  const ownerEntityCode = 'PATH';

  const partRefund = planRefund({ ownerEntityCode, receipts, amount: 500 });
  check('a small refund is allowed', partRefund.ok === true);
  check('refund consumes the oldest receipt first', partRefund.routes[0].amount === 500, JSON.stringify(partRefund.routes));
  check('oldest receipt was taken by the hospital', partRefund.routes[0].collectorEntityCode === 'HSP');
  check('hospital collection is flagged inter-entity', partRefund.routes[0].interEntity === true);
  check('refund is paid by the owner (the lab)', partRefund.refundedBy === 'collector');
  check('hospital payable drops by the refunded 500', partRefund.settlementDeltas[0].remittedDelta === 500, JSON.stringify(partRefund.settlementDeltas));
  check('payable drop is booked against the owner', partRefund.settlementDeltas[0].beneficiaryEntityCode === 'PATH');
  check('nothing was already settled', partRefund.payableAlreadySettled === 0);
  check('reason states the payable movement', /payable drops by 500/.test(partRefund.reason), partRefund.reason);

  // A refund larger than the hospital's collection spills into the lab's own.
  const spill = planRefund({ ownerEntityCode, receipts, amount: 1500 });
  check('refund spanning both receipts is allowed', spill.ok === true);
  check('refund is split across two collectors', spill.routes.length === 2, JSON.stringify(spill.routes));
  check('first leg takes the whole hospital receipt', spill.routes[0].amount === 1238, String(spill.routes[0].amount));
  check('second leg takes the rest from the lab', spill.routes[1].amount === 262, String(spill.routes[1].amount));
  check('only the hospital leg moves the payable', spill.settlementDeltas.length === 1, JSON.stringify(spill.settlementDeltas));
  check('payable drop capped at what the hospital took', spill.settlementDeltas[0].remittedDelta === 1238, String(spill.settlementDeltas[0].remittedDelta));

  // Refunding more than was ever collected is impossible.
  const tooMuch = planRefund({ ownerEntityCode, receipts, amount: 2000 });
  check('refund above total collected is refused', tooMuch.ok === false);
  check('refusal states the refundable balance', /1838/.test(tooMuch.reason), tooMuch.reason);
  const zero = planRefund({ ownerEntityCode, receipts, amount: 0 });
  check('zero refund is refused', zero.ok === false);
  const negative = planRefund({ ownerEntityCode, receipts, amount: -100 });
  check('negative refund is refused', negative.ok === false);

  // Cumulative refunds cannot exceed collections either.
  const second = planRefund({ ownerEntityCode, receipts, amount: 400, refundedSoFar: 1500 });
  check('a second refund is checked against the running total', second.ok === false, second.reason);
  const lastBit = planRefund({ ownerEntityCode, receipts, amount: 338, refundedSoFar: 1500 });
  check('the last refundable paisa is allowed', lastBit.ok === true, lastBit.reason);

  // Money the hospital already remitted cannot be clawed back from the payable.
  const remitted = planRefund({
    ownerEntityCode,
    receipts,
    amount: 1000,
    remittedToDate: [{ collectorEntityCode: 'HSP', remitted: 1238 }],
  });
  check('remitted collection still refunds', remitted.ok === true);
  check('payable cannot go negative for remitted money', remitted.settlementDeltas.length === 0, JSON.stringify(remitted.settlementDeltas));
  check('remitted portion is reported separately', remitted.payableAlreadySettled === 1000, String(remitted.payableAlreadySettled));
  check('reason warns there is no open payable', /no open payable/.test(remitted.reason), remitted.reason);

  // Partially remitted: only the still-held part reduces the payable.
  const partial = planRefund({
    ownerEntityCode,
    receipts,
    amount: 1000,
    remittedToDate: [{ collectorEntityCode: 'HSP', remitted: 500 }],
  });
  check('partially remitted payable drops only by the held part', partial.settlementDeltas[0].remittedDelta === 738, String(partial.settlementDeltas[0].remittedDelta));
  check('remainder is flagged as already settled', partial.payableAlreadySettled === 262, String(partial.payableAlreadySettled));

  // A hospital bill paid at the hospital desk has no settlement impact at all.
  const own = planRefund({
    ownerEntityCode: 'HSP',
    receipts: [{ receiptNo: 'RCPT/9', amount: 6250, collectedByEntityCode: 'HSP' }],
    amount: 6250,
  });
  check('own-entity refund is paid by the owner', own.refundedBy === 'owner');
  check('own-entity refund has no settlement delta', own.settlementDeltas.length === 0);
  check('own-entity reason says no settlement impact', /no settlement impact/.test(own.reason), own.reason);

  check('validate: refund within balance', validateRefundAmount(500, 1838, 0).ok === true);
  check('validate: refund above balance', validateRefundAmount(1900, 1838, 0).ok === false);
  check('validate: refundable accounts for prior refunds', validateRefundAmount(100, 1838, 1800).ok === false);
  check('validate: refundable balance is exposed', validateRefundAmount(0, 1838, 800).refundable === 1038, String(validateRefundAmount(0, 1838, 800).refundable));
}

// ── 4. Consolidated statement: two suppliers, one summary ────────────────────
{
  const model = {
    patientName: 'Ramesh Kumar',
    visitNo: 'VIS-8841',
    generatedAt: new Date('2026-11-22T10:00:00Z'),
    groups: [
      {
        entityCode: 'HSP',
        legalName: 'Lapetos Healthcare Pvt Ltd',
        gstin: '36AABCH1234M1ZQ',
        stateCode: '36',
        exempt: true,
        gstRate: 0,
        bills: [
          {
            billNo: 'HSP/2026-27/000231',
            date: new Date('2026-11-21T09:00:00Z'),
            lines: [{ description: 'Consultation', amount: 3000 }, { description: 'Bed charges', amount: 3250 }],
            taxable: 6250,
            cgst: 0,
            sgst: 0,
            igst: 0,
            roundOff: 0,
            total: 6250,
            paid: 6250,
            exempt: true,
          },
        ],
      },
      {
        entityCode: 'PATH',
        legalName: 'Lapetos Diagnostics LLP',
        gstin: '27AABCP4567N1ZX',
        stateCode: '27',
        exempt: false,
        gstRate: 5,
        bills: [
          {
            billNo: 'PATH/2026-27/001482',
            date: new Date('2026-11-21T09:05:00Z'),
            lines: [{ description: 'CBC', amount: 1750 }],
            taxable: 1750,
            cgst: 43.75,
            sgst: 43.75,
            igst: 0,
            roundOff: 0.5,
            total: 1838,
            paid: 0,
            exempt: false,
          },
        ],
      },
    ],
  };

  const summary = summariseStatement(model);
  check('statement has one group per entity', summary.groups.length === 2, String(summary.groups.length));
  check('each group keeps its own GSTIN', summary.groups.every((g) => g.gstin.length === 15));
  check('hospital group total is 6,250', summary.groups[0].total === 6250, String(summary.groups[0].total));
  check('hospital group carries no tax', summary.groups[0].tax === 0);
  check('pathology group total is 1,838', summary.groups[1].total === 1838, String(summary.groups[1].total));
  check('pathology group tax is 87.50', summary.groups[1].tax === 87.5, String(summary.groups[1].tax));
  check('pathology group shows a balance of 1,838', summary.groups[1].balance === 1838, String(summary.groups[1].balance));
  check('hospital group shows a zero balance', summary.groups[0].balance === 0, String(summary.groups[0].balance));

  check('combined total is 8,088', summary.combined.total === 8088, String(summary.combined.total));
  check('combined tax is 87.50 (not double-counted)', summary.combined.tax === 87.5, String(summary.combined.tax));
  check('combined balance is 1,838', summary.combined.balance === 1838, String(summary.combined.balance));
  check('invoice count is reported', summary.invoices === 2, String(summary.invoices));
  check('combined figure is labelled a summary only', /summary for the claim form/i.test(summary.note), summary.note);
  check('note says each entity issued its own invoice', /own tax invoice/i.test(summary.note));

  // The PDF must actually render, and must not throw on the ₹-less font.
  patientStatementPdfBuffer(model).then((buf) => {
    check('statement PDF is produced', Buffer.isBuffer(buf) && buf.length > 2000, `${buf.length} bytes`);
    check('statement PDF is a real PDF', buf.slice(0, 5).toString() === '%PDF-');
    finish();
  }).catch((err) => {
    check('statement PDF renders without error', false, String(err && err.message));
    finish();
  });
}

function finish() {
  console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
  process.exit(fail === 0 ? 0 : 1);
}
