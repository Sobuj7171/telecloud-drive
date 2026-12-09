import { useState } from "react";
import {
  getAutoLockMinutes,
  hasDecoyPin,
  isBiometricEnabled,
  promptBiometricUnlock,
  setAutoLockMinutes,
  setBiometricEnabled,
  setDecoyPin,
} from "../lib/vaultPro";

export default function VaultProSettings() {
  const [decoyInput, setDecoyInput] = useState("");
  const [decoyActive, setDecoyActive] = useState(() => hasDecoyPin());
  const [autoLock, setAutoLock] = useState(() => getAutoLockMinutes());
  const [biometric, setBiometric] = useState(() => isBiometricEnabled());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleSaveDecoy = () => {
    setDecoyPin(decoyInput);
    setDecoyActive(hasDecoyPin());
    setDecoyInput("");
    setStatusMsg(hasDecoyPin() ? "ডিকয় পিন সেভ হয়েছে।" : "ডিকয় পিন বন্ধ করা হয়েছে।");
  };

  const handleAutoLockChange = (val: number) => {
    setAutoLock(val);
    setAutoLockMinutes(val);
    setStatusMsg(val === 0 ? "অটো-লক বন্ধ করা হয়েছে।" : `অটো-লক ${val} মিনিটে সেট হয়েছে।`);
  };

  const handleToggleBiometric = async () => {
    if (!biometric) {
      const ok = await promptBiometricUnlock();
      if (ok) {
        setBiometric(true);
        setBiometricEnabled(true);
        setStatusMsg("বায়োমেট্রিক আনলক চালু হয়েছে।");
      } else {
        setStatusMsg("এই ডিভাইস বা ব্রাউজারে বায়োমেট্রিক পাওয়া যায়নি।");
      }
    } else {
      setBiometric(false);
      setBiometricEnabled(false);
      setStatusMsg("বায়োমেট্রিক আনলক বন্ধ করা হয়েছে।");
    }
  };

  return (
    <div
      style={{
        background: "#0f172a",
        border: "1px solid #1e293b",
        borderRadius: "12px",
        padding: "16px",
        marginTop: "14px",
        color: "#f8fafc",
      }}
    >
      <h3 style={{ margin: "0 0 12px 0", fontSize: "15px" }}>ভল্ট ও সিকিউরিটি প্রো</h3>

      <div style={{ marginBottom: "14px" }}>
        <div style={{ fontSize: "12px", color: "#94a3b8", marginBottom: "6px" }}>
          ডিকয় (Decoy) পিন মোড {decoyActive ? "(চালু আছে)" : "(বন্ধ)"}
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <input
            type="password"
            inputMode="numeric"
            value={decoyInput}
            onChange={(e) => setDecoyInput(e.target.value)}
            placeholder="ভুয়া পিন দিন (মুছতে খালি রাখুন)"
            style={{
              flex: 1,
              padding: "8px 10px",
              borderRadius: "8px",
              background: "#1e293b",
              color: "#fff",
              border: "1px solid #334155",
              fontSize: "13px",
            }}
          />
          <button
            type="button"
            onClick={handleSaveDecoy}
            style={{
              background: "#2563eb",
              color: "#fff",
              border: "none",
              borderRadius: "8px",
              padding: "8px 12px",
              fontSize: "12px",
              cursor: "pointer",
            }}
          >
            সেভ
          </button>
        </div>
      </div>

      <div style={{ marginBottom: "14px" }}>
        <div style={{ fontSize: "12px", color: "#94a3b8", marginBottom: "6px" }}>
          অটো-লক টাইমার (নিষ্ক্রিয় বা মিনিমাইজ করলে লক হবে)
        </div>
        <select
          value={autoLock}
          onChange={(e) => handleAutoLockChange(Number(e.target.value))}
          style={{
            width: "100%",
            padding: "8px 10px",
            borderRadius: "8px",
            background: "#1e293b",
            color: "#fff",
            border: "1px solid #334155",
            fontSize: "13px",
          }}
        >
          <option value={1}>১ মিনিট</option>
          <option value={3}>৩ মিনিট</option>
          <option value={5}>৫ মিনিট</option>
          <option value={0}>বন্ধ (Off)</option>
        </select>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: "13px" }}>বায়োমেট্রিক (ফিঙ্গারপ্রিন্ট / ফেস) আনলক</span>
        <button
          type="button"
          onClick={handleToggleBiometric}
          style={{
            background: biometric ? "#16a34a" : "#334155",
            color: "#fff",
            border: "none",
            borderRadius: "999px",
            padding: "6px 14px",
            fontSize: "12px",
            cursor: "pointer",
          }}
        >
          {biometric ? "চালু আছে" : "চালু করুন"}
        </button>
      </div>

      {statusMsg && (
        <div style={{ marginTop: "10px", fontSize: "12px", color: "#38bdf8" }}>
          {statusMsg}
        </div>
      )}
    </div>
  );
}
