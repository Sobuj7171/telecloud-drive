import React, { useEffect, useRef, useState } from "react";
import { sha256Hex } from "../lib/mediaThumb";

interface VaultLockViewProps {
  isConfigured: boolean;
  autoLockSec?: number;
  onUnlockSuccess: () => void;
  onSavePin: (pinHash: string, autoLockSec: number) => Promise<void>;
  children: React.ReactNode;
}

export const VaultLockView: React.FC<VaultLockViewProps> = ({
  isConfigured,
  autoLockSec = 60,
  onUnlockSuccess,
  onSavePin,
  children,
}) => {
  const [unlocked, setUnlocked] = useState<boolean>(!isConfigured);
  const [pinInput, setPinInput] = useState<string>("");
  const [lockSec, setLockSec] = useState<number>(autoLockSec);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [busy, setBusy] = useState<boolean>(false);
  const timerRef = useRef<number | null>(null);

  const armAutoLock = () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    if (!isConfigured || !unlocked) return;
    timerRef.current = window.setTimeout(() => {
      setUnlocked(false);
      setPinInput("");
    }, Math.max(15, lockSec) * 1000);
  };

  useEffect(() => {
    setLockSec(autoLockSec);
  }, [autoLockSec]);

  useEffect(() => {
    if (!isConfigured) {
      setUnlocked(true);
      return;
    }
    armAutoLock();

    const onVisibility = () => {
      if (document.hidden && isConfigured) {
        setUnlocked(false);
        setPinInput("");
      }
    };
    const onActivity = () => armAutoLock();

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointerdown", onActivity);
    window.addEventListener("keydown", onActivity);

    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
    };
  }, [isConfigured, unlocked, lockSec]);

  const handleSetupPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim().length < 4) {
      setErrorMsg("অন্তত ৪ ডিজিটের PIN দিন।");
      return;
    }
    setBusy(true);
    setErrorMsg("");
    try {
      const hash = await sha256Hex(pinInput.trim());
      await onSavePin(hash, lockSec);
      setUnlocked(true);
      setPinInput("");
      onUnlockSuccess();
    } catch {
      setErrorMsg("PIN সেভ করতে সমস্যা হয়েছে।");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const hash = await sha256Hex(pinInput.trim());
      const res = await fetch("/api/vault/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin_hash: hash }),
      });
      if (!res.ok) {
        setErrorMsg("ভুল PIN। আবার চেষ্টা করুন।");
        return;
      }
      setUnlocked(true);
      setPinInput("");
      onUnlockSuccess();
    } catch {
      setErrorMsg("ভেরিফাই করতে সমস্যা হয়েছে।");
    } finally {
      setBusy(false);
    }
  };

  if (unlocked) {
    return (
      <div className="vault-unlocked-shell">
        <div className="vault-topbar">
          <span className="vault-pill">🔒 Personal Vault Unlocked</span>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setUnlocked(false);
              setPinInput("");
            }}
          >
            এখনই লক করুন
          </button>
        </div>
        {children}
      </div>
    );
  }

  return (
    <div className="vault-lock-card settings-section">
      <h3>{isConfigured ? "🔒 Personal Vault লক করা আছে" : "🔐 Personal Vault PIN সেট করুন"}</h3>
      <p>
        {isConfigured
          ? "আপনার প্রাইভেট ফাইল ও সিক্রেট নোট দেখতে PIN দিন।"
          : "ভল্ট সুরক্ষিত রাখতে একটি ৪–৮ ডিজিটের PIN এবং অটো-লক সময় সেট করুন।"}
      </p>
      <form onSubmit={isConfigured ? handleVerifyPin : handleSetupPin} className="vault-pin-form">
        <input
          type="password"
          inputMode="numeric"
          maxLength={8}
          className="text-input"
          placeholder="PIN লিখুন (যেমন: 1234)"
          value={pinInput}
          onChange={(e) => setPinInput(e.target.value)}
        />
        {!isConfigured && (
          <select
            className="text-input"
            value={lockSec}
            onChange={(e) => setLockSec(Number(e.target.value))}
          >
            <option value={30}>৩০ সেকেন্ড পর অটো-লক</option>
            <option value={60}>১ মিনিট পর অটো-লক</option>
            <option value={300}>৫ মিনিট পর অটো-লক</option>
          </select>
        )}
        {errorMsg && <div className="vault-error">{errorMsg}</div>}
        <button type="submit" className="primary-button" disabled={busy}>
          {busy ? "অপেক্ষা করুন..." : isConfigured ? "আনলক করুন" : "PIN সেভ করুন"}
        </button>
      </form>
    </div>
  );
};
