import { api } from '@/server/api';

export const runtime = 'nodejs';
export async function GET() { return api.notFound(); }
export async function POST() { return api.notFound(); }
