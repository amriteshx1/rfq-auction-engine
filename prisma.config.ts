import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import { migrationDatabaseUrl } from './src/server/migration-url';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: migrationDatabaseUrl() },
});
