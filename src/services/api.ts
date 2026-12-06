/**
 * Converts any thrown or returned error value into a human-readable string.
 * Guarantees "[object Object]" never reaches the UI.
 */
export function errorMessage(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.message || value.name;
  const record = value as { message?: unknown; error?: unknown };
  if (typeof record.message === 'string' && record.message) return record.message;
  if (typeof record.error === 'string' && record.error) return record.error;
  if (record.error && typeof record.error === 'object') return errorMessage(record.error);
  try {
    const text = JSON.stringify(value);
    if (text && text !== '{}' && text !== '[]' && text !== 'null') return text;
  } catch { /* not JSON-serializable */ }
  return typeof value === 'object' ? '' : String(value);
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = options.method || 'GET';
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (options.body) headers.set('Content-Type', 'application/json');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) headers.set('X-ARMS-Request', '1');
  const response = await fetch(`/api${path}`, { ...options, headers, credentials:'include' });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = body?.error ?? body;
    const error = new Error(errorMessage(detail) || errorMessage(body) || `Request failed (${response.status})`);
    // Carry the HTTP status so callers can distinguish an explicit 401
    // (session truly invalid) from a network/server failure (session unknown).
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  return body as T;
}

export const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { body:JSON.stringify(body) }),
});
