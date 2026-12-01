import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from './database.js';
import { createApp } from './app.js';

// Explicit opt-in: point TEST_DATABASE_URL at a migrated test database.
describe.skipIf(!process.env.TEST_DATABASE_URL)('PostgreSQL HTTP integration', () => {
  const prisma = createDatabase(process.env.TEST_DATABASE_URL ?? 'postgresql://unused:unused@localhost/unused');
  const created: string[] = [];
  let server: Server;
  let base: string;
  const request = async (path: string, body?: unknown) => {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, data: await response.json() };
  };
  const create = async (changes: Record<string, unknown> = {}) => {
    const now = Date.now();
    const result = await request('/rfqs', { name: 'Integration RFQ', referenceId: randomUUID(), bidStartAt: new Date(now - 120000).toISOString(), bidCloseAt: new Date(now + 30000).toISOString(), forcedCloseAt: new Date(now + 180000).toISOString(), serviceDate: '2026-12-10', triggerWindowMinutes: 10, extensionMinutes: 1, triggerType: 'BID_RECEIVED', ...changes });
    expect(result.status).toBe(201);
    created.push(result.data.id);
    return result.data;
  };
  const quote = (carrierName = 'Carrier A', freightCharges = '100') => ({ carrierName, freightCharges, originCharges: '10', destinationCharges: '20', transitTimeDays: 7, validUntil: '2026-12-10' });

  beforeAll(async () => {
    await prisma.$connect();
    server = await new Promise<Server>(resolve => { const instance = createApp(prisma).listen(0, '127.0.0.1', () => resolve(instance)); });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing server address');
    base = `http://127.0.0.1:${address.port}/api`;
  });
  afterAll(async () => {
    // Remove only the records created by this test suite.
    await prisma.activityLog.deleteMany({ where: { rfqId: { in: created } } });
    await prisma.bid.deleteMany({ where: { rfqId: { in: created } } });
    await prisma.supplier.deleteMany({ where: { rfqId: { in: created } } });
    await prisma.rfq.deleteMany({ where: { id: { in: created } } });
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
    await prisma.$disconnect();
  });
  it('creates, lists, accepts quotes, retains history, and rejects invalid repeats atomically', async () => {
    const rfq = await create();
    const initial = (await request(`/rfqs/${rfq.id}`)).data;
    expect(Math.abs(new Date(initial.serverTime).getTime() - Date.now())).toBeLessThan(5000);
    expect(initial.status).toBe('Active');
    expect((await request('/rfqs', { ...rfq, serviceDate: rfq.serviceDate.slice(0, 10), bidCloseAt: rfq.originalCloseAt })).status).toBe(409);
    const first = await request(`/rfqs/${rfq.id}/bids`, quote());
    expect(first.status, JSON.stringify(first.data)).toBe(201); expect(first.data.extended).toBe(true);
    expect((await request(`/rfqs/${rfq.id}/bids`, quote('  CARRIER   A  ', '100'))).status).toBe(409);
    expect((await request(`/rfqs/${rfq.id}/bids`, quote('carrier a', '90'))).status).toBe(201);
    const detail = (await request(`/rfqs/${rfq.id}`)).data;
    expect(detail.rankings).toHaveLength(1); expect(detail.bids).toHaveLength(2);
    expect(detail.rankings[0].totalPrice).toBe('120');
    expect(detail.activityLogs).toHaveLength(4);
    const listing = (await request('/rfqs')).data.auctions.find((r: { id: string }) => r.id === rfq.id);
    expect(listing.lowestBid).toBe('120.00'); expect(listing.currentCloseAt).toBe(detail.currentCloseAt);
  });
  it('serializes concurrent bids and caps extensions at forced close', async () => {
    const rfq = await create();
    const results = await Promise.all(['A', 'B', 'C'].map((carrier, i) => request(`/rfqs/${rfq.id}/bids`, quote(carrier, String(100 - i * 10)))));
    expect(results.every(result => result.status === 201), JSON.stringify(results)).toBe(true);
    const detail = (await request(`/rfqs/${rfq.id}`)).data;
    expect(detail.bids).toHaveLength(3); expect(detail.rankings).toHaveLength(3);
    expect(detail.currentCloseAt).toBe(rfq.forcedCloseAt);
    expect(detail.activityLogs.filter((log: { eventType: string }) => log.eventType === 'TIME_EXTENDED')).toHaveLength(3);
    expect((await request(`/rfqs/${rfq.id}/bids`, quote('D', '50'))).data.extended).toBe(false);
  });
  it('handles rank-only and L1-only triggers independently', async () => {
    for (const triggerType of ['ANY_RANK_CHANGE', 'L1_CHANGE']) {
      const rfq = await create({ triggerType });
      expect((await request(`/rfqs/${rfq.id}/bids`, quote('A', '100'))).data.extended).toBe(false);
      expect((await request(`/rfqs/${rfq.id}/bids`, quote('B', '120'))).data.extended).toBe(false);
      await request(`/rfqs/${rfq.id}/bids`, quote('C', '130'));
      expect((await request(`/rfqs/${rfq.id}/bids`, quote('C', '110'))).data.extended).toBe(triggerType === 'ANY_RANK_CHANGE');
      expect((await request(`/rfqs/${rfq.id}/bids`, quote('B', '90'))).data.extended).toBe(true);
    }
  });
  it('rejects unopened, normally closed, and force-closed auctions', async () => {
    const now = Date.now();
    const future = await create({ bidStartAt: new Date(now + 10000).toISOString() });
    const closed = await create({ bidCloseAt: new Date(now - 1000).toISOString() });
    const forced = await create({ bidCloseAt: new Date(now - 10000).toISOString(), forcedCloseAt: new Date(now - 1000).toISOString() });
    await prisma.rfq.update({ where: { id: forced.id }, data: { currentCloseAt: forced.forcedCloseAt } });
    for (const rfq of [future, closed, forced]) expect((await request(`/rfqs/${rfq.id}/bids`, quote())).status).toBe(409);
    expect((await request(`/rfqs/${closed.id}`)).data.status).toBe('Closed');
    expect((await request(`/rfqs/${forced.id}`)).data.status).toBe('Force Closed');
  });
  it('rechecks the deadline after waiting for a concurrent transaction', async () => {
    const rfq = await create({ bidCloseAt: new Date(Date.now() + 1000).toISOString() });
    let announce!: () => void;
    const locked = new Promise<void>(resolve => { announce = resolve; });
    const holder = prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM rfqs WHERE id = ${rfq.id}::uuid FOR UPDATE`;
      announce();
      await tx.$queryRaw`SELECT pg_sleep(1.2)::text`;
    });
    await locked;
    const result = await request(`/rfqs/${rfq.id}/bids`, quote());
    await holder;
    expect(result.status).toBe(409);
    expect(await prisma.bid.count({ where: { rfqId: rfq.id } })).toBe(0);
  });
  it('returns useful malformed input and missing RFQ errors', async () => {
    expect((await request('/rfqs', {})).status).toBe(400);
    expect((await request('/rfqs/not-a-uuid')).status).toBe(400);
    expect((await request(`/rfqs/${randomUUID()}`)).status).toBe(404);
    const rfq = await create();
    expect((await request(`/rfqs/${rfq.id}/bids`, { ...quote(), freightCharges: '-1' })).status).toBe(400);
    expect(await prisma.bid.count({ where: { rfqId: rfq.id } })).toBe(0);
  });
});
