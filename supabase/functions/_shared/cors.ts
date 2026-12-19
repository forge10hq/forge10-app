/**
 * HTTP helpers. CORS preflight and headers are handled by withSupabase() from @supabase/server;
 * these helpers only shape JSON responses so every function answers the same way.
 */
export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

/** A user-safe error. `code` is stable for the UI; `message` is plain English, never internals. */
export function fail(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}
