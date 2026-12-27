import { Header } from "@/components/Header";

export default function DevelopersPage() {
  return (
    <>
      <Header active="developers" />
      <main className="shell document">
        <p className="kicker">TouchAI developer surface</p>
        <h1>Call the gateway. Keep the application request the same.</h1>
        <p className="lede-copy">
          The console is a client of the TAP Gateway. A signed-in developer can
          discover devices, run one action, or step through a session. Models
          propose. The gateway authorizes, dispatches, and verifies.
        </p>

        <h2>Discover</h2>
        <pre className="spec">{`curl http://127.0.0.1:3456/api/tap/discover`}</pre>

        <h2>Run one action</h2>
        <pre className="spec">{`curl -X POST http://127.0.0.1:3456/api/tap/run \\
  -H 'content-type: application/json' \\
  -d '{
    "modelId": "helix",
    "deviceId": "atlas-arm-1",
    "actorId": "agent.warehouse",
    "intent": "Move tote T-17 from staging to inspection"
  }'`}</pre>
        <p>
          Use <code>northstar</code> or <code>meridian-gantry-1</code> without
          changing the intent. A restricted-bay move stays pending until a
          different approver decides it on the session route.
        </p>

        <h2>Step through a session</h2>
        <p>
          <code>POST /api/tap/session</code> opens a gateway session. Then{" "}
          <code>POST /api/tap/session/&lt;id&gt;</code> accepts{" "}
          <code>begin</code>, <code>propose</code>, <code>authorize</code>,{" "}
          <code>approve</code>, <code>reject</code>, <code>dispatch</code>,{" "}
          <code>step</code>, <code>verify</code>, and <code>reset</code>.
        </p>

        <h2>Hosted model</h2>
        <p>
          When the gateway process has <code>OPENAI_API_KEY</code>, discovery
          lists a hosted model. That model may only propose a TAP action. The
          gateway still checks permission and verifies the result. Without the
          key, Helix and Northstar remain the reference models.
        </p>

        <h2>Safety boundary</h2>
        <p>
          These endpoints drive simulated cells. A TAP action is a request to a
          device controller. It does not replace an emergency stop, a safety
          PLC, or a certified safeguard.
        </p>
      </main>
    </>
  );
}
