# TouchAI

TouchAI is neutral infrastructure for models, agents, software, and machines. It is the flagship product of Billion Universe.

The working product in this repository is the TAP Gateway. An operator states an intent. A model proposes a Touch Actuation Protocol (TAP) action. The gateway checks identity and permission, translates the authorized action into a machine dialect, and verifies the outcome from sensor readings.

## What this prototype proves

- Two reference models, Helix and Northstar, can propose the same TAP action.
- A hosted model can propose that same action when the gateway has `OPENAI_API_KEY`.
- Two simulated machines, Atlas Arm and Meridian Gantry, accept the action through different command dialects.
- A visitor identity is denied before any vendor command is issued.
- A restricted-bay move waits for operator approval.
- Verification can fail, abort, or remain unknown even when a controller reported progress.
- Switching the model or the device does not require rewriting the application request.

The reference models, organizations, and cells are demonstration fixtures. This is not a production robot controller, and it is not a safety certification.

## Run

```bash
npm install
cp .env.example .env.local
npm run dev
```

The gateway stores sessions in PostgreSQL. Local development uses `DATABASE_URL` and `TAP_DEV_AUTH=1`. Production uses Supabase. See `docs/mvp-backend.md`.

The gateway console is the home page. The protocol draft is at `/protocol`. The HTTP examples are at `/developers`.

```bash
npm test
npm run build
```

## HTTP

`GET /api/tap/discover` lists models, actors, devices, and capabilities.

`POST /api/tap/run` runs one action:

```json
{
  "modelId": "helix",
  "deviceId": "atlas-arm-1",
  "actorId": "agent.warehouse",
  "intent": "Move tote T-17 from staging to inspection"
}
```

`modelId` may be `helix`, `northstar`, or `hosted`. `hosted` is accepted only when the gateway process has a model key. `deviceId` may be `atlas-arm-1` or `meridian-gantry-1`. `actorId` may be `agent.warehouse` or `agent.visitor`.

`POST /api/tap/session` opens a session. `POST /api/tap/session/<id>` steps that session through the same lifecycle the console uses.

## Safety boundary

TAP asks a device controller to act. It does not replace an emergency stop, a safety PLC, a hardware interlock, or a certified protective function.

## Specification

The draft contract is in `spec/tap-v0.1.md`.
