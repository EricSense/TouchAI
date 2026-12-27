import { authMode, signInDev, signOutDev } from "@/lib/server/auth";
import { supabaseAuthConfigured } from "@/lib/server/env";
import { jsonError } from "@/lib/server/http";

export async function POST(request: Request) {
  try {
    if (supabaseAuthConfigured()) {
      return Response.json(
        { error: "Use Supabase Auth for this gateway." },
        { status: 400 },
      );
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Request body must be JSON." }, { status: 400 });
    }
    const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    if (record.op === "signout") {
      await signOutDev();
      return Response.json({ ok: true });
    }
    if (typeof record.email !== "string" || typeof record.password !== "string") {
      return Response.json({ error: "Email and password are required." }, { status: 400 });
    }
    const principal = await signInDev(record.email, record.password);
    if (!principal) {
      return Response.json({ error: "Sign-in failed.", auth: authMode() }, { status: 401 });
    }
    return Response.json({
      user: {
        id: principal.userId,
        email: principal.email,
        name: principal.displayName,
        role: principal.role,
      },
    });
  } catch (error) {
    return jsonError(error, "The TAP gateway could not sign in.");
  }
}
