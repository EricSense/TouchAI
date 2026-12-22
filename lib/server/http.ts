export function jsonError(error: unknown, fallback: string): Response {
  const status =
    error && typeof error === "object" && "status" in error && typeof error.status === "number"
      ? error.status
      : 500;
  const message = error instanceof Error ? error.message : fallback;
  const safe =
    status >= 500 && !message.includes("not configured")
      ? fallback
      : message;
  return Response.json({ error: safe }, { status: status >= 500 && safe === fallback ? 500 : status });
}
