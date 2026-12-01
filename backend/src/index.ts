import 'dotenv/config';
import { createDatabase } from './database.js';
import { createApp } from './app.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required. Copy backend/.env.example to backend/.env first.');
const prisma = createDatabase(process.env.DATABASE_URL);
const port = Number(process.env.PORT ?? 3001);
await prisma.$connect();
const server = createApp(prisma).listen(port, '127.0.0.1', () => console.log(`RFQ API ready at http://127.0.0.1:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  server.close(() => { void prisma.$disconnect().then(() => process.exit(0)); });
});
