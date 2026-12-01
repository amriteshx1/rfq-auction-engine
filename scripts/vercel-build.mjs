import 'dotenv/config';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';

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
  const redact = output => {
    let text = output ?? '';
    for (const key of ['DATABASE_URL', 'DIRECT_URL', 'DATABASE_URL_UNPOOLED']) {
      const value = process.env[key];
      if (!value) continue;
      text = text.replaceAll(value, '[database URL]');
      try {
        const password = decodeURIComponent(new URL(value).password);
        if (password) text = text.replaceAll(password, '[redacted]');
      } catch { /* The Prisma config reports malformed URLs without their value. */ }
    }
    return text;
  };
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = spawnSync(process.execPath, [cli, 'migrate', 'deploy'], { encoding: 'utf8' });
    if (result.stdout) process.stdout.write(redact(result.stdout));
    if (result.stderr) process.stderr.write(redact(result.stderr));
    if (result.error) {
      console.error('Could not start the Prisma migration command.');
      process.exit(1);
    }
    if (result.status === 0) break;
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    const lockTimeout = output.includes('P1002') && /advisory lock/i.test(output);
    if (!lockTimeout || attempt === 3) process.exit(result.status ?? 1);
    console.log(`Migration lock is busy; retrying (${attempt + 1}/3) after ${attempt * 2} seconds.`);
    await setTimeout(attempt * 2000);
  }
} else {
  console.log('Skipping automatic migrations outside Production; migrate the target database explicitly if needed.');
}
