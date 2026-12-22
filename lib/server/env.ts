export type Role = "viewer" | "operator" | "approver" | "admin";

export function databaseUrl(): string {
  return (
    process.env.DATABASE_URL?.trim() ||
    process.env.SUPABASE_DB_URL?.trim() ||
    ""
  );
}

export function supabaseUrl(): string {
  return process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
}

export function supabaseAnonKey(): string {
  return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";
}

export function supabaseServiceRoleKey(): string {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
}

export function supabaseAuthConfigured(): boolean {
  return Boolean(supabaseUrl() && supabaseAnonKey() && supabaseServiceRoleKey());
}

export function devAuthEnabled(): boolean {
  if (process.env.VERCEL === "1" || process.env.NODE_ENV === "production") {
    return false;
  }
  return process.env.TAP_DEV_AUTH === "1";
}

export function devPassword(): string {
  return process.env.TAP_DEV_PASSWORD?.trim() || "";
}

export function requireDatabaseUrl(): string {
  const url = databaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL or SUPABASE_DB_URL is not configured.");
  }
  return url;
}
