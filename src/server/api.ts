import { getDatabase } from './database';
import { endpoint, json, readJson } from './http';
import { createRfq, getRfq, listRfqs, submitBid } from './rfqs';

export function createApi(database = getDatabase) {
  return {
    health: () => endpoint(async () => { await database().$queryRaw`SELECT 1`; return { status: 'ok' }; }),
    list: () => endpoint(() => listRfqs(database())),
    create: (request: Request) => endpoint(async () => createRfq(database(), await readJson(request)), 201),
    detail: (id: string) => endpoint(() => getRfq(database(), id)),
    bid: (id: string, request: Request) => endpoint(async () => submitBid(database(), id, await readJson(request)), 201),
    notFound: () => json({ message: 'Endpoint not found' }, 404),
  };
}

export const api = createApi();
