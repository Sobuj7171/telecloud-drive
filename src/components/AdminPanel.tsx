import { useCallback, useEffect, useState, type FormEvent } from "react";
import { KeyRound, Pause, Play, Plus, UserRound, X } from "lucide-react";
import { api } from "../lib/api";
import type { User } from "../types";

interface PasswordResetRequest {
  id: string;
  login_id: string;
  display_name: string;
  status: string;
  created_at: number;
}

export default function AdminPanel({ notify }: { notify: (message: string, type?: "success" | "error") => void }) {
  const [users, setUsers] = useState<User[]>([]);
  const [resets, setResets] = useState<PasswordResetRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [loginId, setLoginId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [tgApiId, setTgApiId] = useState("");
  const [tgApiHash, setTgApiHash] = useState("");
  const [tgPhone, setTgPhone] = useState("");
  const [withTelegram, setWithTelegram] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await api<{ users: User[] }>("/api/admin/users");
      setUsers(result.users);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Customer list পাওয়া যায়নি", "error");
    } finally { setLoading(false); }
  }, [notify]);

  const loadResets = useCallback(async () => {
    try {
      const result = await api<{ requests: PasswordResetRequest[] }>("/api/admin/password-resets");
      setResets(result.requests);
    } catch { /* older worker — endpoint আসেনি */ }
  }, []);

  useEffect(() => { void load(); void loadResets(); }, [load, loadResets]);

  async function createUser(event: FormEvent) {
    event.preventDefault();
    try {
      const body: Record<string, string> = { loginId, displayName, password };
      if (withTelegram) {
        if (tgApiId.trim()) body.tgApiId = tgApiId.trim();
        if (tgApiHash.trim()) body.tgApiHash = tgApiHash.trim();
        if (tgPhone.trim()) body.tgPhone = tgPhone.trim();
      }
      await api("/api/admin/users", { method: "POST", body: JSON.stringify(body) });
      setLoginId(""); setDisplayName(""); setPassword(""); setTgApiId(""); setTgApiHash(""); setTgPhone(""); setWithTelegram(false); setShowForm(false);
      notify("Customer access তৈরি হয়েছে");
      await load();
    } catch (reason) { notify(reason instanceof Error ? reason.message : "Customer তৈরি হয়নি", "error"); }
  }

  async function toggle(user: User) {
    try {
      const status = user.status === "active" ? "suspended" : "active";
      await api("/api/admin/users", { method: "PATCH", body: JSON.stringify({ id: user.id, status }) });
      notify(status === "active" ? "Customer access চালু হয়েছে" : "Customer access বন্ধ হয়েছে");
      await load();
    } catch (reason) { notify(reason instanceof Error ? reason.message : "Status বদলানো যায়নি", "error"); }
  }

  async function submitReset(event: FormEvent) {
    event.preventDefault();
    if (!resetTarget) return;
    try {
      await api("/api/admin/users/reset-password", {
        method: "POST",
        body: JSON.stringify({ id: resetTarget.id, password: resetPassword }),
      });
      notify(`${resetTarget.displayName}-এর জন্য নতুন পাসওয়ার্ড সেট হয়েছে`);
      setResetTarget(null); setResetPassword("");
      await loadResets();
    } catch (reason) { notify(reason instanceof Error ? reason.message : "পাসওয়ার্ড বদলানো যায়নি", "error"); }
  }

  const pendingResets = resets.filter((item) => item.status === "pending");

  return (
    <section className="settings-section admin-section">
      <div className="settings-heading"><div><span className="section-index">CUSTOMER ACCESS</span><h3>Customer অনুমতি</h3><p>এখান থেকে User ID তৈরি, Telegram তথ্য দেওয়া বা access বন্ধ করুন। চাইলে Customer নিজেও signup করতে পারবে।</p></div><button className="secondary-button compact" type="button" onClick={() => setShowForm((value) => !value)}><Plus size={17} /> নতুন User</button></div>

      {pendingResets.length > 0 && <div className="reset-requests">
        <span className="section-index">PASSWORD RESET অনুরোধ ({pendingResets.length})</span>
        {pendingResets.map((item) => <div className="reset-row" key={item.id}><div className="user-details"><strong>{item.display_name}</strong><span>{item.login_id} • {new Date(item.created_at * 1000).toLocaleDateString("bn-BD")}</span></div><button className="secondary-button compact" type="button" onClick={() => { const target = users.find((user) => user.loginId.toLowerCase() === item.login_id.toLowerCase()); if (target) { setResetTarget(target); setResetPassword(""); } else notify("এই customer-এর account list-এ নেই", "error"); }}><KeyRound size={15} /> নতুন পাসওয়ার্ড দিন</button></div>)}
      </div>}

      {showForm && <form className="admin-create-form" onSubmit={createUser}>
        <div className="two-fields"><div><label className="field-label" htmlFor="new-name">Customer name</label><input id="new-name" className="text-input" value={displayName} onChange={(event) => setDisplayName(event.target.value)} required /></div><div><label className="field-label" htmlFor="new-id">User ID</label><input id="new-id" className="text-input" value={loginId} onChange={(event) => setLoginId(event.target.value)} placeholder="customer-01" required /></div></div>
        <label className="field-label" htmlFor="new-password">Temporary password</label>
        <input id="new-password" className="text-input" type="text" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} placeholder="কমপক্ষে ১২ অক্ষর" required />
        <label className="check-row" htmlFor="with-tg"><input id="with-tg" type="checkbox" checked={withTelegram} onChange={(event) => setWithTelegram(event.target.checked)} /> এখানেই Telegram তথ্য দিন (User আলাদা করে Settings-এ দেবে না)</label>
        {withTelegram && <>
          <p className="form-note">তিনটি তথ্যই দিতে হবে — API ID, API Hash, ফোন। দিলে User আর কখনো Telegram তথ্য দেবে না; নতুন ফোনেও সংযোগ থাকবে।</p>
          <div className="two-fields"><div><label className="field-label" htmlFor="new-tg-id">Telegram API ID</label><input id="new-tg-id" className="text-input" inputMode="numeric" value={tgApiId} onChange={(event) => setTgApiId(event.target.value)} placeholder="12345678" /></div><div><label className="field-label" htmlFor="new-tg-phone">Telegram ফোন</label><input id="new-tg-phone" className="text-input" inputMode="tel" value={tgPhone} onChange={(event) => setTgPhone(event.target.value)} placeholder="+8801XXXXXXXXX" /></div></div>
          <label className="field-label" htmlFor="new-tg-hash">Telegram API Hash</label>
          <input id="new-tg-hash" className="text-input" value={tgApiHash} onChange={(event) => setTgApiHash(event.target.value)} placeholder="32 অক্ষরের hash" />
        </>}
        <button className="primary-button" type="submit">Access তৈরি করুন</button>
      </form>}

      {resetTarget && <form className="admin-create-form reset-form" onSubmit={submitReset}>
        <div className="settings-heading"><div><span className="section-index">PASSWORD RESET</span><h3>{resetTarget.displayName}</h3><p>{resetTarget.loginId}-এর জন্য নতুন পাসওয়ার্ড দিন। পুরনো সব session বন্ধ হয়ে যাবে।</p></div><button className="icon-button" type="button" onClick={() => setResetTarget(null)} aria-label="বন্ধ করুন"><X size={17} /></button></div>
        <label className="field-label" htmlFor="reset-password">নতুন পাসওয়ার্ড (৮–১২৮ অক্ষর)</label>
        <input id="reset-password" className="text-input" type="text" value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} minLength={8} required />
        <button className="primary-button" type="submit">পাসওয়ার্ড সেট করুন</button>
      </form>}

      <div className="user-list">
        {loading && <div className="skeleton-row" />}
        {!loading && users.map((item) => <div className="user-row" key={item.id}><span className="user-icon"><UserRound size={18} /></span><div className="user-details"><strong>{item.displayName}</strong><span>{item.loginId} • {item.role}{item.telegramUserId ? " • Telegram আছে" : ""}</span></div><span className={`access-status ${item.status}`}>{item.status === "active" ? "Active" : "Suspended"}</span>{item.role !== "admin" && <>
          <button type="button" className="icon-button" onClick={() => { setResetTarget(item); setResetPassword(""); }} aria-label={`${item.displayName} পাসওয়ার্ড রিসেট করুন`}><KeyRound size={17} /></button>
          <button type="button" className="icon-button" onClick={() => toggle(item)} aria-label={item.status === "active" ? `${item.displayName} access বন্ধ করুন` : `${item.displayName} access চালু করুন`}>{item.status === "active" ? <Pause size={17} /> : <Play size={17} />}</button>
        </>}</div>)}
      </div>
    </section>
  );
}
