type DatabaseEnvironment = {
  [key: string]: string | undefined;
  DIRECT_URL?: string;
  DATABASE_URL_UNPOOLED?: string;
  DATABASE_URL?: string;
};

/** Prisma CLI needs a session-preserving connection for migration locks. */
export function migrationDatabaseUrl(env: DatabaseEnvironment = process.env) {
  const value = env.DIRECT_URL || env.DATABASE_URL_UNPOOLED || env.DATABASE_URL
    || 'postgresql://rfq:rfq@localhost:5432/rfq?schema=public';
  let url: URL;
  try { url = new URL(value); }
  catch { throw new Error('Invalid migration database URL. Check DIRECT_URL or DATABASE_URL.'); }

  // Neon documents the direct endpoint as the same hostname without the
  // first label's -pooler suffix. Do not rewrite other database providers.
  if (url.hostname.startsWith('ep-') && url.hostname.endsWith('.neon.tech')
    && url.hostname.split('.')[0].endsWith('-pooler')) {
    url.hostname = url.hostname.replace(/-pooler(?=\.)/, '');
    return url.toString();
  }
  return value;
}
