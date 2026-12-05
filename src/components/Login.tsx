import { useState, type FormEvent } from "react";
import { ArrowRight, ArrowLeft, Eye, EyeOff, LockKeyhole, Send, ShieldCheck, UserRound, KeyRound, MessageCircle } from "lucide-react";
import { api, setToken } from "../lib/api";
import type { User } from "../types";

type Mode = "login" | "forgot" | "register";
type RegisterStep = "details" | "telegram" | "otp";

export default function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [mode, setMode] = useState<Mode>("login");

  return (
    <main className="login-shell">
      <section className="login-story" aria-label="TeleCloud পরিচিতি">
        <div className="brand brand-large"><img className="brand-logo" src="/telecloud-logo.png" alt="TeleCloud logo" width={46} height={46} /><span>TeleCloud</span></div>
        <div className="story-copy">
          <span className="status-label"><span className="live-dot" /> END-TO-END ENCRYPTED • YOUR TELEGRAM</span>
          <h1>ফাইল রাখুন<br /><em>Telegram-ও দেখতে পাবে না।</em></h1>
          <p>ড্রাইভ, গ্যালারি ও প্রাইভেট ভল্ট—প্রতিটি ফাইল আপনার ডিভাইসে encrypt হয়ে আপনার Telegram Saved Messages-এ ব্যাকআপ হয়। আসল ফাইল খোলা যায় শুধু এই অ্যাপে।</p>
        </div>
        <div className="backup-visual" aria-hidden="true">
          <div className="backup-node"><LockKeyhole size={28} /><span>Encrypt (আপনার key)</span></div>
          <div className="backup-track"><span className="backup-packet" /><span className="backup-packet delay" /></div>
          <div className="backup-node telegram-node"><Send size={28} /><span>Saved Messages (ciphertext)</span></div>
        </div>
        <div className="story-foot"><ShieldCheck size={18} /><span>Cloudflare-এ থাকে শুধু ফাইলের তথ্য। Telegram-এ থাকে শুধু ciphertext—ফাইলের নাম বা content নয়। Encryption Key কোনো সার্ভারে যায় না।</span></div>
      </section>

      <section className="login-form-area">
        {mode === "login" && <LoginForm onLogin={onLogin} onForgot={() => setMode("forgot")} onRegister={() => setMode("register")} />}
        {mode === "forgot" && <ForgotForm onBack={() => setMode("login")} />}
        {mode === "register" && <RegisterForm onLogin={onLogin} onBack={() => setMode("login")} />}
      </section>
    </main>
  );
}

function LoginForm({ onLogin, onForgot, onRegister }: { onLogin: (user: User) => void; onForgot: () => void; onRegister: () => void }) {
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
    <form className="login-card" onSubmit={submit}>
      <div className="mobile-brand brand"><img className="brand-logo" src="/telecloud-logo.png" alt="TeleCloud logo" width={34} height={34} /><span>TeleCloud</span></div>
      <span className="section-index">SECURE ACCESS</span>
      <h2>আপনার ক্লাউডে<br />ফিরে আসুন</h2>
      <p className="form-intro">User ID ও পাসওয়ার্ড দিয়ে লগইন করুন। আপনার Telegram সংযোগ account-এর সাথে থাকে।</p>
      <label className="field-label" htmlFor="login-id">User ID</label>
      <div className="input-wrap"><input id="login-id" autoComplete="username" value={loginId} onChange={(event) => setLoginId(event.target.value)} placeholder="your-user-id" autoCapitalize="none" /></div>
      <label className="field-label" htmlFor="password">পাসওয়ার্ড</label>
      <div className="input-wrap password-wrap"><LockKeyhole size={18} /><input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="আপনার পাসওয়ার্ড" /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="primary-button login-submit" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : <><span>লগইন করুন</span><ArrowRight size={19} /></>}</button>
      <div className="login-links">
        <button type="button" className="link-button" onClick={onForgot}><KeyRound size={15} /> পাসওয়ার্ড ভুলে গেছেন?</button>
        <button type="button" className="link-button" onClick={onRegister}><UserRound size={15} /> নতুন User তৈরি করুন</button>
      </div>
    </form>
  );
}

function ForgotForm({ onBack }: { onBack: () => void }) {
  const [loginId, setLoginId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(""); setMessage("");
    if (loginId.trim().length < 3) { setError("User ID দিন"); return; }
    setBusy(true);
    try {
      const result = await api<{ message: string }>("/api/auth/forgot", {
        method: "POST",
        body: JSON.stringify({ loginId: loginId.trim() }),
      });
      setMessage(result.message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "অনুরোধ পাঠানো যায়নি");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="login-card" onSubmit={submit}>
      <div className="mobile-brand brand"><img className="brand-logo" src="/telecloud-logo.png" alt="TeleCloud logo" width={34} height={34} /><span>TeleCloud</span></div>
      <span className="section-index">PASSWORD HELP</span>
      <h2>পাসওয়ার্ড<br />ভুলে গেছেন?</h2>
      <p className="form-intro">আপনার User ID দিন। Admin-এর কাছে পাসওয়ার্ড রিসেটের অনুরোধ পাঠানো হবে। Admin নতুন পাসওয়ার্ড দিলে সেটি দিয়ে লগইন করুন।</p>
      <label className="field-label" htmlFor="forgot-id">User ID</label>
      <div className="input-wrap"><input id="forgot-id" autoComplete="username" value={loginId} onChange={(event) => setLoginId(event.target.value)} placeholder="your-user-id" autoCapitalize="none" /></div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {message && <div className="form-success" role="status">{message}</div>}
      <button className="primary-button login-submit" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : <><span>রিসেট অনুরোধ পাঠান</span><Send size={18} /></>}</button>
      <div className="login-links"><button type="button" className="link-button" onClick={onBack}><ArrowLeft size={15} /> লগইন-এ ফিরে যান</button></div>
    </form>
  );
}

function RegisterForm({ onLogin, onBack }: { onLogin: (user: User) => void; onBack: () => void }) {
  const [step, setStep] = useState<RegisterStep>("details");
  const [loginId, setLoginId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [tgApiId, setTgApiId] = useState("");
  const [tgApiHash, setTgApiHash] = useState("");
  const [tgPhone, setTgPhone] = useState("");
  const [needCode, setNeedCode] = useState(false);
  const [needPassword, setNeedPassword] = useState(false);
  const [code, setCode] = useState("");
  const [twoFa, setTwoFa] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submitDetails(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (loginId.trim().length < 3) { setError("User ID কমপক্ষে ৩ অক্ষর দিন"); return; }
    if (password.length < 12) { setError("পাসওয়ার্ড কমপক্ষে ১২ অক্ষর দিন"); return; }
    if (password !== confirm) { setError("দুই পাসওয়ার্ড মিলছে না"); return; }
    setStep("telegram");
  }

  async function submitTelegram(event: FormEvent) {
    event.preventDefault();
    setError(""); setNeedCode(false); setNeedPassword(false); setCode(""); setTwoFa("");
    const apiId = Number(tgApiId);
    if (!/^\d{4,12}$/.test(tgApiId)) { setError("Telegram API ID সঠিক দিন"); return; }
    if (!/^[a-fA-F0-9]{32}$/.test(tgApiHash)) { setError("Telegram API Hash ৩২ অক্ষরের hex হতে হবে"); return; }
    if (!/^\+\d{8,16}$/.test(tgPhone)) { setError("ফোনটি +8801XXXXXXXXX আকারে দিন"); return; }
    setBusy(true);
    try {
      const telegram = await import("../lib/telegram");
      const identity = await telegram.beginTelegramLogin(apiId, tgApiHash, tgPhone, {
        onCodeRequired: () => { setNeedCode(true); setBusy(false); },
        onPasswordRequired: () => { setNeedCode(false); setNeedPassword(true); setBusy(false); },
      });
      await finishRegister(identity.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Telegram লগইন সম্পন্ন হয়নি");
      setNeedCode(false); setNeedPassword(false);
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!code.trim()) { setError("OTP কোড দিন"); return; }
    setBusy(true);
    try {
      const telegram = await import("../lib/telegram");
      telegram.submitTelegramCode(code.trim());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "কোড পাঠানো যায়নি");
    } finally {
      setBusy(false);
    }
  }

  async function submitTwoFa(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!twoFa) { setError("2FA পাসওয়ার্ড দিন"); return; }
    setBusy(true);
    try {
      const telegram = await import("../lib/telegram");
      telegram.submitTelegramPassword(twoFa);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "পাসওয়ার্ড পাঠানো যায়নি");
    } finally {
      setBusy(false);
    }
  }

  async function finishRegister(telegramUserId: string) {
    const telegram = await import("../lib/telegram");
    const result = await api<{ token: string; user: User }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        loginId: loginId.trim(),
        displayName: displayName.trim() || loginId.trim(),
        password,
        tgApiId: tgApiId.trim(),
        tgApiHash: tgApiHash.trim(),
        tgPhone: tgPhone.trim(),
        tgSession: telegram.getSavedSession(),
        telegramUserId,
      }),
    });
    setToken(result.token);
    onLogin(result.user);
  }

  return (
    <form className="login-card" onSubmit={step === "details" ? submitDetails : needCode ? submitCode : needPassword ? submitTwoFa : submitTelegram}>
      <div className="mobile-brand brand"><img className="brand-logo" src="/telecloud-logo.png" alt="TeleCloud logo" width={34} height={34} /><span>TeleCloud</span></div>
      <span className="section-index">NEW ACCOUNT</span>
      <h2>নতুন User<br />তৈরি করুন</h2>

      {step === "details" && <>
        <p className="form-intro">প্রথমে আপনার account-এর তথ্য দিন। তারপর Telegram সংযোগ হবে—একবার দিলেই আর কখনো দিতে হবে না।</p>
        <label className="field-label" htmlFor="reg-name">আপনার নাম</label>
        <div className="input-wrap"><input id="reg-name" autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="পুরো নাম" /></div>
        <label className="field-label" htmlFor="reg-id">User ID</label>
        <div className="input-wrap"><input id="reg-id" autoComplete="username" value={loginId} onChange={(event) => setLoginId(event.target.value)} placeholder="your-user-id" autoCapitalize="none" /></div>
        <label className="field-label" htmlFor="reg-password">পাসওয়ার্ড (কমপক্ষে ১২ অক্ষর)</label>
        <div className="input-wrap"><input id="reg-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="নতুন পাসওয়ার্ড" /></div>
        <label className="field-label" htmlFor="reg-confirm">পাসওয়ার্ড আবার দিন</label>
        <div className="input-wrap"><input id="reg-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="পাসওয়ার্ড নিশ্চিত করুন" /></div>
      </>}

      {step === "telegram" && !needCode && !needPassword && <>
        <p className="form-intro"><MessageCircle size={15} /> আপনার Telegram-এর তথ্য দিন। এই তথ্য আপনার account-এ সংরক্ষিত থাকবে—নতুন ফোনে লগইন করলেও আবার দিতে হবে না।</p>
        <label className="field-label" htmlFor="reg-api-id">Telegram API ID</label>
        <div className="input-wrap"><input id="reg-api-id" inputMode="numeric" value={tgApiId} onChange={(event) => setTgApiId(event.target.value)} placeholder="যেমন: 12345678" autoCapitalize="none" /></div>
        <label className="field-label" htmlFor="reg-api-hash">Telegram API Hash</label>
        <div className="input-wrap"><input id="reg-api-hash" value={tgApiHash} onChange={(event) => setTgApiHash(event.target.value)} placeholder="32 অক্ষরের hash" autoCapitalize="none" /></div>
        <label className="field-label" htmlFor="reg-phone">Telegram ফোন নম্বর</label>
        <div className="input-wrap"><input id="reg-phone" inputMode="tel" value={tgPhone} onChange={(event) => setTgPhone(event.target.value)} placeholder="+8801XXXXXXXXX" autoCapitalize="none" /></div>
        <p className="form-note">OTP পাঠানো হবে আপনার Telegram-এ (SMS নয়)। Telegram-এ 2FA থাকলে পরের ধাপে সেটিও দিতে হবে।</p>
      </>}

      {needCode && <>
        <p className="form-intro">আপনার Telegram-এ OTP কোড পাঠানো হয়েছে। কোডটি নিচে দিন।</p>
        <label className="field-label" htmlFor="reg-code">Telegram OTP</label>
        <div className="input-wrap"><input id="reg-code" inputMode="numeric" value={code} onChange={(event) => setCode(event.target.value)} placeholder="12345" autoCapitalize="none" /></div>
      </>}

      {needPassword && <>
        <p className="form-intro">আপনার Telegram account-এ 2FA আছে। Cloud password দিন।</p>
        <label className="field-label" htmlFor="reg-2fa">2FA পাসওয়ার্ড</label>
        <div className="input-wrap"><input id="reg-2fa" type="password" value={twoFa} onChange={(event) => setTwoFa(event.target.value)} placeholder="Telegram cloud password" /></div>
      </>}

      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="primary-button login-submit" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : <>
        <span>{step === "details" ? "পরের ধাপ" : needCode ? "কোড নিশ্চিত করুন" : needPassword ? "2FA নিশ্চিত করুন" : "OTP পাঠান ও account তৈরি করুন"}</span>
        <ArrowRight size={19} />
      </>}</button>
      <div className="login-links">
        {step === "telegram" && <button type="button" className="link-button" onClick={() => { setStep("details"); setError(""); }}><ArrowLeft size={15} /> আগের ধাপ</button>}
        <button type="button" className="link-button" onClick={onBack}><ArrowLeft size={15} /> লগইন-এ ফিরে যান</button>
      </div>
    </form>
  );
}
