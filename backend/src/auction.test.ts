import { describe, expect, it } from 'vitest';
import { Prisma, type Bid, type Rfq, type TriggerType } from '@prisma/client';
import { extensionFor, rankedBids, statusOf, totalCharges } from './auction.js';
import { bidSchema, createRfqSchema } from './validation.js';

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 1, 12, minutes));
const rfq = (triggerType: TriggerType = 'BID_RECEIVED'): Rfq => ({
  id: 'rfq', name: 'Freight', referenceId: 'RFQ-1', bidStartAt: at(0), originalCloseAt: at(30), currentCloseAt: at(30),
  forcedCloseAt: at(42), serviceDate: at(0), triggerWindowMinutes: 10, extensionMinutes: 5, triggerType, createdAt: at(0),
});
const bid = (supplierId: string, total: string, submittedAt = at(1), id = supplierId): Pick<Bid, 'id' | 'supplierId' | 'totalPrice' | 'submittedAt'> => ({
  id, supplierId, totalPrice: new Prisma.Decimal(total), submittedAt,
});
const before = rankedBids([bid('A', '100'), bid('B', '120'), bid('C', '130')]);

describe('auction rules', () => {
  it('calculates monetary totals without floating point rounding', () => expect(totalCharges(['0.10', '0.20', '0.30']).toFixed(2)).toBe('0.60'));
  it('ranks only each supplier’s latest improvement and keeps deterministic ties', () => {
    const results = rankedBids([bid('B', '120'), bid('A', '100'), bid('B', '100', at(2), 'B2'), bid('C', '100', at(1))]);
    expect(results.map(b => [b.supplierId, b.rank])).toEqual([['A', 1], ['C', 2], ['B', 3]]);
    expect(results[2].id).toBe('B2');
  });
  it('uses the lowest repeat quote even at the same timestamp', () => expect(rankedBids([bid('A', '100'), bid('A', '90', at(1), 'A2')])[0].id).toBe('A2'));
  it.each([19, 30, 31])('does not extend outside the open trigger interval (%i)', minute => expect(extensionFor(rfq(), [], before, at(minute))).toBeNull());
  it('includes the exact beginning of the trigger window', () => expect(extensionFor(rfq(), [], before, at(20))?.newCloseAt).toEqual(at(35)));
  it('adds Y to current close, rather than bid time', () => expect(extensionFor(rfq(), [], before, at(29))?.newCloseAt).toEqual(at(35)));
  it('extends on a non-L1 rank change', () => {
    const after = rankedBids([...before, bid('C', '110', at(29), 'C2')]);
    expect(extensionFor(rfq('ANY_RANK_CHANGE'), before, after, at(29))).not.toBeNull();
    expect(extensionFor(rfq('L1_CHANGE'), before, after, at(29))).toBeNull();
  });
  it('does not extend rank triggers on a quote that leaves ranks unchanged', () => {
    const after = rankedBids([...before, bid('C', '125', at(29), 'C2')]);
    expect(extensionFor(rfq('ANY_RANK_CHANGE'), before, after, at(29))).toBeNull();
  });
  it('extends when a different supplier takes L1', () => expect(extensionFor(rfq('L1_CHANGE'), before, rankedBids([...before, bid('C', '90')]), at(29))).not.toBeNull());
  it.each(['ANY_RANK_CHANGE', 'L1_CHANGE'] as const)('first bid establishes ranks for %s', trigger => expect(extensionFor(rfq(trigger), [], rankedBids([bid('A', '100')]), at(29))).toBeNull());
  it('new entrant triggers a rank change only when existing ranks move', () => {
    expect(extensionFor(rfq('ANY_RANK_CHANGE'), before, rankedBids([...before, bid('D', '140')]), at(29))).toBeNull();
    expect(extensionFor(rfq('ANY_RANK_CHANGE'), before, rankedBids([...before, bid('D', '110')]), at(29))).not.toBeNull();
  });
  it('repeats extensions using the updated deadline and caps at forced close', () => {
    const current = rfq();
    for (const [minute, close] of [[29, 35], [34, 40], [39, 42]]) {
      const extension = extensionFor(current, [], before, at(minute));
      expect(extension?.newCloseAt).toEqual(at(close));
      current.currentCloseAt = extension!.newCloseAt;
    }
    expect(extensionFor(current, [], before, at(41))).toBeNull();
  });
  it('distinguishes normal closure from closure at the forced deadline', () => {
    expect(statusOf(rfq(), at(29))).toBe('Active');
    expect(statusOf(rfq(), at(30))).toBe('Closed');
    expect(statusOf(rfq(), at(50))).toBe('Closed');
    const capped = { ...rfq(), currentCloseAt: at(42) };
    expect(statusOf(capped, at(41))).toBe('Active');
    expect(statusOf(capped, at(42))).toBe('Force Closed');
  });
});

describe('request validation', () => {
  const input = { name: 'Freight', referenceId: 'RFQ-1', bidStartAt: at(0).toISOString(), bidCloseAt: at(30).toISOString(), forcedCloseAt: at(42).toISOString(), serviceDate: '2026-12-10', triggerWindowMinutes: 10, extensionMinutes: 5, triggerType: 'BID_RECEIVED' };
  it('accepts valid RFQs', () => expect(createRfqSchema.safeParse(input).success).toBe(true));
  it('rejects equal or reversed close times', () => {
    expect(createRfqSchema.safeParse({ ...input, forcedCloseAt: input.bidCloseAt }).success).toBe(false);
    expect(createRfqSchema.safeParse({ ...input, bidStartAt: input.bidCloseAt }).success).toBe(false);
  });
  it.each([0, -1, 1.5])('rejects invalid extension minutes (%s)', extensionMinutes => expect(createRfqSchema.safeParse({ ...input, extensionMinutes }).success).toBe(false));
  const quote = { carrierName: 'Carrier A', freightCharges: '10.10', originCharges: '0', destinationCharges: '0.20', transitTimeDays: 7, validUntil: '2026-12-10' };
  it('accepts a complete quote', () => expect(bidSchema.safeParse(quote).success).toBe(true));
  it.each(['-1', '1.001', 'NaN', '1e4'])('rejects invalid charges (%s)', freightCharges => expect(bidSchema.safeParse({ ...quote, freightCharges }).success).toBe(false));
  it('rejects zero totals and invalid calendar dates', () => {
    expect(bidSchema.safeParse({ ...quote, freightCharges: '0', destinationCharges: '0' }).success).toBe(false);
    expect(bidSchema.safeParse({ ...quote, validUntil: '2026-02-30' }).success).toBe(false);
  });
});
