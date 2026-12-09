import { useState } from "react";

export interface ShareLinkModalProps {
  fileId: string;
  fileName: string;
  onClose: () => void;
}

export default function ShareLinkModal({
  fileId,
  fileName,
  onClose,
}: ShareLinkModalProps) {
  const [password, setPassword] = useState("");
  const [expiresHours, setExpiresHours] = useState("24");
  const [loading, setLoading] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreateShare = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileId,
          password: password.trim() || undefined,
          expiresHours: Number(expiresHours) || 24,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error((errData as { error?: string }).error || "শেয়ার লিংক তৈরি করা যায়নি");
      }
      const data = (await res.json()) as { token?: string; url?: string };
      const fullUrl =
        data.url ||
        (data.token ? `${window.location.origin}/api/shares/${data.token}` : "");
      if (!fullUrl) throw new Error("সার্ভার থেকে লিংক পাওয়া যায়নি");
      setShareUrl(fullUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "অজানা সমস্যা হয়েছে");
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "rgba(0,0,0,0.7)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "420px",
          background: "#0f172a",
          color: "#f8fafc",
          borderRadius: "14px",
          padding: "20px",
          border: "1px solid #1e293b",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
          <h3 style={{ margin: 0, fontSize: "16px" }}>শেয়ার লিংক তৈরি করুন</h3>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "transparent", color: "#94a3b8", border: "none", fontSize: "18px", cursor: "pointer" }}
          >
            ✕
          </button>
        </div>

        <div style={{ fontSize: "13px", color: "#cbd5e1", marginBottom: "14px", wordBreak: "break-all" }}>
          ফাইল: <strong>{fileName}</strong>
        </div>

        <label style={{ display: "block", fontSize: "12px", color: "#94a3b8", marginBottom: "6px" }}>
          মেয়াদ (Expiry)
        </label>
        <select
          value={expiresHours}
          onChange={(e) => setExpiresHours(e.target.value)}
          style={{
            width: "100%",
            padding: "9px 10px",
            borderRadius: "8px",
            background: "#1e293b",
            color: "#fff",
            border: "1px solid #334155",
            marginBottom: "12px",
          }}
        >
          <option value="1">১ ঘণ্টা</option>
          <option value="24">২৪ ঘণ্টা (১ দিন)</option>
          <option value="168">৭ দিন</option>
          <option value="720">৩০ দিন</option>
        </select>

        <label style={{ display: "block", fontSize: "12px", color: "#94a3b8", marginBottom: "6px" }}>
          পাসওয়ার্ড (ঐচ্ছিক)
        </label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="পাসওয়ার্ড না চাইলে খালি রাখুন"
          style={{
            width: "100%",
            padding: "9px 10px",
            borderRadius: "8px",
            background: "#1e293b",
            color: "#fff",
            border: "1px solid #334155",
            marginBottom: "14px",
            boxSizing: "border-box",
          }}
        />

        {error && (
          <div style={{ color: "#f87171", fontSize: "12px", marginBottom: "10px" }}>
            {error}
          </div>
        )}

        {shareUrl ? (
          <div style={{ display: "flex", gap: "8px", marginBottom: "10px" }}>
            <input
              type="text"
              readOnly
              value={shareUrl}
              style={{
                flex: 1,
                padding: "8px",
                borderRadius: "8px",
                background: "#1e293b",
                color: "#38bdf8",
                border: "1px solid #334155",
                fontSize: "12px",
              }}
            />
            <button
              type="button"
              onClick={handleCopy}
              style={{
                background: "#16a34a",
                color: "#fff",
                border: "none",
                borderRadius: "8px",
                padding: "8px 12px",
                fontSize: "12px",
                cursor: "pointer",
              }}
            >
              {copied ? "কপিড!" : "কপি"}
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={loading}
            onClick={handleCreateShare}
            style={{
              width: "100%",
              background: "#2563eb",
              color: "#fff",
              border: "none",
              borderRadius: "8px",
              padding: "10px",
              fontSize: "14px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {loading ? "তৈরি হচ্ছে..." : "পাবলিক লিংক তৈরি করুন"}
          </button>
        )}
      </div>
    </div>
  );
}
