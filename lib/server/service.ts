import {
  authorize,
  beginAction,
  decideApproval,
  dispatch,
  proposeForSession,
  step,
  verify,
} from "@/lib/tap/gateway";
import { hostedModelConfigured } from "@/lib/tap/hosted";
import { isActorId, isDeviceId, isModelId } from "@/lib/tap/catalog";
import type { FaultMode, Session } from "@/lib/tap/types";
import type { Principal } from "./auth";
import {
  createStoredSession,
  loadStoredSession,
  recordApproval,
  resetStoredDevices,
  saveStoredSession,
  type StoredSession,
} from "./persist";
import {
  AuthzError,
  requireActorGrant,
  requireFaultPermission,
  requireRole,
} from "./permissions";

const FAULTS: FaultMode[] = ["none", "sensor_mismatch", "telemetry_lost", "estop"];

function isFault(value: unknown): value is FaultMode {
  return typeof value === "string" && FAULTS.includes(value as FaultMode);
}

export async function openSession(principal: Principal): Promise<StoredSession> {
  requireRole(principal, ["operator", "approver", "admin", "viewer"]);
  return createStoredSession(principal);
}

export async function readSession(
  principal: Principal,
  id: string,
): Promise<StoredSession> {
  const stored = await loadStoredSession(id);
  if (!stored) throw new AuthzError("Unknown gateway session.", 404);
  return stored;
}

export async function applySessionOp(
  principal: Principal,
  id: string,
  record: Record<string, unknown>,
): Promise<StoredSession> {
  const stored = await readSession(principal, id);
  const op = record.op;

  if (op === "reset") {
    requireRole(principal, ["operator", "admin"]);
    const session = await resetStoredDevices(stored.session);
    return saveStoredSession(stored, session, principal, { resetDevices: true, newAction: true });
  }

  if (op === "begin") {
    requireRole(principal, ["operator", "admin"]);
    const modelId = record.modelId;
    const deviceId = record.deviceId;
    const actorId = record.actorId;
    const intent = record.intent;
    const fault = record.fault ?? "none";
    if (typeof modelId !== "string" || !isModelId(modelId)) {
      throw new AuthzError("modelId is not recognized.", 400);
    }
    if (modelId === "hosted" && !hostedModelConfigured()) {
      throw new AuthzError("No hosted model is connected to this gateway.", 409);
    }
    if (typeof deviceId !== "string" || !isDeviceId(deviceId)) {
      throw new AuthzError("deviceId is not recognized.", 400);
    }
    if (typeof actorId !== "string" || !isActorId(actorId)) {
      throw new AuthzError("actorId is not recognized.", 400);
    }
    if (typeof intent !== "string" || intent.length > 500) {
      throw new AuthzError("intent must be 500 characters or fewer.", 400);
    }
    if (!isFault(fault)) {
      throw new AuthzError("fault is not a known demonstration mode.", 400);
    }
    await requireActorGrant(principal, actorId);
    await requireFaultPermission(principal, fault);

    const world = stored.session.worlds[deviceId];
    if (world.estop && fault !== "estop" && record.restore !== true) {
      throw new AuthzError(
        "The device emergency stop is open. Reset the cell before running another action.",
        409,
      );
    }

    let base = stored.session;
    if (record.restore === true) {
      const { resetDevice } = await import("@/lib/tap/gateway");
      base = resetDevice(base, deviceId);
    }
    const session = beginAction(base, { modelId, deviceId, actorId, intent, fault });
    return saveStoredSession(stored, session, principal, {
      newAction: true,
      resetDevices: record.restore === true,
    });
  }

  if (op === "approve" || op === "reject") {
    requireRole(principal, ["approver", "admin"]);
    if (stored.requestedBy === principal.userId) {
      throw new AuthzError("The requester cannot approve or reject their own restricted action.");
    }
    if (!stored.actionRowId) throw new AuthzError("No action is waiting for approval.", 409);
    const session = decideApproval(stored.session, op === "approve");
    const saved = await saveStoredSession(stored, session, principal);
    await recordApproval(stored.actionRowId, principal.userId, op === "approve" ? "approved" : "rejected");
    return saved;
  }

  requireRole(principal, ["operator", "approver", "admin"]);

  let session: Session = stored.session;
  if (op === "propose") session = await proposeForSession(stored.session);
  else if (op === "authorize") session = authorize(stored.session);
  else if (op === "dispatch") session = dispatch(stored.session);
  else if (op === "step") session = step(stored.session);
  else if (op === "verify") session = verify(stored.session);
  else throw new AuthzError("Unknown gateway operation.", 400);

  return saveStoredSession(stored, session, principal);
}
