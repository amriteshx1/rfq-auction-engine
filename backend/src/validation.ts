import { z } from 'zod';
import { totalCharges } from './auction.js';

const timestamp = z.string().datetime({ offset: true }).transform(value => new Date(value));
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').refine(value => {
  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Enter a valid date').transform(value => new Date(`${value}T00:00:00.000Z`));
const name = z.string().trim().min(1, 'Required').max(200);
// Decimal strings avoid rounding monetary values through JavaScript numbers.
const money = z.string().regex(/^\d{1,15}(\.\d{1,2})?$/, 'Enter a nonnegative amount with at most 2 decimal places');
const minutes = z.number().int().positive().max(525600, 'Maximum is one year in minutes');

export const createRfqSchema = z.object({
  referenceId: z.string().trim().min(1, 'Required').max(80),
  name,
  bidStartAt: timestamp,
  bidCloseAt: timestamp,
  forcedCloseAt: timestamp,
  serviceDate: dateOnly,
  triggerWindowMinutes: minutes,
  extensionMinutes: minutes,
  triggerType: z.enum(['BID_RECEIVED', 'ANY_RANK_CHANGE', 'L1_CHANGE']),
}).superRefine((rfq, ctx) => {
  if (rfq.bidStartAt >= rfq.bidCloseAt) ctx.addIssue({ code: 'custom', path: ['bidCloseAt'], message: 'Bid close must be after bid start' });
  if (rfq.forcedCloseAt <= rfq.bidCloseAt) ctx.addIssue({ code: 'custom', path: ['forcedCloseAt'], message: 'Forced close must be strictly after bid close' });
});

export const bidSchema = z.object({
  carrierName: name,
  freightCharges: money,
  originCharges: money,
  destinationCharges: money,
  transitTimeDays: z.number().int().positive().max(3650),
  validUntil: dateOnly,
}).superRefine((bid, ctx) => {
  if (totalCharges([bid.freightCharges, bid.originCharges, bid.destinationCharges]).lte(0)) ctx.addIssue({ code: 'custom', path: ['freightCharges'], message: 'Total charges must be greater than zero' });
});
