import { useState, type FormEvent } from "react";
import { ArrowRight, Cloud, Eye, EyeOff, LockKeyhole, Send, ShieldCheck } from "lucide-react";
import { api, setToken } from "../lib/api";
import type { User } from "../types";

export default function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (loginId.trim().length < 3 || password.length < 8) {
      setError("User ID ও সঠিক পাসওয়ার্ড দিন");
      return;
    }
    setBusy(true);
    try {
      const result = await api<{ token: string; user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ loginId: loginId.trim(), password }),
      });
      setToken(result.token);
      onLogin(result.user);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "লগইন করা যায়নি");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-shell">
      <section className="login-story" aria-label="TeleCloud পরিচিতি">
        <div className="brand brand-large"><span className="brand-mark"><Cloud size={24} /></span><span>TeleCloud</span></div>
        <div className="story-copy">
          <span className="status-label"><span className="live-dot" /> YOUR STORAGE. YOUR TELEGRAM.</span>
          <h1>ফাইল রাখুন<br /><em>নিজের নিয়ন্ত্রণে।</em></h1>
          <p>ড্রাইভ, গ্যালারি ও প্রাইভেট ভল্ট—সব ফাইলের ব্যাকআপ সরাসরি আপনার Telegram Saved Messages-এ।</p>
        </div>
        <div className="backup-visual" aria-hidden="true">
          <div className="backup-node"><Cloud size={28} /><span>আপনার ডিভাইস</span></div>
          <div className="backup-track"><span className="backup-packet" /><span className="backup-packet delay" /></div>
          <div className="backup-node telegram-node"><Send size={28} /><span>Saved Messages</span></div>
        </div>
        <div className="story-foot"><ShieldCheck size={18} /><span>Cloudflare-এ থাকে শুধু ফাইলের তথ্য। মূল ফাইল থাকে আপনার Telegram-এ।</span></div>
      </section>

      <section className="login-form-area">
        <form className="login-card" onSubmit={submit}>
          <div className="mobile-brand brand"><span className="brand-mark"><Cloud size={20} /></span><span>TeleCloud</span></div>
          <span className="section-index">SECURE ACCESS</span>
          <h2>আপনার ক্লাউডে<br />ফিরে আসুন</h2>
          <p className="form-intro">Admin-এর দেওয়া User ID ও পাসওয়ার্ড ব্যবহার করুন।</p>
          <label className="field-label" htmlFor="login-id">User ID</label>
          <div className="input-wrap"><input id="login-id" autoComplete="username" value={loginId} onChange={(event) => setLoginId(event.target.value)} placeholder="your-user-id" autoCapitalize="none" /></div>
          <label className="field-label" htmlFor="password">পাসওয়ার্ড</label>
          <div className="input-wrap password-wrap"><LockKeyhole size={18} /><input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="আপনার পাসওয়ার্ড" /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
          {error && <div className="form-error" role="alert">{error}</div>}
          <button className="primary-button login-submit" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : <><span>লগইন করুন</span><ArrowRight size={19} /></>}</button>
          <p className="login-help">User ID নেই? আপনার TeleCloud Admin-এর সঙ্গে যোগাযোগ করুন।</p>
        </form>
      </section>
    </main>
  );
}
