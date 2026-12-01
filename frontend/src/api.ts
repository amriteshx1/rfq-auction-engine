export class ApiError extends Error {
  constructor(message: string, public fields: Record<string, string[]> = {}) { super(message); }
}
export async function api<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal,
  });
  let data;
  try { data = await response.json(); } catch { throw new ApiError('The server is unavailable. Please try again.'); }
  if (!response.ok) throw new ApiError(data.message ?? 'Request failed', data.fields);
  return data;
}
