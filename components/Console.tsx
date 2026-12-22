"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CellView } from "@/components/CellView";
import { ACTORS, DEVICES, MODELS } from "@/lib/tap/catalog";
import { createSession } from "@/lib/tap/gateway";
import type {
  ActorId,
  DeviceId,
  FaultMode,
  ModelId,
  Session,
} from "@/lib/tap/types";

const PRESETS = [
  { id: "inspect", label: "Move to inspection", intent: "Move tote T-17 from staging to inspection" },
  { id: "restricted", label: "Move to restricted bay", intent: "Move tote T-17 to the restricted bay" },
  { id: "status", label: "Read device status", intent: "Read device status" },
];

const LIFECYCLE = ["proposed", "authorized", "queued", "executing", "succeeded"] as const;

interface ProofRow {
  model: string;
  device: string;
  actor: string;
  action: string;
  dialect: string;
  decision: string;
  verification: string;
  zone: string;
  commands: number;
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stateLabel(session: Session): string {
  if (session.approval === "pending") return "Awaiting approval";
  if (session.replayed) return "Replay held";
  return session.state;
}

export function Console() {
  const [modelId, setModelId] = useState<ModelId>("helix");
  const [deviceId, setDeviceId] = useState<DeviceId>("atlas-arm-1");
  const [actorId, setActorId] = useState<ActorId>("agent.warehouse");
  const [intent, setIntent] = useState(PRESETS[0].intent);
  const [fault, setFault] = useState<FaultMode>("none");
  const [session, setSession] = useState<Session>(() => createSession());
  const [busy, setBusy] = useState(false);
  const [proof, setProof] = useState<ProofRow[] | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [hostedAvailable, setHostedAvailable] = useState(false);
  const [grantedActors, setGrantedActors] = useState<ActorId[] | null>(null);
  const [gatewayError, setGatewayError] = useState<string | null>(null);
  const runId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    async function connect() {
      try {
        const savedId = sessionStorage.getItem("tap.session");
        const discoverResponse = await fetch("/api/tap/discover");
        const catalog = await discoverResponse.json();
        let sessionResponse = savedId
          ? await fetch(`/api/tap/session/${savedId}`)
          : await fetch("/api/tap/session", { method: "POST" });
        if (savedId && sessionResponse.status === 404) {
          sessionResponse = await fetch("/api/tap/session", { method: "POST" });
        }
        const created = await sessionResponse.json();
        if (cancelled) return;
        if (!discoverResponse.ok || !sessionResponse.ok || !created.session) {
          setGatewayError(created.error || "The TAP gateway did not start a session.");
          return;
        }
        sessionStorage.setItem("tap.session", created.id);
        setSessionId(created.id);
        setSession(created.session);
        if (created.session.intent) setIntent(created.session.intent);
        if (created.session.modelId) setModelId(created.session.modelId);
        if (created.session.deviceId) setDeviceId(created.session.deviceId);
        if (created.session.actorId) setActorId(created.session.actorId);
        setHostedAvailable(Boolean(catalog.hostedModel));
        setGrantedActors(
          Array.isArray(catalog.actors)
            ? catalog.actors.map((actor: { id: ActorId }) => actor.id)
            : null,
        );
      } catch {
        if (!cancelled) setGatewayError("The TAP gateway could not be reached.");
      }
    }
    void connect();
    return () => {
      cancelled = true;
    };
  }, []);

  async function gateway(op: string, extra: Record<string, unknown> = {}): Promise<Session> {
    if (!sessionId) throw new Error("The TAP gateway session is not ready.");
    const response = await fetch(`/api/tap/session/${sessionId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op, ...extra }),
    });
    const payload = await response.json();
    if (!response.ok || !payload.session) {
      throw new Error(payload.error || "The TAP gateway rejected the request.");
    }
    return payload.session as Session;
  }

  const shownDevice = busy ? session.deviceId : deviceId;
  const world = session.worlds[shownDevice];
  const device = DEVICES[shownDevice];
  const actor = ACTORS[actorId];

  const reached = useMemo(() => new Set(session.audit.map((event) => event.state)), [session.audit]);

  async function play(start: Session, fromApproval: boolean) {
    const id = ++runId.current;
    const alive = () => runId.current === id;
    setBusy(true);
    let current = start;

    try {
      if (!fromApproval) {
        current = await gateway("propose");
        if (!alive()) return;
        setSession(current);
        await wait(480);
        if (current.state === "failed") {
          setBusy(false);
          return;
        }
        current = await gateway("authorize");
        if (!alive()) return;
        setSession(current);
        await wait(480);
        if (current.approval === "pending" || current.state === "failed") {
          setBusy(false);
          return;
        }
      }

      current = await gateway("dispatch");
      if (!alive()) return;
      setSession(current);
      await wait(280);

      while (
        alive() &&
        !current.executionComplete &&
        current.state !== "aborted" &&
        current.state !== "failed" &&
        current.state !== "succeeded"
      ) {
        current = await gateway("step");
        setSession(current);
        await wait(640);
      }

      if (!alive()) return;
      if (!current.replayed) {
        current = await gateway("verify");
      }
      setSession(current);
    } catch (error) {
      setGatewayError(error instanceof Error ? error.message : "The TAP gateway failed.");
    }
    setBusy(false);
  }

  function startRun(next?: { modelId?: ModelId; deviceId?: DeviceId; restore?: boolean }) {
    if (busy || !sessionId) return;
    const chosenModel = next?.modelId ?? modelId;
    const chosenDevice = next?.deviceId ?? deviceId;
    setModelId(chosenModel);
    setDeviceId(chosenDevice);
    setProof(null);
    setGatewayError(null);
    void (async () => {
      try {
        const started = await gateway("begin", {
          modelId: chosenModel,
          deviceId: chosenDevice,
          actorId,
          intent,
          fault,
          restore: Boolean(next?.restore),
        });
        setSession(started);
        await play(started, false);
      } catch (error) {
        setGatewayError(error instanceof Error ? error.message : "The TAP gateway failed.");
        setBusy(false);
      }
    })();
  }

  function onApproval(approved: boolean) {
    void (async () => {
      try {
        const next = await gateway(approved ? "approve" : "reject");
        setSession(next);
        if (approved) await play(next, true);
      } catch (error) {
        setGatewayError(error instanceof Error ? error.message : "The TAP gateway failed.");
      }
    })();
  }

  function reset() {
    runId.current += 1;
    setBusy(false);
    setProof(null);
    setGatewayError(null);
    setModelId("helix");
    setDeviceId("atlas-arm-1");
    setActorId("agent.warehouse");
    setIntent(PRESETS[0].intent);
    setFault("none");
    void (async () => {
      try {
        const next = await gateway("reset");
        setSession(next);
      } catch {
        setSession(createSession());
      }
    })();
  }

  async function runProofCase(body: Record<string, unknown>) {
    const response = await fetch("/api/tap/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "The interchange proof failed.");
    return payload as {
      proposal: Session["proposal"];
      decision: Session["decision"];
      verification: Session["verification"];
      vendorCommands: Array<{ dialect: string }>;
      world: { zone: string };
    };
  }

  function proveInterchange() {
    if (busy) return;
    const task = "Move tote T-17 from staging to inspection";
    void (async () => {
      try {
        const rows: ProofRow[] = [];
        for (const model of ["helix", "northstar"] as ModelId[]) {
          for (const deviceKey of ["atlas-arm-1", "meridian-gantry-1"] as DeviceId[]) {
            const result = await runProofCase({
              modelId: model,
              deviceId: deviceKey,
              actorId: "agent.warehouse",
              intent: task,
            });
            rows.push({
              model: MODELS[model].name,
              device: DEVICES[deviceKey].name,
              actor: "Warehouse agent",
              action: `${result.proposal?.action.name} → ${result.proposal?.action.parameters.destination}`,
              dialect: result.vendorCommands[0]?.dialect ?? "none",
              decision: result.decision?.code ?? "none",
              verification: result.verification?.outcome ?? "none",
              zone: result.world.zone,
              commands: result.vendorCommands.length,
            });
          }
        }
        const denied = await runProofCase({
          modelId: "helix",
          deviceId: "atlas-arm-1",
          actorId: "agent.visitor",
          intent: task,
        });
        rows.push({
          model: "Helix",
          device: "Atlas Arm",
          actor: "Visitor agent",
          action: "object.relocate → inspection",
          dialect: "none issued",
          decision: denied.decision?.code ?? "none",
          verification: "not run",
          zone: denied.world.zone,
          commands: denied.vendorCommands.length,
        });
        setProof(rows);
      } catch (error) {
        setGatewayError(error instanceof Error ? error.message : "The interchange proof failed.");
      }
    })();
  }

  const otherModel: ModelId = modelId === "northstar" ? "helix" : "northstar";
  const otherDevice: DeviceId = deviceId === "atlas-arm-1" ? "meridian-gantry-1" : "atlas-arm-1";
  const canSwap = !busy && session.state !== "idle" && session.approval !== "pending";

  return (
    <div className="console">
      <section className="lede">
        <div>
          <p className="kicker">TouchAI · TAP Gateway sandbox</p>
          <h1>
            Intelligence without boundaries.
            <br />
            Action with trust.
          </h1>
        </div>
        <p>
          Neutral infrastructure for models and machines. A model may propose an
          action. TAP identifies the actor, checks permission, translates the
          request into the machine’s own commands, and verifies the result from
          sensors.
        </p>
      </section>

      <div className="workspace">
        <section className="panel controls" aria-label="Action request">
          <h2>Request</h2>
          <label className="field">
            <span>Operator intent</span>
            <textarea
              value={intent}
              onChange={(event) => setIntent(event.target.value)}
              rows={3}
              disabled={busy || session.approval === "pending"}
            />
          </label>
          <div className="presets">
            {PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={intent === preset.intent ? "chip active" : "chip"}
                disabled={busy || session.approval === "pending"}
                onClick={() => setIntent(preset.intent)}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <fieldset>
            <legend>Model</legend>
            {(Object.keys(MODELS) as ModelId[])
              .filter((id) => id !== "hosted" || hostedAvailable)
              .map((id) => (
              <label key={id} className={modelId === id ? "choice active" : "choice"}>
                <input
                  type="radio"
                  name="model"
                  checked={modelId === id}
                  disabled={busy || session.approval === "pending"}
                  onChange={() => setModelId(id)}
                />
                <span>
                  <strong>{MODELS[id].name}</strong>
                  <small>{MODELS[id].summary}</small>
                </span>
              </label>
            ))}
          </fieldset>

          <fieldset>
            <legend>Device</legend>
            {(Object.keys(DEVICES) as DeviceId[]).map((id) => (
              <label key={id} className={deviceId === id ? "choice active" : "choice"}>
                <input
                  type="radio"
                  name="device"
                  checked={deviceId === id}
                  disabled={busy || session.approval === "pending"}
                  onChange={() => setDeviceId(id)}
                />
                <span>
                  <strong>
                    {DEVICES[id].name} · {DEVICES[id].cell}
                  </strong>
                  <small>
                    {DEVICES[id].manufacturer} · {DEVICES[id].dialect}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>

          <fieldset>
            <legend>Actor</legend>
            {(Object.keys(ACTORS) as ActorId[])
              .filter((id) => !grantedActors || grantedActors.includes(id) || id === actorId)
              .map((id) => (
              <label key={id} className={actorId === id ? "choice active" : "choice"}>
                <input
                  type="radio"
                  name="actor"
                  checked={actorId === id}
                  disabled={busy || session.approval === "pending"}
                  onChange={() => setActorId(id)}
                />
                <span>
                  <strong>{ACTORS[id].name}</strong>
                  <small>
                    {ACTORS[id].organization}
                    {ACTORS[id].scopes.length
                      ? ` · ${ACTORS[id].scopes.join(", ")}`
                      : " · no action scopes"}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>

          <label className="field">
            <span>Demonstration fault</span>
            <select
              value={fault}
              disabled={busy || session.approval === "pending"}
              onChange={(event) => setFault(event.target.value as FaultMode)}
            >
              <option value="none">None</option>
              <option value="sensor_mismatch">Sensor mismatch</option>
              <option value="telemetry_lost">Missing telemetry</option>
              <option value="estop">Emergency stop</option>
            </select>
          </label>

          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={busy || !sessionId || session.approval === "pending"}
              onClick={() => startRun()}
            >
              {busy ? "Running through TAP" : "Run through TAP"}
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={reset}>
              Reset cells
            </button>
          </div>
          <p className="fine">
            {actor.name} is the requesting identity. The selected model only
            proposes. The gateway authorizes and verifies on the server.
            {hostedAvailable
              ? " A hosted model is connected."
              : " Helix and Northstar are the reference models in this prototype."}
          </p>
        </section>

        <section className="stage" aria-live="polite">
          <div className="stage-head">
            <div>
              <p className="kicker">Simulated cell</p>
              <h2>{device.name}</h2>
            </div>
            <span className={`pill state-${session.state}`}>{stateLabel(session)}</span>
          </div>
          <CellView
            world={world}
            deviceId={shownDevice}
            destination={session.proposal?.action.parameters.destination}
            sensorZone={session.sensors?.available ? session.sensors.objectZone : null}
          />
          {session.sensors?.available &&
          session.sensors.objectZone &&
          session.sensors.objectZone !== world.objectZone ? (
            <p className="mismatch-note">
              Sensors place {world.objectId} in {session.sensors.objectZone}. The dashed mark is where the controller reported it.
            </p>
          ) : null}
          <dl className="readout">
            <div>
              <dt>Tote</dt>
              <dd>
                {world.objectId} in {world.objectZone}
                {world.held ? ", held" : ""}
              </dd>
            </div>
            <div>
              <dt>Controller</dt>
              <dd>{session.controllerClaim ?? "No command issued"}</dd>
            </div>
            <div>
              <dt>Sensors</dt>
              <dd>
                {session.sensors
                  ? session.sensors.available
                    ? `${session.sensors.objectId} in ${session.sensors.objectZone}`
                    : "Telemetry missing"
                  : "Waiting for a reading"}
              </dd>
            </div>
          </dl>

          {session.approval === "pending" ? (
            <div className="approval">
              <p className="kicker">Operator approval</p>
              <h3>Restricted bay motion is waiting</h3>
              <p>
                {session.proposal?.action.name} on {device.name} would move{" "}
                {session.proposal?.action.parameters.objectId} to the restricted
                bay. No vendor command has been sent.
              </p>
              <div className="actions">
                <button type="button" className="primary" onClick={() => onApproval(true)}>
                  Approve action
                </button>
                <button type="button" className="danger" onClick={() => onApproval(false)}>
                  Reject action
                </button>
              </div>
            </div>
          ) : null}

          {session.error ? <p className="error-banner">{session.error}</p> : null}
          {gatewayError ? <p className="error-banner">{gatewayError}</p> : null}

          <div className="swap">
            <button
              type="button"
              className="secondary"
              disabled={!canSwap}
              onClick={() => startRun({ modelId: otherModel, restore: true })}
            >
              Run same intent with {MODELS[otherModel].name}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={!canSwap}
              onClick={() => startRun({ deviceId: otherDevice, restore: true })}
            >
              Run same intent on {DEVICES[otherDevice].name}
            </button>
          </div>
        </section>

        <section className="panel evidence" aria-label="TAP evidence">
          <h2>Lifecycle</h2>
          <ol className="lifecycle">
            {LIFECYCLE.map((state) => (
              <li
                key={state}
                className={
                  session.state === state || reached.has(state) ? "done" : undefined
                }
              >
                {state}
              </li>
            ))}
          </ol>
          {session.state === "failed" ||
          session.state === "aborted" ||
          session.state === "unknown" ? (
            <p className={`terminal state-${session.state}`}>{session.state}</p>
          ) : null}

          <h2>Model trace</h2>
          {session.proposal ? (
            <ol className="trace">
              {session.proposal.planningTrace.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
          ) : (
            <p className="muted">The selected model writes a planning trace when it proposes an action.</p>
          )}

          <h2>Policy</h2>
          {session.decision ? (
            <>
              <p className="decision">{session.decision.summary}</p>
              <ul className="checks">
                {session.decision.checks.map((check) => (
                  <li key={check.name} className={check.passed ? "pass" : "fail"}>
                    <span>{check.passed ? "Pass" : "Fail"}</span>
                    <span>
                      <strong>{check.name}</strong>
                      {check.detail}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="muted">Policy runs after a model proposes an action.</p>
          )}

          <h2>Verification</h2>
          {session.verification ? (
            <div className="verify">
              <p className={`outcome outcome-${session.verification.outcome}`}>
                {session.verification.outcome}
              </p>
              <p>
                Expected zone {session.verification.expected["object.zone"] ?? "ready"}.
                Observed {session.verification.observed["object.zone"] ?? session.verification.observed["device.ready"] ?? "missing"}.
              </p>
              <ul>
                {session.verification.evidence.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="muted">
              A controller acknowledgement is not treated as proof. Verification
              reads the cell after execution.
            </p>
          )}

          <h2>Vendor commands</h2>
          {session.frames.length ? (
            <ol className="commands">
              {session.frames.map((frame, index) => (
                <li key={frame.index} className={index <= session.cursor ? "sent" : undefined}>
                  <code>
                    {frame.command.step}
                  </code>
                  <span>{frame.label}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">No vendor command has been issued.</p>
          )}

          {session.proposal ? (
            <details className="envelope">
              <summary>TAP proposal</summary>
              <pre>{JSON.stringify(session.proposal, null, 2)}</pre>
            </details>
          ) : null}

          <h2>Audit</h2>
          {session.audit.length ? (
            <ol className="trace">
              {session.audit.map((event) => (
                <li key={event.seq}>
                  {event.state}: {event.message}
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">The gateway records each decision here.</p>
          )}
        </section>
      </div>

      <section className="proof">
        <div className="proof-head">
          <div>
            <p className="kicker">Interchange proof</p>
            <h2>Change the model or the machine. Keep the application request.</h2>
          </div>
          <button type="button" className="primary" disabled={busy} onClick={proveInterchange}>
            Run interchange proof
          </button>
        </div>
        <p className="proof-copy">
          The proof sends the same inspection move through Helix and Northstar,
          then through the Atlas arm and the Meridian gantry. Each machine keeps
          its own dialect. A visitor request is included so the permission check
          is visible beside the successful runs.
        </p>
        {proof ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Actor</th>
                  <th>Device</th>
                  <th>TAP action</th>
                  <th>Vendor dialect</th>
                  <th>Decision</th>
                  <th>Verification</th>
                  <th>Tote zone</th>
                  <th>Commands</th>
                </tr>
              </thead>
              <tbody>
                {proof.map((row) => (
                  <tr key={`${row.model}-${row.device}-${row.actor}`}>
                    <td>{row.model}</td>
                    <td>{row.actor}</td>
                    <td>{row.device}</td>
                    <td>{row.action}</td>
                    <td>{row.dialect}</td>
                    <td>{row.decision}</td>
                    <td>{row.verification}</td>
                    <td>{row.zone}</td>
                    <td>{row.commands}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Run the proof to compare all four model and device combinations.</p>
        )}
      </section>

      <section className="discovered">
        <p className="kicker">Discovered capabilities</p>
        <h2>
          {DEVICES[deviceId].name} declares {DEVICES[deviceId].capabilities.length} actions
        </h2>
        <ul>
          {DEVICES[deviceId].capabilities.map((capability) => (
            <li key={capability.name}>
              <code>{capability.name}</code>
              <span>{capability.summary}</span>
            </li>
          ))}
        </ul>
      </section>

      <p className="safety">
        This sandbox simulates two cells. TAP asks a device controller to act. It
        does not replace an emergency stop, a safety PLC, or a certified machine
        safeguard. The cells, models, and organizations here are demonstration
        fixtures.
      </p>
    </div>
  );
}
