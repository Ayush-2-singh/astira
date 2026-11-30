import { useState } from "react";
import type { FormEvent } from "react";
import { Field, Icon } from "@/components/ui";
import { useAuth } from "@/hooks/useAuth";

/**
 * Live mode only: the workspace needs a JWT before any API call can succeed
 * (integrations board, bridge card, results…). Demo mode never renders this.
 */
export function LoginScreen() {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "var(--canvas, #f4f1ea)" }}>
      <form className="filter-panel" onSubmit={submit} style={{ width: "min(400px, 100%)" }}>
        <span className="overline">SanDose LIMS</span>
        <h1 style={{ margin: "4px 0 6px", fontSize: 22 }}>Sign in</h1>
        <p className="helper-copy" style={{ marginTop: 0 }}>
          Connected to the live API. Use your LIMS account — sessions are held in the browser and every request carries
          the token.
        </p>

        <Field label="Email">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            required
            autoFocus
          />
        </Field>
        <Field label="Password">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </Field>

        {error && (
          <p role="alert" style={{ color: "var(--danger, #b3261e)", fontSize: 12, margin: "8px 0 0" }}>
            <Icon name="info" size={13} /> {error}
          </p>
        )}

        <button className="button button-primary" type="submit" disabled={busy} style={{ marginTop: 12, width: "100%" }}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
