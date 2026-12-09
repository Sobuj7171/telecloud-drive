import { useCallback, useEffect, useState } from "react";
import { Fingerprint, Lock, ShieldCheck } from "lucide-react";
import {
  hashLockPin,
  isBiometricSupported,
  isNativeAndroid,
  promptNativeBiometric,
} from "../lib/nativeBiometric";

const KEY_ENABLED = "telecloud_applock_enabled_v1";
const KEY_PIN_HASH = "telecloud_applock_pin_hash_v1";
const KEY_BIO_ENABLED = "telecloud_applock_bio_v1";

export function AppLockGate() {
  const [locked, setLocked] = useState(() => localStorage.getItem(KEY_ENABLED) === "1");
  const [pinInput, setPinInput] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [bioAvailable, setBioAvailable] = useState(false);

  const bioEnabled = localStorage.getItem(KEY_BIO_ENABLED) !== "0";

  const triggerBiometric = useCallback(async () => {
    setErrorMsg("");
    const res = await promptNativeBiometric(
      "TeleCloud Drive আনলক করুন",
      "ফিঙ্গারপ্রিন্ট বা ফেস লক দিন",
    );
    if (res.verified) {
      setLocked(false);
      setPinInput("");
    } else if (res.error) {
      setErrorMsg(res.error);
    }
  }, []);

  useEffect(() => {
    void isBiometricSupported().then((ok) => {
      setBioAvailable(ok);
      if (ok && locked && bioEnabled) {
        void triggerBiometric();
      }
    });
  }, [bioEnabled, locked, triggerBiometric]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden" && localStorage.getItem(KEY_ENABLED) === "1") {
        setLocked(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  if (!locked) return null;

  const handlePinUnlock = async () => {
    const savedHash = localStorage.getItem(KEY_PIN_HASH) || "";
    if (!savedHash) {
      setLocked(false);
      return;
    }
    const candidate = await hashLockPin(pinInput);
    if (candidate === savedHash) {
      setLocked(false);
      setPinInput("");
      setErrorMsg("");
    } else {
      setErrorMsg("পিন সঠিক নয়। আবার চেষ্টা করুন।");
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "grid",
        placeItems: "center",
        padding: "20px",
        background: "linear-gradient(145deg, #060b19, #0f172a 60%, #1e293b)",
        color: "#f8fafc",
      }}
    >
      <div
        style={{
          width: "min(100%, 360px)",
          padding: "26px 22px",
          borderRadius: "20px",
          background: "rgba(15, 23, 42, 0.92)",
          border: "1px solid rgba(56, 189, 248, 0.28)",
          boxShadow: "0 24px 60px rgba(0, 0, 0, 0.55)",
          textAlign: "center",
        }}
      >
        <div
          style={{
            width: "56px",
            height: "56px",
            margin: "0 auto 14px",
            borderRadius: "999px",
            display: "grid",
            placeItems: "center",
            background: "rgba(56, 189, 248, 0.16)",
            color: "#38bdf8",
          }}
        >
          <Lock size={26} />
        </div>
        <h2 style={{ margin: "0 0 6px", fontSize: "18px" }}>TeleCloud Drive লক করা আছে</h2>
        <p style={{ margin: "0 0 18px", fontSize: "13px", color: "#94a3b8" }}>
          ফিঙ্গারপ্রিন্ট, ফেস লক অথবা পিন দিয়ে আনলক করুন
        </p>

        {bioAvailable && bioEnabled && (
          <button
            type="button"
            onClick={() => void triggerBiometric()}
            style={{
              width: "100%",
              padding: "11px 14px",
              marginBottom: "14px",
              borderRadius: "12px",
              border: "none",
              background: "linear-gradient(180deg, #0ea5e9, #0284c7)",
              color: "#ffffff",
              fontWeight: 600,
              fontSize: "14px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              cursor: "pointer",
            }}
          >
            <Fingerprint size={18} /> ফিঙ্গারপ্রিন্ট / ফেস আনলক
          </button>
        )}

        <input
          type="password"
          inputMode="numeric"
          maxLength={8}
          placeholder="অ্যাপ লক পিন লিখুন"
          value={pinInput}
          onChange={(e) => setPinInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void handlePinUnlock();
          }}
          style={{
            width: "100%",
            padding: "11px 14px",
            borderRadius: "12px",
            border: "1px solid #334155",
            background: "#0b1220",
            color: "#f8fafc",
            fontSize: "15px",
            textAlign: "center",
            letterSpacing: "4px",
            boxSizing: "border-box",
            marginBottom: "10px",
          }}
        />

        {errorMsg && (
          <div style={{ color: "#f87171", fontSize: "12px", marginBottom: "10px" }}>{errorMsg}</div>
        )}

        <button
          type="button"
          onClick={() => void handlePinUnlock()}
          style={{
            width: "100%",
            padding: "10px 14px",
            borderRadius: "12px",
            border: "1px solid #334155",
            background: "#1e293b",
            color: "#f8fafc",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          পিন দিয়ে আনলক করুন
        </button>
      </div>
    </div>
  );
}

export function AppLockSettingsCard() {
  const [enabled, setEnabled] = useState(() => localStorage.getItem(KEY_ENABLED) === "1");
  const [bioOn, setBioOn] = useState(() => localStorage.getItem(KEY_BIO_ENABLED) !== "0");
  const [bioSupported, setBioSupported] = useState(false);
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    void isBiometricSupported().then(setBioSupported);
  }, []);

  const handleSavePinAndEnable = async () => {
    if (pin.trim().length < 4) {
      setMsg("কমপক্ষে ৪ সংখ্যার পিন দিন।");
      return;
    }
    const hashed = await hashLockPin(pin.trim());
    localStorage.setItem(KEY_PIN_HASH, hashed);
    localStorage.setItem(KEY_ENABLED, "1");
    setEnabled(true);
    setPin("");
    setMsg("অ্যাপ লক ও পিন সফলভাবে চালু হয়েছে।");
  };

  const handleDisable = () => {
    localStorage.setItem(KEY_ENABLED, "0");
    setEnabled(false);
    setMsg("অ্যাপ লক বন্ধ করা হয়েছে।");
  };

  const handleToggleBio = async () => {
    const next = !bioOn;
    if (next && isNativeAndroid()) {
      const test = await promptNativeBiometric("বায়োমেট্রিক যাচাই", "ফিঙ্গারপ্রিন্ট বা ফেস লক কনফার্ম করুন");
      if (!test.verified) {
        setMsg(test.error || "বায়োমেট্রিক যাচাই সম্পন্ন হয়নি।");
        return;
      }
    }
    setBioOn(next);
    localStorage.setItem(KEY_BIO_ENABLED, next ? "1" : "0");
    setMsg(next ? "ফিঙ্গারপ্রিন্ট ও ফেস লক চালু হয়েছে।" : "বায়োমেট্রিক লক বন্ধ করা হয়েছে।");
  };

  return (
    <div
      style={{
        margin: "12px",
        padding: "14px 16px",
        borderRadius: "14px",
        background: "rgba(15, 23, 42, 0.92)",
        border: "1px solid rgba(56, 189, 248, 0.25)",
        color: "#f8fafc",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 600, fontSize: "15px" }}>
          <ShieldCheck size={18} color="#38bdf8" />
          অ্যাপ লক (ফিঙ্গারপ্রিন্ট, ফেস লক ও পিন)
        </div>
        <span
          style={{
            fontSize: "11px",
            padding: "2px 8px",
            borderRadius: "999px",
            background: enabled ? "rgba(22,163,74,0.2)" : "rgba(148,163,184,0.2)",
            color: enabled ? "#4ade80" : "#cbd5e1",
          }}
        >
          {enabled ? "চালু" : "বন্ধ"}
        </span>
      </div>

      <p style={{ fontSize: "12px", color: "#94a3b8", margin: "6px 0 12px" }}>
        অ্যাপ ওপেন করার সময় ফোনের ফিঙ্গারপ্রিন্ট, ফেস আনলক অথবা পিন চাইবে।
      </p>

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
        <input
          type="password"
          inputMode="numeric"
          maxLength={8}
          placeholder="নতুন ৪–৮ সংখ্যার পিন"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          style={{
            flex: "1 1 150px",
            padding: "8px 12px",
            borderRadius: "10px",
            border: "1px solid #334155",
            background: "#0b1220",
            color: "#f8fafc",
            fontSize: "13px",
          }}
        />
        <button
          type="button"
          onClick={() => void handleSavePinAndEnable()}
          style={{
            padding: "8px 14px",
            borderRadius: "10px",
            border: "none",
            background: "#0284c7",
            color: "#ffffff",
            fontWeight: 600,
            fontSize: "13px",
            cursor: "pointer",
          }}
        >
          {enabled ? "পিন আপডেট" : "অ্যাপ লক চালু"}
        </button>

        {enabled && (
          <button
            type="button"
            onClick={handleDisable}
            style={{
              padding: "8px 12px",
              borderRadius: "10px",
              border: "1px solid #475569",
              background: "#1e293b",
              color: "#f87171",
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            বন্ধ করুন
          </button>
        )}
      </div>

      <div style={{ marginTop: "10px", display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => void handleToggleBio()}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "7px 12px",
            borderRadius: "999px",
            border: "1px solid #334155",
            background: bioOn ? "rgba(14,165,233,0.22)" : "#1e293b",
            color: bioOn ? "#7dd3fc" : "#cbd5e1",
            fontSize: "12px",
            cursor: "pointer",
          }}
        >
          <Fingerprint size={14} />
          ফিঙ্গারপ্রিন্ট / ফেস লক: {bioOn ? "চালু" : "বন্ধ"}
        </button>
        {!bioSupported && isNativeAndroid() && (
          <span style={{ fontSize: "11px", color: "#fbbf24" }}>
            ফোনের Settings থেকে আগে Fingerprint/Face সেট করুন
          </span>
        )}
      </div>

      {msg && <div style={{ marginTop: "8px", fontSize: "12px", color: "#38bdf8" }}>{msg}</div>}
    </div>
  );
}
