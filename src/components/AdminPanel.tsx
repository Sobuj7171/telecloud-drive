import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Pause, Play, Plus, UserRound } from "lucide-react";
import { api } from "../lib/api";
import type { User } from "../types";

export default function AdminPanel({ notify }: { notify: (message: string, type?: "success" | "error") => void }) {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [loginId, setLoginId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api<{ users: User[] }>("/api/admin/users");
      setUsers(result.users);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Customer list পাওয়া যায়নি", "error");
    } finally { setLoading(false); }
  }, [notify]);

  useEffect(() => { void load(); }, [load]);

  async function createUser(event: FormEvent) {
    event.preventDefault();
    try {
      await api("/api/admin/users", { method: "POST", body: JSON.stringify({ loginId, displayName, password }) });
      setLoginId(""); setDisplayName(""); setPassword(""); setShowForm(false);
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

  return (
    <section className="settings-section admin-section">
      <div className="settings-heading"><div><span className="section-index">CUSTOMER ACCESS</span><h3>Customer অনুমতি</h3><p>এখান থেকে User ID তৈরি বা access বন্ধ করুন। Telegram permission আলাদাভাবে দিতে হবে না।</p></div><button className="secondary-button compact" type="button" onClick={() => setShowForm((value) => !value)}><Plus size={17} /> নতুন User</button></div>
      {showForm && <form className="admin-create-form" onSubmit={createUser}>
        <div className="two-fields"><div><label className="field-label" htmlFor="new-name">Customer name</label><input id="new-name" className="text-input" value={displayName} onChange={(event) => setDisplayName(event.target.value)} required /></div><div><label className="field-label" htmlFor="new-id">User ID</label><input id="new-id" className="text-input" value={loginId} onChange={(event) => setLoginId(event.target.value)} placeholder="customer-01" required /></div></div>
        <label className="field-label" htmlFor="new-password">Temporary password</label><input id="new-password" className="text-input" type="text" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} placeholder="কমপক্ষে ১২ অক্ষর" required />
        <button className="primary-button" type="submit">Access তৈরি করুন</button>
      </form>}
      <div className="user-list">
        {loading && <div className="skeleton-row" />}
        {!loading && users.map((item) => <div className="user-row" key={item.id}><span className="user-icon"><UserRound size={18} /></span><div className="user-details"><strong>{item.displayName}</strong><span>{item.loginId} • {item.role}</span></div><span className={`access-status ${item.status}`}>{item.status === "active" ? "Active" : "Suspended"}</span>{item.role !== "admin" && <button type="button" className="icon-button" onClick={() => toggle(item)} aria-label={item.status === "active" ? `${item.displayName} access বন্ধ করুন` : `${item.displayName} access চালু করুন`}>{item.status === "active" ? <Pause size={17} /> : <Play size={17} />}</button>}</div>)}
      </div>
    </section>
  );
}
