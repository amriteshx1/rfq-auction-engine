import { describe, expect, it } from 'vitest';
import { migrationDatabaseUrl } from './migration-url';

const pooled = 'postgresql://example:test%40password@ep-example-abc123-pooler.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require';
const direct = pooled.replace('-pooler.', '.');

describe('migration database connection', () => {
  it('bypasses the Neon pooler for migration advisory locks', () => {
    expect(migrationDatabaseUrl({ DATABASE_URL: pooled })).toBe(direct);
  });
  it('does not alter the pooled runtime environment value', () => {
    const env = { DATABASE_URL: pooled };
    migrationDatabaseUrl(env);
    expect(env.DATABASE_URL).toBe(pooled);
  });
  it('prefers an explicit DIRECT_URL', () => {
    expect(migrationDatabaseUrl({ DIRECT_URL: direct, DATABASE_URL: 'postgresql://other:example@db.example.com/db' })).toBe(direct);
  });
  it('accepts the direct variable provided by the Neon integration', () => {
    expect(migrationDatabaseUrl({ DATABASE_URL_UNPOOLED: direct, DATABASE_URL: pooled })).toBe(direct);
  });
  it('gives DIRECT_URL priority over the integration variable', () => {
    const chosen = 'postgresql://example:test@db.example.com/explicit';
    expect(migrationDatabaseUrl({ DIRECT_URL: chosen, DATABASE_URL_UNPOOLED: direct })).toBe(chosen);
  });
  it('preserves encoded credentials, TLS, port, database, and schema settings', () => {
    const input = pooled.replace('.tech/neondb?', '.tech:5432/neondb?schema=public&');
    const result = new URL(migrationDatabaseUrl({ DATABASE_URL: input }));
    expect(result.password).toBe('test%40password');
    expect(result.port).toBe('5432');
    expect(result.pathname).toBe('/neondb');
    expect(result.searchParams.get('sslmode')).toBe('require');
    expect(result.searchParams.get('channel_binding')).toBe('require');
    expect(result.searchParams.get('schema')).toBe('public');
  });
  it('keeps an already direct Neon connection unchanged', () => {
    expect(migrationDatabaseUrl({ DATABASE_URL: direct })).toBe(direct);
  });
  it('does not guess direct hostnames for other providers or lookalike domains', () => {
    for (const value of ['postgresql://user:test@db-pooler.example.com/db', 'postgresql://user:test@ep-example-pooler.neon.tech.example.com/db']) {
      expect(migrationDatabaseUrl({ DATABASE_URL: value })).toBe(value);
    }
  });
  it('supports the existing local development default', () => {
    expect(migrationDatabaseUrl({})).toBe('postgresql://rfq:rfq@localhost:5432/rfq?schema=public');
  });
  it('reports malformed configuration without echoing credentials', () => {
    const secret = 'not-a-url-with-sensitive-password';
    expect(() => migrationDatabaseUrl({ DATABASE_URL: secret })).toThrow('Invalid migration database URL');
    try { migrationDatabaseUrl({ DATABASE_URL: secret }); } catch (error) {
      expect((error as Error).message).not.toContain(secret);
    }
  });
});
