import 'dotenv/config';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL in the Vercel project environment variables before deploying.');
  process.exit(1);
}

// Apply checked-in migrations before a production deployment serves traffic.
// Preview databases are migrated explicitly so builds do not silently alter a
// production database when Preview happens to share its connection string.
if (process.env.VERCEL_ENV === 'production') {
  const require = createRequire(import.meta.url);
  const cli = resolve(dirname(require.resolve('prisma/package.json')), 'build/index.js');
  const result = spawnSync(process.execPath, [cli, 'migrate', 'deploy'], { stdio: 'inherit' });
  if (result.error) {
    console.error('Could not start the Prisma migration command.');
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
} else {
  console.log('Skipping automatic migrations outside Production; migrate the target database explicitly if needed.');
}
