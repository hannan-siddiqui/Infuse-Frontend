/**
 * Login page — handles both login and registration.
 *
 * Provides a clean, premium-looking auth form that toggles between
 * login and registration modes. On success, stores the JWT token
 * via the AuthProvider and redirects to the main chat page.
 */

"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { login as apiLogin, register as apiRegister } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export default function LoginPage() {
  const router = useRouter();
  const { token, isReady, login } = useAuth();

  /** Toggle between 'login' and 'register' modes */
  const [mode, setMode] = useState<"login" | "register">("login");

  /** Form field values */
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  /** UI state */
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Redirect to home if already logged in
  useEffect(() => {
    if (isReady && token) router.replace("/");
  }, [isReady, token, router]);

  /** Handle form submission for both login and register */
  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      if (mode === "register") {
        const res = await apiRegister(username, email, password);
        login(res.access_token, res.username);
      } else {
        const res = await apiLogin(email, password);
        login(res.access_token, res.username);
      }
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  // Don't render until auth state is loaded from localStorage
  if (!isReady) return null;

  return (
    <div style={styles.page}>
      {/* Animated background gradient orbs */}
      <div style={styles.bgOrb1} />
      <div style={styles.bgOrb2} />

      <div style={styles.card}>
        {/* Logo */}
        <div style={styles.logoSection}>
          <h1 style={styles.logo}>
            <span style={styles.logoIcon}>◆</span> Infuse
          </h1>
          <p style={styles.tagline}>RAG-powered intelligence over your documents</p>
        </div>

        {/* Mode toggle tabs */}
        <div style={styles.tabs}>
          <button
            style={mode === "login" ? styles.tabActive : styles.tab}
            onClick={() => { setMode("login"); setError(""); }}
            type="button"
          >
            Sign In
          </button>
          <button
            style={mode === "register" ? styles.tabActive : styles.tab}
            onClick={() => { setMode("register"); setError(""); }}
            type="button"
          >
            Create Account
          </button>
        </div>

        {/* Auth form */}
        <form onSubmit={handleSubmit} style={styles.form}>
          {mode === "register" && (
            <div style={styles.field}>
              <label style={styles.label} htmlFor="username">Username</label>
              <input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Your display name"
                required
                minLength={3}
                style={styles.input}
              />
            </div>
          )}

          <div style={styles.field}>
            <label style={styles.label} htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
              style={styles.input}
            />
          </div>

          <div style={styles.field}>
            <label style={styles.label} htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              minLength={6}
              style={styles.input}
            />
          </div>

          {error && <p style={styles.error}>{error}</p>}

          <button type="submit" disabled={loading} style={styles.submitBtn}>
            {loading
              ? "Please wait…"
              : mode === "login"
                ? "Sign In"
                : "Create Account"}
          </button>
        </form>

        <p style={styles.footer}>
          {mode === "login" ? "Don't have an account? " : "Already have an account? "}
          <button
            type="button"
            style={styles.switchLink}
            onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}
          >
            {mode === "login" ? "Create one" : "Sign in"}
          </button>
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inline styles — premium dark glassmorphism design
// ---------------------------------------------------------------------------
const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "var(--bg)",
    position: "relative",
    overflow: "hidden",
  },
  bgOrb1: {
    position: "absolute",
    width: 500,
    height: 500,
    borderRadius: "50%",
    background: "radial-gradient(circle, rgba(108,140,255,0.15) 0%, transparent 70%)",
    top: -100,
    left: -100,
    pointerEvents: "none",
  },
  bgOrb2: {
    position: "absolute",
    width: 400,
    height: 400,
    borderRadius: "50%",
    background: "radial-gradient(circle, rgba(52,211,153,0.1) 0%, transparent 70%)",
    bottom: -80,
    right: -80,
    pointerEvents: "none",
  },
  card: {
    position: "relative",
    width: 420,
    maxWidth: "90vw",
    background: "rgba(26,29,39,0.85)",
    backdropFilter: "blur(24px)",
    border: "1px solid var(--border)",
    borderRadius: 20,
    padding: "2.5rem 2rem",
    display: "flex",
    flexDirection: "column",
    gap: "1.5rem",
    boxShadow: "0 25px 50px rgba(0,0,0,0.4), 0 0 0 1px rgba(108,140,255,0.08)",
  },
  logoSection: {
    textAlign: "center",
  },
  logo: {
    fontSize: "2rem",
    fontWeight: 700,
    color: "var(--accent)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "0.5rem",
    letterSpacing: "-0.02em",
  },
  logoIcon: {
    fontSize: "1.25rem",
    opacity: 0.8,
  },
  tagline: {
    color: "var(--muted)",
    fontSize: "0.875rem",
    marginTop: "0.375rem",
  },
  tabs: {
    display: "flex",
    background: "rgba(15,17,23,0.6)",
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  tab: {
    flex: 1,
    padding: "0.625rem",
    border: "none",
    borderRadius: 10,
    background: "transparent",
    color: "var(--muted)",
    cursor: "pointer",
    fontSize: "0.875rem",
    fontWeight: 500,
    transition: "all 0.2s ease",
  },
  tabActive: {
    flex: 1,
    padding: "0.625rem",
    border: "none",
    borderRadius: 10,
    background: "var(--accent)",
    color: "#fff",
    cursor: "pointer",
    fontSize: "0.875rem",
    fontWeight: 600,
    transition: "all 0.2s ease",
    boxShadow: "0 4px 12px rgba(108,140,255,0.3)",
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: "1.125rem",
  },
  field: {
    display: "flex",
    flexDirection: "column",
    gap: "0.375rem",
  },
  label: {
    fontSize: "0.75rem",
    textTransform: "uppercase" as const,
    letterSpacing: "0.06em",
    color: "var(--muted)",
    fontWeight: 600,
  },
  input: {
    padding: "0.75rem 1rem",
    borderRadius: 10,
    border: "1px solid var(--border)",
    background: "rgba(15,17,23,0.6)",
    color: "var(--text)",
    fontSize: "0.9375rem",
    outline: "none",
    transition: "border-color 0.2s ease, box-shadow 0.2s ease",
  },
  error: {
    color: "var(--error)",
    fontSize: "0.8125rem",
    textAlign: "center",
    padding: "0.5rem",
    background: "rgba(248,113,113,0.08)",
    borderRadius: 8,
    border: "1px solid rgba(248,113,113,0.15)",
  },
  submitBtn: {
    padding: "0.875rem",
    borderRadius: 12,
    border: "none",
    background: "linear-gradient(135deg, var(--accent) 0%, #5a7af0 100%)",
    color: "#fff",
    fontSize: "1rem",
    fontWeight: 600,
    cursor: "pointer",
    transition: "transform 0.15s ease, box-shadow 0.2s ease",
    boxShadow: "0 6px 20px rgba(108,140,255,0.25)",
    marginTop: "0.25rem",
  },
  footer: {
    textAlign: "center",
    fontSize: "0.8125rem",
    color: "var(--muted)",
  },
  switchLink: {
    background: "none",
    border: "none",
    color: "var(--accent)",
    cursor: "pointer",
    fontSize: "0.8125rem",
    fontWeight: 600,
    textDecoration: "underline",
    textUnderlineOffset: "2px",
  },
};
