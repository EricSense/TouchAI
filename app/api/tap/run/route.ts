import {
  publicResult,
  runToCompletion,
  validateRunInput,
} from "@/lib/tap/gateway";
import { hostedModelConfigured } from "@/lib/tap/hosted";
import { requirePrincipal } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/http";
import { requireFaultPermission } from "@/lib/server/permissions";
import { createStoredSession, saveStoredSession } from "@/lib/server/persist";

export async function POST(request: Request) {
  try {
    const principal = await requirePrincipal();
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Request body must be JSON." }, { status: 400 });
    }

    const input = validateRunInput(body);
    if ("error" in input) {
      return Response.json({ error: input.error }, { status: 400 });
    }
    if (input.modelId === "hosted" && !hostedModelConfigured()) {
      return Response.json(
        { error: "No hosted model is connected to this gateway." },
        { status: 409 },
      );
    }

    await requireFaultPermission(principal, input.fault ?? "none");
    if (principal.role !== "operator" && principal.role !== "admin") {
      return Response.json(
        { error: "This account is not permitted to run a TAP action." },
        { status: 403 },
      );
    }

    // A one-shot run may propose and execute. It may not carry its own approval.
    const session = await runToCompletion({
      modelId: input.modelId,
      deviceId: input.deviceId,
      actorId: input.actorId,
      intent: input.intent,
      fault: input.fault,
    });

    const stored = await createStoredSession(principal);
    await saveStoredSession(stored, session, principal, {
      newAction: true,
      resetDevices: true,
    });

    return Response.json(publicResult(session));
  } catch (error) {
    return jsonError(error, "The TAP gateway could not run the action.");
  }
}
