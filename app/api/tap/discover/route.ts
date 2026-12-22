import { ACTORS, DEVICES, MODELS } from "@/lib/tap/catalog";
import { hostedModelConfigured } from "@/lib/tap/hosted";
import { TAP_VERSION } from "@/lib/tap/types";
import { requirePrincipal } from "@/lib/server/auth";
import { jsonError } from "@/lib/server/http";
import { query } from "@/lib/server/db";

export async function GET() {
  try {
    const principal = await requirePrincipal();
    const hosted = hostedModelConfigured();
    const grants = await query<{ actor_id: string }>(
      `select actor_id from actor_grants where user_id = $1`,
      [principal.userId],
    );
    const granted = new Set(grants.rows.map((row) => row.actor_id));

    return Response.json({
      tap: TAP_VERSION,
      hostedModel: hosted,
      role: principal.role,
      models: Object.values(MODELS)
        .filter((model) => model.id !== "hosted" || hosted)
        .map((model) => ({
          id: model.id,
          name: model.name,
          role: model.role,
        })),
      actors: Object.values(ACTORS)
        .filter((actor) => granted.has(actor.id) || principal.role === "admin")
        .map((actor) => ({
          id: actor.id,
          name: actor.name,
          organization: actor.organization,
          scopes: actor.scopes,
          devices: actor.devices,
        })),
      devices: Object.values(DEVICES).map((device) => ({
        id: device.id,
        name: device.name,
        manufacturer: device.manufacturer,
        dialect: device.dialect,
        cell: device.cell,
        capabilities: device.capabilities,
      })),
    });
  } catch (error) {
    return jsonError(error, "The TAP gateway could not list capabilities.");
  }
}
