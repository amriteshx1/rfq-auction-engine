import { api } from '@/server/api';

export const runtime = 'nodejs';
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api.bid((await params).id, request);
}
