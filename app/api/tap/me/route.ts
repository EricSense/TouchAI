import { authMode, readPrincipal } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/http";
import { ensureSeeded } from "@/lib/server/seed";

export async function GET() {
  try {
    await ensureSeeded();
    const principal = await readPrincipal();
    if (!principal) {
      return Response.json(
        { error: "Sign in to use the TAP gateway.", auth: authMode() },
        { status: 401 },
      );
    }
    return Response.json({
      auth: authMode(),
      user: {
        id: principal.userId,
        email: principal.email,
        name: principal.displayName,
        role: principal.role,
      },
    });
  } catch (error) {
    return jsonError(error, "The TAP gateway could not read the current account.");
  }
}
