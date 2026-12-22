import { beforeAll, describe, expect, it } from "vitest";
import { query } from "../lib/server/db";
import { ensureSeeded, DEV_USERS, ORG_ID } from "../lib/server/seed";
import type { Principal } from "../lib/server/auth";
import {
  applySessionOp,
  openSession,
  readSession,
} from "../lib/server/service";
import { countAuditEvents } from "../lib/server/persist";

const operator: Principal = {
  userId: DEV_USERS.operator.id,
  email: DEV_USERS.operator.email,
  displayName: DEV_USERS.operator.name,
  organizationId: ORG_ID,
  role: "operator",
};

const approver: Principal = {
  userId: DEV_USERS.approver.id,
  email: DEV_USERS.approver.email,
  displayName: DEV_USERS.approver.name,
  organizationId: ORG_ID,
  role: "approver",
};

const admin: Principal = {
  userId: DEV_USERS.admin.id,
  email: DEV_USERS.admin.email,
  displayName: DEV_USERS.admin.name,
  organizationId: ORG_ID,
  role: "admin",
};

async function runIntent(principal: Principal, intent: string, fault = "none") {
  const opened = await openSession(principal);
  await applySessionOp(principal, opened.id, {
    op: "begin",
    modelId: "helix",
    deviceId: "atlas-arm-1",
    actorId: "agent.warehouse",
    intent,
    fault,
    restore: true,
  });
  await applySessionOp(principal, opened.id, { op: "propose" });
  await applySessionOp(principal, opened.id, { op: "authorize" });
  return opened.id;
}

beforeAll(async () => {
  process.env.TAP_DEV_AUTH = "1";
  process.env.TAP_DEV_PASSWORD = process.env.TAP_DEV_PASSWORD || "local-dev-only";
  await ensureSeeded();
});

describe("TAP MVP persistence", () => {
  it("reloads a verified action from PostgreSQL after the in-memory session is gone", async () => {
    const id = await runIntent(operator, "Move tote T-17 from staging to inspection");
    await applySessionOp(operator, id, { op: "dispatch" });
    let stored = await readSession(operator, id);
    while (!stored.session.executionComplete) {
      stored = await applySessionOp(operator, id, { op: "step" });
    }
    stored = await applySessionOp(operator, id, { op: "verify" });
    expect(stored.session.state).toBe("succeeded");

    const reloaded = await readSession(operator, id);
    expect(reloaded.session.state).toBe("succeeded");
    expect(reloaded.session.verification?.outcome).toBe("verified");
    expect(reloaded.session.worlds["atlas-arm-1"].objectZone).toBe("inspection");
    expect(await countAuditEvents(id)).toBeGreaterThan(0);
  });

  it("refuses a requester approving their own restricted action", async () => {
    const id = await runIntent(operator, "Move tote T-17 to the restricted bay");
    const pending = await readSession(operator, id);
    expect(pending.session.approval).toBe("pending");
    await expect(
      applySessionOp(operator, id, { op: "approve" }),
    ).rejects.toThrow(/not permitted|cannot approve/i);

    const approved = await applySessionOp(approver, id, { op: "approve" });
    expect(approved.session.approval).toBe("approved");
    expect(approved.session.state).toBe("authorized");
  });

  it("denies a visitor before any vendor command is stored", async () => {
    const opened = await openSession(operator);
    await expect(
      applySessionOp(operator, opened.id, {
        op: "begin",
        modelId: "helix",
        deviceId: "atlas-arm-1",
        actorId: "agent.visitor",
        intent: "Move tote T-17 from staging to inspection",
        fault: "none",
      }),
    ).rejects.toThrow(/not granted/);
  });

  it("keeps demonstration faults on the admin account", async () => {
    const opened = await openSession(operator);
    await expect(
      applySessionOp(operator, opened.id, {
        op: "begin",
        modelId: "helix",
        deviceId: "atlas-arm-1",
        actorId: "agent.warehouse",
        intent: "Read device status",
        fault: "estop",
      }),
    ).rejects.toThrow(/admin/);

    const id = await runIntent(admin, "Move tote T-17 from staging to inspection", "estop");
    await applySessionOp(admin, id, { op: "dispatch" });
    let stored = await readSession(admin, id);
    while (!stored.session.executionComplete && stored.session.state !== "aborted") {
      stored = await applySessionOp(admin, id, { op: "step" });
    }
    expect(stored.session.state).toBe("aborted");
  });

  it("refuses a new action while the virtual device emergency stop is open", async () => {
    const id = await runIntent(admin, "Move tote T-17 from staging to inspection", "estop");
    await applySessionOp(admin, id, { op: "dispatch" });
    let stored = await readSession(admin, id);
    while (!stored.session.executionComplete && stored.session.state !== "aborted") {
      stored = await applySessionOp(admin, id, { op: "step" });
    }
    expect(stored.session.worlds["atlas-arm-1"].estop).toBe(true);

    await expect(
      applySessionOp(admin, id, {
        op: "begin",
        modelId: "helix",
        deviceId: "atlas-arm-1",
        actorId: "agent.warehouse",
        intent: "Read device status",
        fault: "none",
      }),
    ).rejects.toThrow(/emergency stop/i);

    const reset = await applySessionOp(admin, id, { op: "reset" });
    expect(reset.session.worlds["atlas-arm-1"].estop).toBe(false);
  });

  it("rejects updates to the audit log", async () => {
    await expect(
      query(`update audit_events set message = 'changed' where id = (select min(id) from audit_events)`),
    ).rejects.toThrow(/append-only/);
  });
});
