import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function endpoint(action: () => Promise<unknown>, status = 200) {
  try { return json(await action(), status); }
  catch (error) {
    if (error instanceof ZodError) return json({ message: 'Check the highlighted fields', fields: error.flatten().fieldErrors }, 400);
    if (error instanceof HttpError) return json({ message: error.message }, error.status);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return json({ message: 'This RFQ reference ID already exists', fields: { referenceId: ['Choose a unique reference ID'] } }, 409);
    }
    if (error instanceof SyntaxError) return json({ message: 'Invalid JSON request' }, 400);
    console.error('RFQ API request failed', error instanceof Error ? error.name : 'UnknownError');
    return json({ message: 'Unable to complete the request. Please try again.' }, 500);
  }
}

export async function readJson(request: Request) {
  const limit = 32 * 1024;
  if (Number(request.headers.get('content-length')) > limit) throw new HttpError(413, 'Request body is too large');
  const text = await request.text();
  if (Buffer.byteLength(text, 'utf8') > limit) throw new HttpError(413, 'Request body is too large');
  return JSON.parse(text) as unknown;
}
