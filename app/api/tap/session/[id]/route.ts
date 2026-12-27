import { requirePrincipal } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/http";
import { isSessionId } from "@/lib/tap/store";
import { applySessionOp, readSession } from "@/lib/server/service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const principal = await requirePrincipal();
    const { id } = await context.params;
    if (!isSessionId(id)) {
      return Response.json({ error: "Unknown gateway session." }, { status: 404 });
    }
    const stored = await readSession(principal, id);
    return Response.json({ id: stored.id, session: stored.session });
  } catch (error) {
    return jsonError(error, "The TAP gateway could not read the session.");
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const principal = await requirePrincipal();
    const { id } = await context.params;
    if (!isSessionId(id)) {
      return Response.json({ error: "Unknown gateway session." }, { status: 404 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Request body must be JSON." }, { status: 400 });
    }
    if (!body || typeof body !== "object") {
      return Response.json({ error: "Request body must be an object." }, { status: 400 });
    }

    const saved = await applySessionOp(principal, id, body as Record<string, unknown>);
    return Response.json({ id: saved.id, session: saved.session });
  } catch (error) {
    return jsonError(error, "The TAP gateway rejected the request.");
  }
}
