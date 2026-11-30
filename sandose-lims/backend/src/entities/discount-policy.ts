/**
 * Entity-level discount policy.
 *
 * A discount on a hospital bill reduces hospital revenue; a discount on a
 * pathology bill reduces the pathology company's revenue. Those are different
 * partners with different margins, so a single threshold is wrong in both
 * directions — 12% may be routine for the hospital and unacceptable for the lab.
 *
 * Each entity therefore carries three numbers:
 *   autoApprovePct  — front-desk staff may grant up to this without asking
 *   approvalPct     — the hard cap; above it the discount is refused outright
 *   (between the two, an approval is required)
 *
 * A super admin may grant anything up to the cap without a second signature —
 * that is an operating decision, made explicit rather than hidden in code.
 */
import { round2 } from '../common/gst';

export type DiscountPolicy = {
  entityCode: string;
  /** Staff may approve alone up to this percentage of the bill. */
  autoApprovePct: number;
  /** Hard ceiling. Above this the discount is declined, never queued. */
  approvalPct: number;
};

export type DiscountStatus = 'auto-approved' | 'needs-approval' | 'declined';

export type DiscountDecision = {
  entityCode: string;
  status: DiscountStatus;
  pct: number;
  amount: number;
  billAmount: number;
  netAmount: number;
  autoApprovePct: number;
  approvalPct: number;
  reason: string;
};

const pctOf = (amount: number, billAmount: number) =>
  billAmount > 0 ? Math.round((amount / billAmount) * 10000) / 100 : 0;

export function evaluateDiscount(input: {
  policy: DiscountPolicy;
  billAmount: number;
  discountAmount: number;
  role?: string;
}): DiscountDecision {
  const { policy, role } = input;
  const billAmount = round2(input.billAmount);
  const amount = round2(input.discountAmount);
  const base: DiscountDecision = {
    entityCode: policy.entityCode,
    status: 'declined',
    pct: 0,
    amount,
    billAmount,
    netAmount: billAmount,
    autoApprovePct: policy.autoApprovePct,
    approvalPct: policy.approvalPct,
    reason: '',
  };

  if (!(billAmount > 0)) return { ...base, reason: 'A discount needs a bill with a positive value' };
  if (!(amount > 0)) return { ...base, reason: 'Discount amount must be greater than zero' };
  if (amount > billAmount) {
    return { ...base, reason: 'A discount cannot exceed the bill amount' };
  }

  const pct = pctOf(amount, billAmount);
  const decision: DiscountDecision = { ...base, pct, netAmount: round2(billAmount - amount) };

  if (pct > policy.approvalPct) {
    return {
      ...decision,
      status: 'declined',
      reason:
        `${pct}% exceeds the ${policy.entityCode} ceiling of ${policy.approvalPct}%. ` +
        `Above the ceiling a discount is refused rather than queued — raise the policy deliberately if this is intended.`,
    };
  }

  if (role === 'SUPER_ADMIN') {
    return {
      ...decision,
      status: 'auto-approved',
      reason: `Super admin may grant up to the ${policy.entityCode} ceiling (${policy.approvalPct}%) without a second approval`,
    };
  }

  if (pct <= policy.autoApprovePct) {
    return {
      ...decision,
      status: 'auto-approved',
      reason: `Within the ${policy.entityCode} auto-approval limit of ${policy.autoApprovePct}%`,
    };
  }

  return {
    ...decision,
    status: 'needs-approval',
    reason:
      `${pct}% is above the ${policy.entityCode} auto-approval limit of ${policy.autoApprovePct}% ` +
      `but within the ${policy.approvalPct}% ceiling — route to an approver`,
  };
}

/** Default policy per entity type when none is configured. */
export function defaultPolicy(entityCode: string, exempt: boolean): DiscountPolicy {
  return exempt
    ? { entityCode, autoApprovePct: 10, approvalPct: 25 }
    : { entityCode, autoApprovePct: 5, approvalPct: 15 };
}

/**
 * Where a discount's money actually comes from. Used by the dual-billing screen
 * so an approver sees whose revenue is being reduced.
 */
export function discountImpact(input: {
  entityCode: string;
  billAmount: number;
  discountAmount: number;
}) {
  const amount = round2(input.discountAmount);
  return {
    entityCode: input.entityCode,
    revenueReducedBy: amount,
    note: `Reduces ${input.entityCode} revenue — this does not touch the other entity's books`,
  };
}
