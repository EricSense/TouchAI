import { createSession } from "@/lib/tap/gateway";
import type {
  AuditEvent,
  CellWorld,
  DeviceId,
  ExecutionFrame,
  PolicyDecision,
  SensorReading,
  Session,
  TapProposal,
  VerificationResult,
} from "@/lib/tap/types";
import { query, withTransaction } from "./db";
import type { Principal } from "./auth";
import { resetDeviceState } from "./seed";

interface SessionRow {
  id: string;
  user_id: string;
  current_action_id: string | null;
}

interface ActionRow {
  id: string;
  requested_by: string;
  trace_id: string;
  action_key: string | null;
  model_id: Session["modelId"];
  actor_id: Session["actorId"];
  device_id: Session["deviceId"];
  intent: string;
  proposal: TapProposal | null;
  state: Session["state"];
  approval: Session["approval"];
  fault: Session["fault"];
  decision: PolicyDecision | null;
  frames: ExecutionFrame[];
  cursor: number;
  execution_complete: boolean;
  replayed: boolean;
  sensors: SensorReading | null;
  verification: VerificationResult | null;
  controller_claim: string | null;
  baseline_zone: Session["baselineZone"];
  error: string | null;
  audit: AuditEvent[];
}

interface DeviceRow {
  device_id: DeviceId;
  object_id: string;
  object_zone: CellWorld["objectZone"];
  object_x: number;
  object_y: number;
  held: boolean;
  effector_x: number;
  effector_y: number;
  gripper: CellWorld["gripper"];
  estop: boolean;
  ready: boolean;
}

export interface StoredSession {
  id: string;
  ownerId: string;
  requestedBy: string | null;
  actionRowId: string | null;
  session: Session;
}

function worldFromRow(row: DeviceRow): CellWorld {
  return {
    deviceId: row.device_id,
    objectId: row.object_id,
    objectZone: row.object_zone,
    object: { x: row.object_x, y: row.object_y },
    held: row.held,
    effector: { x: row.effector_x, y: row.effector_y },
    gripper: row.gripper,
    estop: row.estop,
    ready: row.ready,
  };
}

async function loadWorlds(): Promise<Session["worlds"]> {
  const result = await query<DeviceRow>(`select * from device_states`);
  const worlds = createSession().worlds;
  for (const row of result.rows) {
    worlds[row.device_id] = worldFromRow(row);
  }
  return worlds;
}

export async function createStoredSession(principal: Principal): Promise<StoredSession> {
  const session = createSession();
  session.worlds = await loadWorlds();
  const inserted = await query<{ id: string }>(
    `insert into gateway_sessions (organization_id, user_id)
     values ($1, $2)
     returning id`,
    [principal.organizationId, principal.userId],
  );
  return {
    id: inserted.rows[0].id,
    ownerId: principal.userId,
    requestedBy: null,
    actionRowId: null,
    session,
  };
}

export async function loadStoredSession(id: string): Promise<StoredSession | null> {
  const sessionResult = await query<SessionRow>(
    `select id, user_id, current_action_id from gateway_sessions where id = $1`,
    [id],
  );
  const row = sessionResult.rows[0];
  if (!row) return null;

  const session = createSession();
  session.worlds = await loadWorlds();

  if (!row.current_action_id) {
    return {
      id: row.id,
      ownerId: row.user_id,
      requestedBy: null,
      actionRowId: null,
      session,
    };
  }

  const actionResult = await query<ActionRow>(
    `select * from tap_actions where id = $1`,
    [row.current_action_id],
  );
  const action = actionResult.rows[0];
  if (!action) {
    return {
      id: row.id,
      ownerId: row.user_id,
      requestedBy: null,
      actionRowId: null,
      session,
    };
  }

  session.traceId = action.trace_id;
  session.actionId = action.action_key;
  session.state = action.state;
  session.actorId = action.actor_id;
  session.modelId = action.model_id;
  session.deviceId = action.device_id;
  session.intent = action.intent;
  session.proposal = action.proposal;
  session.decision = action.decision;
  session.approval = action.approval;
  session.frames = action.frames ?? [];
  session.cursor = action.cursor;
  session.executionComplete = action.execution_complete;
  session.replayed = action.replayed;
  session.sensors = action.sensors;
  session.verification = action.verification;
  session.controllerClaim = action.controller_claim;
  session.audit = action.audit ?? [];
  session.baselineZone = action.baseline_zone;
  session.fault = action.fault;
  session.error = action.error;

  return {
    id: row.id,
    ownerId: row.user_id,
    requestedBy: action.requested_by,
    actionRowId: action.id,
    session,
  };
}

export async function saveStoredSession(
  stored: StoredSession,
  session: Session,
  principal: Principal,
  options: { newAction?: boolean; resetDevices?: boolean } = {},
): Promise<StoredSession> {
  return withTransaction(async (client) => {
    if (options.resetDevices) {
      for (const deviceId of Object.keys(session.worlds) as DeviceId[]) {
        const world = session.worlds[deviceId];
        await client.query(
          `update device_states set
             object_id = $2, object_zone = $3, object_x = $4, object_y = $5,
             held = $6, effector_x = $7, effector_y = $8, gripper = $9,
             estop = $10, ready = $11, updated_at = now()
           where device_id = $1`,
          [
            deviceId,
            world.objectId,
            world.objectZone,
            world.object.x,
            world.object.y,
            world.held,
            world.effector.x,
            world.effector.y,
            world.gripper,
            world.estop,
            world.ready,
          ],
        );
      }
    } else {
      const world = session.worlds[session.deviceId];
      await client.query(
        `update device_states set
           object_id = $2, object_zone = $3, object_x = $4, object_y = $5,
           held = $6, effector_x = $7, effector_y = $8, gripper = $9,
           estop = $10, ready = $11, updated_at = now()
         where device_id = $1`,
        [
          session.deviceId,
          world.objectId,
          world.objectZone,
          world.object.x,
          world.object.y,
          world.held,
          world.effector.x,
          world.effector.y,
          world.gripper,
          world.estop,
          world.ready,
        ],
      );
    }

    let actionRowId = stored.actionRowId;
    if (options.newAction || !actionRowId) {
      const inserted = await client.query<{ id: string }>(
        `insert into tap_actions (
           session_id, requested_by, trace_id, action_key, idempotency_key,
           model_id, actor_id, device_id, intent, proposal, state, approval,
           fault, decision, frames, cursor, execution_complete, replayed,
           sensors, verification, controller_claim, baseline_zone, error, audit
         ) values (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24
         ) returning id`,
        actionValues(stored.id, principal.userId, session),
      );
      actionRowId = inserted.rows[0].id;
    } else {
      await client.query(
        `update tap_actions set
           trace_id = $2, action_key = $3, model_id = $4, actor_id = $5,
           device_id = $6, intent = $7, proposal = $8, state = $9, approval = $10,
           fault = $11, decision = $12, frames = $13, cursor = $14,
           execution_complete = $15, replayed = $16, sensors = $17,
           verification = $18, controller_claim = $19, baseline_zone = $20,
           error = $21, audit = $22, updated_at = now()
         where id = $1`,
        [
          actionRowId,
          session.traceId,
          session.actionId,
          session.modelId,
          session.actorId,
          session.deviceId,
          session.intent,
          session.proposal,
          session.state,
          session.approval,
          session.fault,
          session.decision,
          JSON.stringify(session.frames),
          session.cursor,
          session.executionComplete,
          session.replayed,
          session.sensors,
          session.verification,
          session.controllerClaim,
          session.baselineZone,
          session.error,
          JSON.stringify(session.audit),
        ],
      );
    }

    await client.query(
      `update gateway_sessions
       set current_action_id = $2, updated_at = now()
       where id = $1`,
      [stored.id, actionRowId],
    );

    if (session.decision && actionRowId) {
      await client.query(
        `insert into policy_decisions (action_id, effect, code, summary, checks)
         values ($1, $2, $3, $4, $5)
         on conflict (action_id) do update set
           effect = excluded.effect,
           code = excluded.code,
           summary = excluded.summary,
           checks = excluded.checks`,
        [
          actionRowId,
          session.decision.effect,
          session.decision.code,
          session.decision.summary,
          JSON.stringify(session.decision.checks),
        ],
      );
    }

    if (actionRowId) {
      for (const frame of session.frames) {
        await client.query(
          `insert into execution_steps (
             action_id, step_index, dialect, command, payload, controller_claim, frame
           ) values ($1,$2,$3,$4,$5,$6,$7)
           on conflict (action_id, step_index) do nothing`,
          [
            actionRowId,
            frame.index,
            frame.command.dialect,
            frame.command.step,
            JSON.stringify(frame.command.payload),
            frame.claimed,
            JSON.stringify(frame),
          ],
        );
      }
    }

    if (session.sensors && actionRowId && !stored.session.sensors) {
      await client.query(
        `insert into sensor_readings (action_id, available, reading)
         values ($1, $2, $3)`,
        [actionRowId, session.sensors.available, JSON.stringify(session.sensors)],
      );
    }

    if (session.verification && actionRowId) {
      await client.query(
        `insert into verifications (action_id, outcome, expected, observed, evidence)
         values ($1, $2, $3, $4, $5)
         on conflict (action_id) do update set
           outcome = excluded.outcome,
           expected = excluded.expected,
           observed = excluded.observed,
           evidence = excluded.evidence`,
        [
          actionRowId,
          session.verification.outcome,
          JSON.stringify(session.verification.expected),
          JSON.stringify(session.verification.observed),
          JSON.stringify(session.verification.evidence),
        ],
      );
    }

    const previousCount = stored.session.audit.length;
    const fresh = options.newAction ? session.audit : session.audit.slice(previousCount);
    for (const event of fresh) {
      await client.query(
        `insert into audit_events (
           organization_id, session_id, action_id, user_id, actor_id, state, message
         ) values ($1,$2,$3,$4,$5,$6,$7)`,
        [
          principal.organizationId,
          stored.id,
          actionRowId,
          principal.userId,
          session.actorId,
          event.state,
          event.message,
        ],
      );
    }

    if (session.proposal && actionRowId) {
      await client.query(
        `insert into idempotency_keys (organization_id, key, action_id)
         values ($1, $2, $3)
         on conflict do nothing`,
        [principal.organizationId, session.proposal.idempotencyKey, actionRowId],
      );
    }

    return {
      id: stored.id,
      ownerId: stored.ownerId,
      requestedBy: options.newAction ? principal.userId : stored.requestedBy ?? principal.userId,
      actionRowId,
      session,
    };
  });
}

function actionValues(sessionId: string, userId: string, session: Session) {
  const idempotency = session.proposal?.idempotencyKey ?? `${session.traceId}:${session.deviceId}:${session.intent}`;
  return [
    sessionId,
    userId,
    session.traceId,
    session.actionId,
    idempotency,
    session.modelId,
    session.actorId,
    session.deviceId,
    session.intent,
    session.proposal,
    session.state,
    session.approval,
    session.fault,
    session.decision,
    JSON.stringify(session.frames),
    session.cursor,
    session.executionComplete,
    session.replayed,
    session.sensors,
    session.verification,
    session.controllerClaim,
    session.baselineZone,
    session.error,
    JSON.stringify(session.audit),
  ];
}

export async function recordApproval(
  actionRowId: string,
  userId: string,
  decision: "approved" | "rejected",
): Promise<void> {
  await query(
    `insert into approvals (action_id, decided_by, decision) values ($1, $2, $3)`,
    [actionRowId, userId, decision],
  );
}

export async function resetStoredDevices(session: Session): Promise<Session> {
  for (const deviceId of Object.keys(session.worlds) as DeviceId[]) {
    await resetDeviceState(deviceId);
  }
  const next = createSession();
  next.worlds = await loadWorlds();
  return next;
}

export async function countAuditEvents(sessionId: string): Promise<number> {
  const result = await query<{ count: string }>(
    `select count(*)::text as count from audit_events where session_id = $1`,
    [sessionId],
  );
  return Number(result.rows[0]?.count ?? 0);
}
