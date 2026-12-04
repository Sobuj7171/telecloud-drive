import { useState, type FormEvent } from "react";
import { KeyRound, Send, ShieldCheck, Unplug } from "lucide-react";
import { api } from "../lib/api";
import {
  beginTelegramLogin,
  disconnectTelegram,
  restoreTelegram,
  submitTelegramCode,
  submitTelegramPassword,
  telegramConfig,
  type TelegramIdentity,
} from "../lib/telegram";

interface Props {
  identity: TelegramIdentity | null;
  onIdentity: (identity: TelegramIdentity | null) => void;
  notify: (message: string, type?: "success" | "error") => void;
}

export default function TelegramSettings({ identity, onIdentity, notify }: Props) {
  const config = telegramConfig();
  const [apiId, setApiId] = useState(config.apiId ? String(config.apiId) : "");
  const [apiHash, setApiHash] = useState(config.apiHash);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [phase, setPhase] = useState<"form" | "code" | "password" | "busy">("form");

  async function restore() {
    setPhase("busy");
    const restored = await restoreTelegram();
    if (restored) onIdentity(restored);
    else notify("সংরক্ষিত Telegram সেশন পাওয়া যায়নি", "error");
    setPhase("form");
  }

  async function finishLogin(promise: Promise<TelegramIdentity>) {
    try {
      const result = await promise;
      onIdentity(result);
      await api("/api/auth/telegram", { method: "PATCH", body: JSON.stringify({ telegramUserId: result.id }) });
      notify("Telegram সংযোগ সম্পন্ন। ব্যাকআপ এখন Saved Messages-এ যাবে।");
      setPhase("form");
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Telegram সংযোগ হয়নি", "error");
      setPhase("form");
    }
  }

  async function connect(event: FormEvent) {
    event.preventDefault();
    if (!/^\+\d{8,16}$/.test(phone.trim())) {
      notify("+880... format-এ phone number দিন", "error");
      return;
    }
    setPhase("busy");
    const promise = beginTelegramLogin(Number(apiId), apiHash.trim(), phone.trim(), {
      onCodeRequired: () => setPhase("code"),
      onPasswordRequired: () => setPhase("password"),
    });
    await finishLogin(promise);
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault();
    submitTelegramCode(code.trim());
    setPhase("busy");
  }

  async function verifyPassword(event: FormEvent) {
    event.preventDefault();
    submitTelegramPassword(password);
    setPhase("busy");
  }

  async function disconnect() {
    await disconnectTelegram();
    onIdentity(null);
    notify("এই ডিভাইস থেকে Telegram সেশন সরানো হয়েছে");
  }

  if (identity) {
    return (
      <section className="settings-section telegram-connected">
        <div className="settings-heading"><div><span className="section-index">STORAGE CONNECTION</span><h3>Telegram সংযুক্ত আছে</h3><p>ফাইল সরাসরি Saved Messages-এ যাবে।</p></div><span className="connection-check"><ShieldCheck size={22} /></span></div>
        <div className="identity-row"><span className="telegram-avatar"><Send size={22} /></span><div><strong>{identity.name}</strong><span>ID {identity.id}{identity.username ? ` • @${identity.username}` : ""}</span></div></div>
        <button type="button" className="secondary-button danger-text" onClick={disconnect}><Unplug size={17} /> এই ডিভাইস থেকে Disconnect</button>
      </section>
    );
  }

  return (
    <section className="settings-section">
      <div className="settings-heading"><div><span className="section-index">STORAGE CONNECTION</span><h3>Telegram সংযোগ করুন</h3><p>Telegram অ্যাপ খুলে আলাদা permission দেওয়ার দরকার নেই। এখান থেকেই OTP ও 2FA সম্পন্ন হবে।</p></div><span className="connection-check muted"><KeyRound size={22} /></span></div>
      {config.hasSession && <button type="button" className="secondary-button full-width" onClick={restore} disabled={phase === "busy"}>সংরক্ষিত সেশন Restore করুন</button>}
      {phase === "code" && <form onSubmit={verifyCode} className="stack-form"><label className="field-label" htmlFor="tg-code">Telegram-এ পাওয়ানো code</label><input id="tg-code" className="text-input" inputMode="numeric" autoFocus value={code} onChange={(event) => setCode(event.target.value)} placeholder="12345" required /><button className="primary-button" type="submit">Code যাচাই করুন</button></form>}
      {phase === "password" && <form onSubmit={verifyPassword} className="stack-form"><label className="field-label" htmlFor="tg-password">Telegram 2FA password</label><input id="tg-password" className="text-input" type="password" autoFocus value={password} onChange={(event) => setPassword(event.target.value)} required /><button className="primary-button" type="submit">সংযোগ সম্পন্ন করুন</button></form>}
      {(phase === "form" || phase === "busy") && <form onSubmit={connect} className="stack-form">
        <div className="two-fields"><div><label className="field-label" htmlFor="api-id">Telegram API ID</label><input id="api-id" className="text-input" inputMode="numeric" value={apiId} onChange={(event) => setApiId(event.target.value)} placeholder="12345678" required /></div><div><label className="field-label" htmlFor="api-hash">API Hash</label><input id="api-hash" className="text-input" value={apiHash} onChange={(event) => setApiHash(event.target.value)} placeholder="32-character hash" required /></div></div>
        <p className="field-help">একবার <a href="https://my.telegram.org" target="_blank" rel="noreferrer">my.telegram.org</a> থেকে API credentials নিন। এগুলো এই ব্রাউজারে থাকে।</p>
        <label className="field-label" htmlFor="tg-phone">Telegram phone number</label><input id="tg-phone" className="text-input" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+8801XXXXXXXXX" required />
        <button className="primary-button" type="submit" disabled={phase === "busy"}>{phase === "busy" ? <span className="spinner" /> : <><Send size={17} /> OTP পাঠান</>}</button>
      </form>}
    </section>
  );
}
