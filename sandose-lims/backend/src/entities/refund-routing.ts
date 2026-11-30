/**
 * Refund routing across two entities.
 *
 * The subtle case: a pathology bill was paid at the *hospital* counter. The
 * money sits in the hospital's account, and the hospital owes it to the lab. If
 * the patient is refunded, that payable must come back down — otherwise the
 * hospital refunds cash it never held and the settlement ledger drifts from
 * reality forever.
 *
 * So a refund is planned against the receipts that funded the bill, oldest
 * first, and each consumed portion is routed to whoever actually took the money:
 *
 *   collection by the owning entity  → straight cash refund, no settlement effect
 *   collection by the other entity   → refund is paid by the owner, and the
 *                                      collector's payable drops by the same amount
 *
 * A collection that has already been remitted (settled) is flagged: the owner
 * refunds, and the payable cannot go below zero for that portion — the operator
 * must see that instead of a silently negative ledger.
 */
import { round2 } from '../common/gst';

export type RefundReceipt = {
  receiptNo: string;
  amount: number;
  /** Who physically took this money. */
  collectedByEntityCode: string;
};

export type RefundPlan = {
  ok: boolean;
  amount: number;
  /** Where the cash actually leaves from. */
  refundedBy: 'owner' | 'collector';
  ownerEntityCode: string;
  /** Portions routed per collecting entity, oldest receipt first. */
  routes: Array<{ collectorEntityCode: string; amount: number; interEntity: boolean }>;
  /** Increases the `remitted` side of the collector→owner position. */
  settlementDeltas: Array<{ collectorEntityCode: string; beneficiaryEntityCode: string; remittedDelta: number }>;
  payableAlreadySettled: number;
  reason: string;
};

/**
 * @param paidSoFar   total of non-cancelled receipts on the bill
 * @param refundedSoFar cumulative refunds already issued on this bill
 */
export function planRefund(input: {
  ownerEntityCode: string;
  receipts: RefundReceipt[];
  amount: number;
  refundedSoFar?: number;
  /** Portions of receipts already remitted by the collector to the owner. */
  remittedToDate?: Array<{ collectorEntityCode: string; remitted: number }>;
}): RefundPlan {
  const owner = input.ownerEntityCode;
  const amount = round2(input.amount);
  const refundedSoFar = round2(input.refundedSoFar ?? 0);
  const paid = round2(input.receipts.reduce((s, r) => s + r.amount, 0));
  const refundable = round2(paid - refundedSoFar);

  const empty: RefundPlan = {
    ok: false,
    amount,
    refundedBy: 'owner',
    ownerEntityCode: owner,
    routes: [],
    settlementDeltas: [],
    payableAlreadySettled: 0,
    reason: '',
  };

  if (!(amount > 0)) return { ...empty, reason: 'Refund amount must be greater than zero' };
  if (amount > refundable) {
    return {
      ...empty,
      reason: `Refund of ${amount.toFixed(2)} exceeds the refundable balance of ${refundable.toFixed(2)}`,
    };
  }

  // Consume receipts oldest-first; that is the order they were banked in.
  let remaining = amount;
  const routes: RefundPlan['routes'] = [];
  const deltaMap = new Map<string, number>();
  let alreadySettled = 0;

  for (const receipt of input.receipts) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, round2(receipt.amount));
    if (take <= 0) continue;
    remaining = round2(remaining - take);

    const interEntity = receipt.collectedByEntityCode !== owner;
    routes.push({ collectorEntityCode: receipt.collectedByEntityCode, amount: take, interEntity });

    if (interEntity) {
      // Only the part still held by the collector can reduce the payable.
      const remitted = input.remittedToDate?.find((r) => r.collectorEntityCode === receipt.collectedByEntityCode)?.remitted ?? 0;
      const held = Math.max(0, round2(receipt.amount - remitted));
      const reducible = Math.min(take, held, round2(take));
      if (reducible > 0) {
        deltaMap.set(receipt.collectedByEntityCode, round2((deltaMap.get(receipt.collectedByEntityCode) ?? 0) + reducible));
      }
      alreadySettled = round2(alreadySettled + (take - reducible));
    }
  }

  const settlementDeltas = [...deltaMap.entries()].map(([collectorEntityCode, remittedDelta]) => ({
    collectorEntityCode,
    beneficiaryEntityCode: owner,
    remittedDelta,
  }));

  const allOwn = routes.every((r) => !r.interEntity);
  return {
    ok: true,
    amount,
    refundedBy: allOwn ? 'owner' : 'collector',
    ownerEntityCode: owner,
    routes,
    settlementDeltas,
    payableAlreadySettled: alreadySettled,
    reason: allOwn
      ? `Refund from ${owner}'s own collection — no settlement impact`
      : `Refund paid by ${owner}; ${settlementDeltas
          .map((d) => `${d.collectorEntityCode}'s payable drops by ${d.remittedDelta.toFixed(2)}`)
          .join(', ') || 'no open payable to reduce'}`,
  };
}

/** Guard used before persisting: a refund can never exceed what was collected. */
export function validateRefundAmount(amount: number, paid: number, refundedSoFar = 0) {
  const refundable = round2(paid - refundedSoFar);
  if (!(amount > 0)) return { ok: false, refundable, reason: 'Refund amount must be greater than zero' };
  if (amount > refundable) {
    return { ok: false, refundable, reason: `Refund exceeds the refundable balance of ${refundable.toFixed(2)}` };
  }
  return { ok: true, refundable, reason: `Within the refundable balance of ${refundable.toFixed(2)}` };
}
