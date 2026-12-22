import { requirePrincipal } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/http";
import { openSession } from "@/lib/server/service";

export async function POST() {
  try {
    const principal = await requirePrincipal();
    const created = await openSession(principal);
    return Response.json({ id: created.id, session: created.session });
  } catch (error) {
    return jsonError(error, "The TAP gateway could not start a session.");
  }
}
