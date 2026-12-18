"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Activity, ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, Mail, User } from "lucide-react";

export default function SignupForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.message ?? "Could not create account.");
      router.replace("/dashboard");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create account.");
      setLoading(false);
    }
  }

  return (
    <main className="login-shell">
      <section className="login-card form-card">
        <div className="login-brand"><span className="brandmark" aria-hidden="true"><Activity size={20} /></span><span>RequestFlow</span></div>
        <button type="button" className="back-button" onClick={() => router.push("/login")}><ArrowLeft size={14} /> Back to sign in</button>
        <div className="landing-heading">
          <p className="login-eyebrow">CREATE ACCOUNT</p>
          <h1>Join RequestFlow</h1>
          <p className="login-intro">Create a Creator account to submit and track requests.</p>
        </div>
        <form onSubmit={submit}>
          <label htmlFor="signup-name">Full name</label>
          <div className="login-input"><User size={16} /><input id="signup-name" required minLength={2} maxLength={100} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Your full name" /></div>
          <label htmlFor="signup-email">Email address</label>
          <div className="login-input"><Mail size={16} /><input id="signup-email" type="email" required maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" /></div>
          <label htmlFor="signup-password">Password</label>
          <div className="login-input"><LockKeyhole size={16} /><input id="signup-password" type={showPassword ? "text" : "password"} required minLength={10} maxLength={128} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 10 characters" /><button className="password-toggle" type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide passwords" : "Show passwords"}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>
          <label htmlFor="signup-confirm">Confirm password</label>
          <div className="login-input"><LockKeyhole size={16} /><input id="signup-confirm" type={showPassword ? "text" : "password"} required minLength={10} maxLength={128} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Repeat your password" /></div>
          {error && <div className="login-error" role="alert">{error}</div>}
          <button className="login-submit" type="submit" disabled={loading}>{loading ? <><span className="login-spinner" /> Creating account…</> : <>Create account <ArrowRight size={16} /></>}</button>
        </form>
      </section>
    </main>
  );
}
