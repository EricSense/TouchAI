import type { ActorId, DeviceId } from "@/lib/tap/types";
import { query } from "./db";
import type { Principal } from "./auth";

export class AuthzError extends Error {
  status: number;
  constructor(message: string, status = 403) {
    super(message);
    this.status = status;
  }
}

export function requireRole(principal: Principal, roles: Principal["role"][]): void {
  if (!roles.includes(principal.role)) {
    throw new AuthzError("This account is not permitted to perform that gateway action.");
  }
}

export async function requireActorGrant(
  principal: Principal,
  actorId: ActorId,
): Promise<void> {
  requireRole(principal, ["operator", "admin"]);
  const grant = await query(
    `select 1 from actor_grants where actor_id = $1 and user_id = $2`,
    [actorId, principal.userId],
  );
  if (grant.rowCount === 0) {
    throw new AuthzError("This account is not granted the requested actor.");
  }
}

export async function requireFaultPermission(
  principal: Principal,
  fault: string,
): Promise<void> {
  if (fault !== "none" && principal.role !== "admin") {
    throw new AuthzError("Demonstration faults may be selected only by a sandbox admin.");
  }
}

export async function actorMayUseDevice(
  actorId: ActorId,
  deviceId: DeviceId,
): Promise<boolean> {
  const result = await query(
    `select 1 from actor_devices where actor_id = $1 and device_id = $2`,
    [actorId, deviceId],
  );
  return (result.rowCount ?? 0) > 0;
}
