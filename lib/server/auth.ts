import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { query } from "./db";
import {
  devAuthEnabled,
  supabaseAnonKey,
  supabaseAuthConfigured,
  supabaseUrl,
  type Role,
} from "./env";
import { verifyPassword } from "./password";
import { ensureSeeded, ORG_ID } from "./seed";

export interface Principal {
  userId: string;
  email: string;
  displayName: string;
  organizationId: string;
  role: Role;
}

const DEV_COOKIE = "tap_dev_session";

function devSecret(): string {
  return process.env.TAP_DEV_PASSWORD || "tap-dev-disabled";
}

function sign(value: string): string {
  return createHmac("sha256", devSecret()).update(value).digest("hex");
}

function encodeDevCookie(userId: string): string {
  return `${userId}.${sign(userId)}`;
}

function decodeDevCookie(value: string | undefined): string | null {
  if (!value) return null;
  const [userId, signature] = value.split(".");
  if (!userId || !signature) return null;
  const expected = sign(userId);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  return userId;
}

export async function readPrincipal(): Promise<Principal | null> {
  await ensureSeeded();

  if (supabaseAuthConfigured()) {
    const cookieStore = await cookies();
    const supabase = createServerClient(supabaseUrl(), supabaseAnonKey(), {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll() {
          // Route handlers read the session. Cookie refresh belongs in middleware.
        },
      },
    });
    const { data } = await supabase.auth.getUser();
    if (!data.user?.email) return null;
    await query(
      `insert into profiles (id, email, display_name)
       values ($1, $2, $3)
       on conflict (id) do update set email = excluded.email`,
      [data.user.id, data.user.email, data.user.email],
    );
    return loadPrincipal(data.user.id);
  }

  if (!devAuthEnabled()) return null;
  const cookieStore = await cookies();
  const userId = decodeDevCookie(cookieStore.get(DEV_COOKIE)?.value);
  if (!userId) return null;
  return loadPrincipal(userId);
}

export async function requirePrincipal(): Promise<Principal> {
  const principal = await readPrincipal();
  if (!principal) {
    const error = new Error("Sign in to use the TAP gateway.");
    (error as Error & { status: number }).status = 401;
    throw error;
  }
  return principal;
}

async function loadPrincipal(userId: string): Promise<Principal | null> {
  const result = await query<{
    id: string;
    email: string;
    display_name: string;
    organization_id: string;
    role: Role;
  }>(
    `select p.id, p.email, p.display_name, m.organization_id, m.role
     from profiles p
     join memberships m on m.user_id = p.id
     where p.id = $1
     order by m.organization_id
     limit 1`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    userId: row.id,
    email: row.email,
    displayName: row.display_name,
    organizationId: row.organization_id,
    role: row.role,
  };
}

export async function signInDev(
  email: string,
  password: string,
): Promise<Principal | null> {
  if (!devAuthEnabled() || supabaseAuthConfigured()) return null;
  await ensureSeeded();
  const result = await query<{ id: string; password_hash: string | null }>(
    `select id, password_hash from profiles where email = $1`,
    [email.trim().toLowerCase()],
  );
  const row = result.rows[0];
  if (!row || !(await verifyPassword(password, row.password_hash))) return null;
  const principal = await loadPrincipal(row.id);
  if (!principal) return null;
  const cookieStore = await cookies();
  cookieStore.set(DEV_COOKIE, encodeDevCookie(row.id), {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
  });
  return principal;
}

export async function signOutDev(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(DEV_COOKIE);
}

export function authMode(): "supabase" | "development" | "unconfigured" {
  if (supabaseAuthConfigured()) return "supabase";
  if (devAuthEnabled()) return "development";
  return "unconfigured";
}

export { ORG_ID };
