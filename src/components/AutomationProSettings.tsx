import { useEffect, useState } from "react";
import {
  clearAllOfflineFiles,
  isAutoBackupEnabled,
  isWifiOnlyBackup,
  listOfflineFiles,
  removeOfflineFile,
  setAutoBackupEnabled,
  setWifiOnlyBackup,
  type OfflineFileEntry,
} from "../lib/offlineCache";

export default function AutomationProSettings() {
  const [autoBackup, setAutoBackup] = useState(() => isAutoBackupEnabled());
  const [wifiOnly, setWifiOnly] = useState(() => isWifiOnlyBackup());
  const [offlineFiles, setOfflineFiles] = useState<OfflineFileEntry[]>([]);
  const [copied, setCopied] = useState(false);

  const webhookUrl = `${window.location.origin}/api/telegram/webhook`;

  const loadOffline = async () => {
    const list = await listOfflineFiles();
    setOfflineFiles(list);
  };

  useEffect(() => {
    void loadOffline();
  }, []);

  const handleCopyWebhook = async () => {
    await navigator.clipboard.writeText(webhookUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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
      <h3 style={{ margin: "0 0 12px 0", fontSize: "15px" }}>অটোমেশন ও অফলাইন প্রো</h3>

      {/* 1. Wi-Fi Auto Backup */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
        <span style={{ fontSize: "13px" }}>অটো-ব্যাকআপ চালু রাখুন</span>
        <button
          type="button"
          onClick={() => {
            const next = !autoBackup;
            setAutoBackup(next);
            setAutoBackupEnabled(next);
          }}
          style={{
            background: autoBackup ? "#16a34a" : "#334155",
            color: "#fff",
            border: "none",
            borderRadius: "999px",
            padding: "5px 12px",
            fontSize: "12px",
            cursor: "pointer",
          }}
        >
          {autoBackup ? "চালু" : "বন্ধ"}
        </button>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
        <span style={{ fontSize: "13px" }}>শুধু Wi-Fi-তে ব্যাকআপ হবে</span>
        <button
          type="button"
          onClick={() => {
            const next = !wifiOnly;
            setWifiOnly(next);
            setWifiOnlyBackup(next);
          }}
          style={{
            background: wifiOnly ? "#2563eb" : "#334155",
            color: "#fff",
            border: "none",
            borderRadius: "999px",
            padding: "5px 12px",
            fontSize: "12px",
            cursor: "pointer",
          }}
        >
          {wifiOnly ? "হ্যাঁ (Wi-Fi)" : "সব নেটওয়ার্ক"}
        </button>
      </div>

      {/* 2. Telegram Bot Direct Upload Webhook */}
      <div style={{ marginBottom: "14px", paddingTop: "10px", borderTop: "1px solid #1e293b" }}>
        <div style={{ fontSize: "12px", color: "#94a3b8", marginBottom: "6px" }}>
          টেলিগ্রাম বট সরাসরি আপলোড (Webhook URL)
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <input
            type="text"
            readOnly
            value={webhookUrl}
            style={{
              flex: 1,
              padding: "7px 9px",
              borderRadius: "8px",
              background: "#1e293b",
              color: "#38bdf8",
              border: "1px solid #334155",
              fontSize: "12px",
            }}
          />
          <button
            type="button"
            onClick={handleCopyWebhook}
            style={{
              background: "#2563eb",
              color: "#fff",
              border: "none",
              borderRadius: "8px",
              padding: "7px 12px",
              fontSize: "12px",
              cursor: "pointer",
            }}
          >
            {copied ? "কপিড!" : "কপি"}
          </button>
        </div>
      </div>

      {/* 3. Offline Cache Manager */}
      <div style={{ paddingTop: "10px", borderTop: "1px solid #1e293b" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
          <span style={{ fontSize: "13px", fontWeight: 600 }}>
            অফলাইন ফাইল ({offlineFiles.length}টি)
          </span>
          {offlineFiles.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                await clearAllOfflineFiles();
                await loadOffline();
              }}
              style={{
                background: "#dc2626",
                color: "#fff",
                border: "none",
                borderRadius: "6px",
                padding: "4px 8px",
                fontSize: "11px",
                cursor: "pointer",
              }}
            >
              সব মুছুন
            </button>
          )}
        </div>

        {offlineFiles.length === 0 ? (
          <div style={{ fontSize: "12px", color: "#94a3b8" }}>কোনো ফাইল অফলাইনে সেভ করা নেই।</div>
        ) : (
          offlineFiles.map((item) => (
            <div
              key={item.url}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                background: "#1e293b",
                padding: "7px 10px",
                borderRadius: "8px",
                marginBottom: "6px",
                fontSize: "12px",
              }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "75%" }}>
                {item.name}
              </span>
              <button
                type="button"
                onClick={async () => {
                  await removeOfflineFile(item.url);
                  await loadOffline();
                }}
                style={{
                  background: "transparent",
                  color: "#f87171",
                  border: "none",
                  cursor: "pointer",
                  fontSize: "12px",
                }}
              >
                মুছুন
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
