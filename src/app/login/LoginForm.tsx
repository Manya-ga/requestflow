"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const submitting = useRef(false);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/api/auth/login", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setError(result.error?.message ?? "Unable to sign in. Check your details and try again.");
        submitting.current = false;
        setLoading(false);
        return;
      }
      router.replace("/dashboard");
    } catch {
      setError("Unable to reach RequestFlow. Check your connection and try again.");
      submitting.current = false;
      setLoading(false);
    }
  }
  return <main className="login-screen"><section className="login-card">
    <div className="login-brand"><button type="button" className="brandmark" aria-label="Focus email address" onClick={() => emailInput.current?.focus()}><Activity size={20} aria-hidden="true" /></button><span>requestflow</span></div>
    <p className="login-eyebrow">REQUEST MANAGEMENT</p><h1>Welcome back</h1>
    <p className="login-intro">Sign in to submit, review or administer company requests.</p>
    <form onSubmit={submit}>
      <label htmlFor="email">Email address</label>
      <div className="login-input"><button type="button" className="login-icon-action" aria-label="Focus email address" onClick={() => emailInput.current?.focus()}><Mail size={16} aria-hidden="true" /></button><input ref={emailInput} id="email" type="email" autoComplete="username" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@requestflow.demo" /></div>
      <label htmlFor="password">Password</label>
      <div className="login-input"><button type="button" className="login-icon-action" aria-label="Focus password" onClick={() => passwordInput.current?.focus()}><LockKeyhole size={16} aria-hidden="true" /></button><input ref={passwordInput} id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" /><button className="password-toggle" type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}</button></div>
      {error && <div className="login-error" role="alert">{error}</div>}
      <button className="primary login-submit" type="submit" disabled={loading}>{loading ? <><span className="login-spinner" /> Signing in…</> : "Sign in"}</button>
    </form>
    <div className="demo-credentials"><b>Demo accounts</b><span>Creator: creator@requestflow.demo</span><span>Design Creator: design.creator@requestflow.demo</span><span>Manager: manager@requestflow.demo</span><span>Finance Manager: finance.manager@requestflow.demo</span><span>Technology Manager: technology.manager@requestflow.demo</span><span>Operations Handler: handler.operations@requestflow.demo</span><span>Operations Backup Handler: handler.operations.backup@requestflow.demo</span><span>Finance Handler: handler.finance@requestflow.demo</span><span>Technology Handler: handler.technology@requestflow.demo</span><span>Admin: admin@requestflow.demo</span><span>Demo sign-in is available for local assessment accounts.</span></div>
    <small className="login-disclaimer">Demo credentials are for local assessment use only.</small>
  </section></main>;
}
