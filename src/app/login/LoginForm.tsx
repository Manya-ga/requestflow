"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity, ArrowRight, Crown, Eye, EyeOff, LockKeyhole, Mail,
  ShieldCheck, UserPlus, Users,
} from "lucide-react";

type DemoRole = "CREATOR" | "REVIEWER" | "ADMIN";

export default function LoginForm() {
  const router = useRouter();
  const [mode, setMode] = useState<"landing" | "login">(
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mode") === "login"
      ? "login"
      : "landing",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState<DemoRole | "LOGIN" | null>(null);
  const submitting = useRef(false);
  const emailInput = useRef<HTMLInputElement>(null);

  async function loginWithEndpoint(url: string, body: unknown) {
    const response = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok || !result.success) {
      throw new Error(result.error?.message ?? "Authentication failed. Please try again.");
    }
    router.replace("/dashboard");
  }

  async function demoLogin(role: DemoRole) {
    if (submitting.current) return;
    submitting.current = true;
    setError("");
    setLoading(role);
    try {
      await loginWithEndpoint("/api/auth/demo", { role });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Demo login failed. Please try again.");
      submitting.current = false;
      setLoading(null);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setError("");
    setLoading("LOGIN");
    try {
      await loginWithEndpoint("/api/auth/login", { email, password });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to sign in.");
      submitting.current = false;
      setLoading(null);
    }
  }

  return (
    <main className="login-shell">
      <section className={`login-card ${mode === "landing" ? "landing-card" : "form-card"}`}>
        <div className="login-brand">
          <span className="brandmark" aria-hidden="true"><Activity size={20} /></span>
          <span>RequestFlow</span>
        </div>

        {mode === "landing" ? (
          <>
            <div className="landing-heading">
              <p className="login-eyebrow">REQUEST MANAGEMENT SYSTEM</p>
              <h1>Welcome to RequestFlow</h1>
              <p className="login-intro">Manage, review and approve requests seamlessly.</p>
            </div>

            <div className="demo-section">
              <div className="section-label"><span>Demo access</span><small>Instant workspace login</small></div>
              <button type="button" className="demo-button demo-creator" disabled={loading !== null} onClick={() => void demoLogin("CREATOR")}>
                <span className="demo-icon"><Users size={19} /></span>
                <span className="demo-copy"><b>Demo Creator Login</b><small>Create and track requests</small></span>
                {loading === "CREATOR" ? <span className="login-spinner" /> : <ArrowRight className="demo-arrow" size={17} />}
              </button>
              <button type="button" className="demo-button demo-manager" disabled={loading !== null} onClick={() => void demoLogin("REVIEWER")}>
                <span className="demo-icon"><ShieldCheck size={19} /></span>
                <span className="demo-copy"><b>Demo Manager Login</b><small>Review and make decisions</small></span>
                {loading === "REVIEWER" ? <span className="login-spinner" /> : <ArrowRight className="demo-arrow" size={17} />}
              </button>
              <button type="button" className="demo-button demo-admin" disabled={loading !== null} onClick={() => void demoLogin("ADMIN")}>
                <span className="demo-icon"><Crown size={19} /></span>
                <span className="demo-copy"><b>Demo Admin Login</b><small>Manage users and system settings</small></span>
                {loading === "ADMIN" ? <span className="login-spinner" /> : <ArrowRight className="demo-arrow" size={17} />}
              </button>
            </div>

            {error && <div className="login-error" role="alert">{error}</div>}

            <div className="auth-divider"><span>or continue with</span></div>
            <div className="auth-options">
              <button type="button" className="auth-option" onClick={() => { setMode("login"); setError(""); }}>
                <LockKeyhole size={17} /><span><b>Login</b><small>Registered users</small></span><ArrowRight size={16} />
              </button>
              <button type="button" className="auth-option" onClick={() => router.push("/signup")}>
                <UserPlus size={17} /><span><b>Sign Up</b><small>Create a Creator account</small></span><ArrowRight size={16} />
              </button>
            </div>
          </>
        ) : (
          <>
            <button type="button" className="back-button" onClick={() => { setMode("landing"); setError(""); }}>← Back to demo access</button>
            <div className="landing-heading">
              <p className="login-eyebrow">REGISTERED ACCOUNT</p>
              <h1>Welcome back</h1>
              <p className="login-intro">Sign in with your RequestFlow account.</p>
            </div>
            <form onSubmit={submit}>
              <label htmlFor="email">Email address</label>
              <div className="login-input">
                <button type="button" className="login-icon-action" aria-label="Focus email address" onClick={() => emailInput.current?.focus()}><Mail size={16} /></button>
                <input ref={emailInput} id="email" type="email" autoComplete="username" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" />
              </div>
              <label htmlFor="password">Password</label>
              <div className="login-input">
                <button type="button" className="login-icon-action" aria-label="Focus password" onClick={() => document.getElementById("password")?.focus()}><LockKeyhole size={16} /></button>
                <input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" />
                <button className="password-toggle" type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button>
              </div>
              {error && <div className="login-error" role="alert">{error}</div>}
              <button className="login-submit" type="submit" disabled={loading !== null}>
                {loading === "LOGIN" ? <><span className="login-spinner" /> Signing in…</> : <>Login securely <ArrowRight size={16} /></>}
              </button>
            </form>
            <button type="button" className="signup-link" onClick={() => router.push("/signup")}>New to RequestFlow? <b>Create an account</b></button>
          </>
        )}
      </section>
    </main>
  );
}
