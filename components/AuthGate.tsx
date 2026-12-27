"use client";

import { FormEvent, useEffect, useState, type ReactNode } from "react";
import { createBrowserClient } from "@supabase/ssr";

interface Account {
  email: string;
  name: string;
  role: string;
}

export function AuthGate({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [auth, setAuth] = useState<"supabase" | "development" | "unconfigured" | null>(null);
  const [email, setEmail] = useState("operator@touchai.local");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  async function refresh() {
    const response = await fetch("/api/tap/me");
    const payload = await response.json();
    setAuth(payload.auth ?? null);
    if (response.ok && payload.user) {
      setAccount(payload.user);
      setError(null);
    } else {
      setAccount(null);
      if (response.status !== 401) {
        setError(payload.error || "The TAP gateway could not read the current account.");
      }
    }
    setReady(true);
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      if (auth === "supabase") {
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (!url || !key) {
          setError("Supabase Auth is not configured for this browser.");
          return;
        }
        const supabase = createBrowserClient(url, key);
        const result = await supabase.auth.signInWithPassword({ email, password });
        if (result.error) {
          setError(result.error.message);
          return;
        }
      } else {
        const response = await fetch("/api/tap/auth", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, password }),
        });
        const payload = await response.json();
        if (!response.ok) {
          setError(payload.error || "Sign-in failed.");
          return;
        }
      }
      setPassword("");
      await refresh();
    } catch {
      setError("The TAP gateway could not sign in.");
    }
  }

  async function signOut() {
    if (auth === "supabase") {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (url && key) {
        const supabase = createBrowserClient(url, key);
        await supabase.auth.signOut();
      }
    } else {
      await fetch("/api/tap/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "signout" }),
      });
    }
    setAccount(null);
  }

  if (!ready) {
    return <p className="muted">Checking the gateway account.</p>;
  }

  if (!account) {
    return (
      <section className="panel auth-panel" aria-label="Gateway sign-in">
        <p className="kicker">TouchAI · TAP Gateway</p>
        <h1>Sign in to run an action.</h1>
        <p>
          The gateway checks the signed-in account before a model may propose,
          and before an operator may approve a restricted move.
        </p>
        <form onSubmit={onSubmit}>
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              required
            />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <button type="submit" className="primary">
            Sign in
          </button>
        </form>
        {auth === "development" ? (
          <p className="fine">
            Local accounts: operator@touchai.local, approver@touchai.local,
            admin@touchai.local, viewer@touchai.local.
          </p>
        ) : null}
        {error ? <p className="error-banner">{error}</p> : null}
      </section>
    );
  }

  return (
    <>
      <div className="account-bar">
        <p>
          {account.name} · {account.role}
        </p>
        <button type="button" className="secondary" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
      {children}
    </>
  );
}
