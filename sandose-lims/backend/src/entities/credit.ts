/**
 * Per-entity credit control.
 *
 * A corporate account's credit limit belongs to the *entity that is owed the
 * money*, not to the patient and not to the building. Apex Hospitals may owe the
 * pathology company ₹4,00,000 on credit while having no hospital credit line at
 * all — or the reverse. The previous single `Referrer.creditLimit` could not
 * express that, so a hospital cap blocked pathology billing and vice versa.
 *
 * Rules:
 *  - limit 0 means cash-only: no credit for this entity, ever (not "unlimited").
 *  - a bill that lands exactly on the limit is allowed; the next paisa is not.
 *  - utilisation ≥ 80% is surfaced as `near-limit` so a cashier is warned before
 *    the patient is at the counter, not after.
 *  - limits are per (account, entity) and never shared.
 */
import { round2 } from '../common/gst';

export type CreditStatus = 'cash-only' | 'ok' | 'near-limit' | 'blocked';

export type CreditAccount = {
  accountCode: string;
  entityCode: string;
  /** 0 = cash only. */
  creditLimit: number;
  /** Unpaid balance on bills of *this* entity only. */
  outstanding: number;
};

export type CreditDecision = {
  accountCode: string;
  entityCode: string;
  status: CreditStatus;
  allowed: boolean;
  limit: number;
  outstanding: number;
  headroom: number;
  utilisationPct: number;
  /** How much the incoming bill overshoots the limit (0 when it fits). */
  wouldExceedBy: number;
  reason: string;
};

const utilisation = (outstanding: number, limit: number) =>
  limit > 0 ? Math.min(999, Math.round((outstanding / limit) * 1000) / 10) : 0;

/** Position only — what the credit panel shows. */
export function creditPosition(account: CreditAccount): CreditDecision {
  const limit = round2(account.creditLimit);
  const outstanding = round2(account.outstanding);

  if (limit <= 0) {
    return {
      ...account,
      status: 'cash-only',
      allowed: false,
      limit: 0,
      outstanding,
      headroom: 0,
      utilisationPct: 0,
      wouldExceedBy: 0,
      reason: 'No credit line for this entity — cash or prepaid only',
    };
  }

  const headroom = round2(limit - outstanding);
  const util = utilisation(outstanding, limit);
  const blocked = headroom <= 0;

  return {
    ...account,
    status: blocked ? 'blocked' : util >= 80 ? 'near-limit' : 'ok',
    allowed: !blocked,
    limit,
    outstanding,
    headroom: Math.max(0, headroom),
    utilisationPct: util,
    wouldExceedBy: 0,
    reason: blocked
      ? `Credit limit reached (${outstanding.toFixed(2)} of ${limit.toFixed(2)})`
      : util >= 80
        ? `${util}% of the credit line is used — ${headroom.toFixed(2)} of headroom left`
        : `${headroom.toFixed(2)} of headroom available`,
  };
}

/**
 * Position *including* a prospective bill. This is the check that runs when a
 * credit bill is issued — `allowed` is what the API turns into a 402/400.
 */
export function evaluateCredit(account: CreditAccount, billAmount: number): CreditDecision {
  const position = creditPosition(account);

  if (!(billAmount >= 0)) {
    return { ...position, allowed: false, reason: 'Bill amount cannot be negative' };
  }
  if (billAmount === 0) return position;

  if (position.limit <= 0) {
    return {
      ...position,
      allowed: false,
      wouldExceedBy: round2(billAmount),
      reason: 'No credit line for this entity — this bill must be paid in full at the counter',
    };
  }

  const projected = round2(position.outstanding + billAmount);
  const projectedUtil = utilisation(projected, position.limit);

  if (projected > position.limit) {
    return {
      ...position,
      status: 'blocked',
      allowed: false,
      utilisationPct: projectedUtil,
      wouldExceedBy: round2(projected - position.limit),
      reason:
        `This bill takes ${account.accountCode} to ${projected.toFixed(2)} against a ` +
        `${position.limit.toFixed(2)} ${position.entityCode} limit — over by ${round2(projected - position.limit).toFixed(2)}. ` +
        `Collect part payment or raise the limit; the other entity's limit is unaffected.`,
    };
  }

  return {
    ...position,
    status: projectedUtil >= 80 ? 'near-limit' : 'ok',
    allowed: true,
    headroom: round2(position.limit - projected),
    utilisationPct: projectedUtil,
    wouldExceedBy: 0,
    reason:
      projectedUtil >= 80
        ? `Allowed, but this bill takes ${account.accountCode} to ${projectedUtil}% of the ${position.entityCode} credit line`
        : `Allowed — ${round2(position.limit - projected).toFixed(2)} headroom remains on ${position.entityCode}`,
  };
}

/** Portfolio view: limits and exposure per entity, never combined into one number. */
export function creditPortfolio(accounts: CreditAccount[]) {
  const byEntity = new Map<string, { entityCode: string; accounts: number; limit: number; outstanding: number; blocked: number; cashOnly: number }>();
  for (const a of accounts) {
    const cur = byEntity.get(a.entityCode) ?? { entityCode: a.entityCode, accounts: 0, limit: 0, outstanding: 0, blocked: 0, cashOnly: 0 };
    const decision = creditPosition(a);
    cur.accounts += 1;
    cur.limit = round2(cur.limit + Math.max(0, a.creditLimit));
    cur.outstanding = round2(cur.outstanding + a.outstanding);
    if (decision.status === 'blocked') cur.blocked += 1;
    if (decision.status === 'cash-only') cur.cashOnly += 1;
    byEntity.set(a.entityCode, cur);
  }
  return [...byEntity.values()].map((e) => ({
    ...e,
    utilisationPct: e.limit > 0 ? Math.round((e.outstanding / e.limit) * 1000) / 10 : 0,
    headroom: round2(Math.max(0, e.limit - e.outstanding)),
  }));
}
