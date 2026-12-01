import { Prisma, type Bid, type Rfq } from '@prisma/client';

export function statusOf(rfq: Pick<Rfq, 'currentCloseAt' | 'forcedCloseAt'>, now: Date) {
  if (now < rfq.currentCloseAt) return 'Active' as const;
  return rfq.currentCloseAt.getTime() === rfq.forcedCloseAt.getTime() ? 'Force Closed' as const : 'Closed' as const;
}

export function rankedBids<T extends Pick<Bid, 'id' | 'supplierId' | 'totalPrice' | 'submittedAt'>>(bids: T[]) {
  const latest = new Map<string, T>();
  for (const bid of bids) {
    const old = latest.get(bid.supplierId);
    // Repeat quotes must strictly improve, so the lowest quote is also the latest,
    // even when two submissions have the same millisecond timestamp.
    if (!old || bid.totalPrice.lessThan(old.totalPrice)) latest.set(bid.supplierId, bid);
  }
  return [...latest.values()].sort((a, b) =>
    a.totalPrice.comparedTo(b.totalPrice) || a.submittedAt.getTime() - b.submittedAt.getTime() || a.id.localeCompare(b.id)
  ).map((bid, index) => ({ ...bid, rank: index + 1 }));
}

export function extensionFor(rfq: Rfq, before: ReturnType<typeof rankedBids>, after: ReturnType<typeof rankedBids>, now: Date) {
  const close = rfq.currentCloseAt.getTime();
  if (now.getTime() < close - rfq.triggerWindowMinutes * 60_000 || now.getTime() >= close) return null;
  const rankChanged = before.some(old => after.find(b => b.supplierId === old.supplierId)?.rank !== old.rank);
  const leaderChanged = before.length > 0 && before[0].supplierId !== after[0]?.supplierId;
  const reasons = {
    BID_RECEIVED: 'Bid received in the trigger window',
    ANY_RANK_CHANGE: 'Supplier ranking changed in the trigger window',
    L1_CHANGE: 'Lowest bidder (L1) changed in the trigger window',
  };
  const matches = rfq.triggerType === 'BID_RECEIVED' || (rfq.triggerType === 'ANY_RANK_CHANGE' && rankChanged) || (rfq.triggerType === 'L1_CHANGE' && leaderChanged);
  const newCloseAt = new Date(Math.min(close + rfq.extensionMinutes * 60_000, rfq.forcedCloseAt.getTime()));
  return matches && newCloseAt.getTime() > close ? { newCloseAt, reason: reasons[rfq.triggerType] } : null;
}

export const totalCharges = (values: string[]) => values.reduce((sum, value) => sum.plus(value), new Prisma.Decimal(0));
