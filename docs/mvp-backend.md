# TouchAI MVP backend

The console still calls the same TAP routes. Those routes now require a signed-in account, store the lifecycle in PostgreSQL, and keep the service role and database URL on the server.

## Trust boundary

- The browser may hold the Supabase URL and anon key. Those are public client values.
- `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `DATABASE_URL`, and `OPENAI_API_KEY` stay in server environment variables.
- A model may propose. It may not authorize, approve, or verify.
- The requester cannot approve their own restricted action.
- Demonstration faults are limited to a sandbox admin.
- Physical device adapters are not part of this MVP. The simulator writes virtual cell state.

## Local run

```bash
cp .env.example .env.local
# Set DATABASE_URL and TAP_DEV_PASSWORD for local development.
npm run dev
```

Local accounts, when `TAP_DEV_AUTH=1` and the process is not in production:

- `operator@touchai.local` proposes and runs granted actions
- `approver@touchai.local` approves a restricted action requested by someone else
- `admin@touchai.local` may select demonstration faults
- `viewer@touchai.local` can open a session and cannot run an action

## Supabase

1. Create a Supabase project.
2. Apply `supabase/migrations/001_tap_mvp.sql`.
3. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_DB_URL` or `DATABASE_URL`.
4. Create Auth users, then insert matching `profiles`, `memberships`, and `actor_grants` rows. `profiles.id` is the Supabase Auth user id.
5. Leave `TAP_DEV_AUTH` unset in production. Development sign-in is refused when `NODE_ENV=production` or `VERCEL=1`.

## Routes

- `GET /api/tap/me` returns the signed-in account.
- `GET /api/tap/discover` returns the catalog for that account.
- `POST /api/tap/session` opens a persisted session.
- `GET /api/tap/session/:id` reloads a persisted session.
- `POST /api/tap/session/:id` steps the lifecycle.
- `POST /api/tap/run` runs one action. It does not accept an approval on the same request.
