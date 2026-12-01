import { api } from '@/server/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET() { return api.health(); }
