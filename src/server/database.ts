import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

export function createDatabase(url: string) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

const globalDatabase = globalThis as typeof globalThis & { rfqDatabase?: PrismaClient };

// Lazily connect on a request, not during Next.js page generation. Reuse the
// pool across requests and development hot reloads.
export function getDatabase() {
  if (!globalDatabase.rfqDatabase) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is required');
    globalDatabase.rfqDatabase = createDatabase(url);
  }
  return globalDatabase.rfqDatabase;
}
