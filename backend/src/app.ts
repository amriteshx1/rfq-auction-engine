import express, { type NextFunction, type Request, type Response } from 'express';
import { Prisma, PrismaClient } from '@prisma/client';
import { ZodError, z } from 'zod';
import { createRfqSchema, bidSchema } from './validation.js';
import { extensionFor, rankedBids, statusOf, totalCharges } from './auction.js';

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const uuid = z.string().uuid();
const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => { Promise.resolve(fn(req, res)).catch(next); };
const clock = async (db: Prisma.TransactionClient) => {
  // Epoch milliseconds avoid driver-specific timezone interpretation of raw
  // TIMESTAMPTZ results when PostgreSQL runs in a non-UTC session timezone.
  const [row] = await db.$queryRaw<{ milliseconds: bigint }[]>`SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS milliseconds`;
  return new Date(Number(row.milliseconds));
};

export function createApp(prisma: PrismaClient) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));
  app.get('/api/health', wrap(async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok' });
  }));

  app.post('/api/rfqs', wrap(async (req, res) => {
    const { bidCloseAt, ...input } = createRfqSchema.parse(req.body);
    const rfq = await prisma.rfq.create({ data: { ...input, originalCloseAt: bidCloseAt, currentCloseAt: bidCloseAt } });
    res.status(201).json(rfq);
  }));

  app.get('/api/rfqs', wrap(async (_req, res) => {
    const data = await prisma.$transaction(async tx => {
      const rfqs = await tx.rfq.findMany({ orderBy: { createdAt: 'desc' }, include: { bids: { select: { totalPrice: true } } } });
      const now = await clock(tx);
      return { serverTime: now, auctions: rfqs.map(({ bids, ...rfq }) => ({
        ...rfq, status: statusOf(rfq, now), bidCount: bids.length,
        lowestBid: bids.length ? Prisma.Decimal.min(...bids.map(b => b.totalPrice)).toFixed(2) : null,
      })) };
    }, { isolationLevel: 'RepeatableRead' });
    res.json(data);
  }));

  app.get('/api/rfqs/:id', wrap(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const data = await prisma.$transaction(async tx => {
      const rfq = await tx.rfq.findUnique({ where: { id }, include: {
        bids: { include: { supplier: true }, orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }] },
        activityLogs: { include: { bid: { include: { supplier: true } } }, orderBy: [{ occurredAt: 'asc' }, { eventType: 'asc' }, { id: 'asc' }] },
      } });
      if (!rfq) throw new HttpError(404, 'RFQ not found');
      const now = await clock(tx);
      const { bids, activityLogs, ...fields } = rfq;
      return { ...fields, serverTime: now, status: statusOf(rfq, now), rankings: rankedBids(bids), bids, activityLogs };
    }, { isolationLevel: 'RepeatableRead' });
    res.json(data);
  }));

  app.post('/api/rfqs/:id/bids', wrap(async (req, res) => {
    const id = uuid.parse(req.params.id);
    const input = bidSchema.parse(req.body);
    const result = await prisma.$transaction(async tx => {
      // Serialize every bid for this RFQ before reading deadlines or rankings.
      await tx.$queryRaw`SELECT id FROM rfqs WHERE id = ${id}::uuid FOR UPDATE`;
      const rfq = await tx.rfq.findUnique({ where: { id }, include: { bids: true } });
      if (!rfq) throw new HttpError(404, 'RFQ not found');
      const now = await clock(tx);
      if (now < rfq.bidStartAt) throw new HttpError(409, 'Bidding has not started');
      if (now >= rfq.currentCloseAt || now >= rfq.forcedCloseAt) throw new HttpError(409, 'Auction is closed; no more bids can be accepted');
      const normalizedName = input.carrierName.trim().replace(/\s+/g, ' ').toLowerCase();
      const supplier = await tx.supplier.upsert({
        where: { rfqId_normalizedName: { rfqId: id, normalizedName } }, update: {},
        create: { rfqId: id, normalizedName, carrierName: input.carrierName.trim().replace(/\s+/g, ' ') },
      });
      const before = rankedBids(rfq.bids);
      const previous = before.find(b => b.supplierId === supplier.id);
      const totalPrice = totalCharges([input.freightCharges, input.originCharges, input.destinationCharges]);
      if (previous && totalPrice.gte(previous.totalPrice)) throw new HttpError(409, 'Your new total must be lower than your previous quote');
      const { carrierName: _name, ...quote } = input;
      const bid = await tx.bid.create({ data: { ...quote, totalPrice, rfqId: id, supplierId: supplier.id, submittedAt: now } });
      await tx.activityLog.create({ data: {
        rfqId: id, bidId: bid.id, eventType: 'BID_SUBMITTED', occurredAt: now,
        reason: `${supplier.carrierName} submitted a quote of ${totalPrice.toFixed(2)}`,
      } });
      const extension = extensionFor(rfq, before, rankedBids([...rfq.bids, bid]), now);
      if (extension) {
        await tx.rfq.update({ where: { id }, data: { currentCloseAt: extension.newCloseAt } });
        await tx.activityLog.create({ data: {
          rfqId: id, bidId: bid.id, eventType: 'TIME_EXTENDED', occurredAt: now,
          reason: extension.reason, previousCloseAt: rfq.currentCloseAt, newCloseAt: extension.newCloseAt,
        } });
      }
      return { bid, extended: !!extension, currentCloseAt: extension?.newCloseAt ?? rfq.currentCloseAt, serverTime: now };
    }, { maxWait: 10000, timeout: 15000 });
    res.status(201).json(result);
  }));

  app.use('/api', (_req, res) => { res.status(404).json({ message: 'Endpoint not found' }); });
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ZodError) { res.status(400).json({ message: 'Check the highlighted fields', fields: error.flatten().fieldErrors }); return; }
    if (error instanceof HttpError) { res.status(error.status).json({ message: error.message }); return; }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') { res.status(409).json({ message: 'This RFQ reference ID already exists', fields: { referenceId: ['Choose a unique reference ID'] } }); return; }
    if (error instanceof SyntaxError && 'body' in error) { res.status(400).json({ message: 'Invalid JSON request' }); return; }
    console.error(error);
    res.status(500).json({ message: 'Unable to complete the request. Please try again.' });
  });
  return app;
}
