import { useEffect } from "react";
import {
  CheckCircle2,
  Download,
  FolderInput,
  LockKeyhole,
  Pencil,
  Share2,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { CloudFile } from "../types";

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** idx).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function UploadedBadge({ synced }: { synced: boolean }) {
  if (!synced) return null;
  return (
    <span
      title="Telegram ক্লাউডে ব্যাকআপ সম্পন্ন"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "4px",
        padding: "2px 7px",
        borderRadius: "999px",
        fontSize: "10px",
        fontWeight: 600,
        background: "rgba(22, 163, 74, 0.16)",
        color: "#16a34a",
      }}
    >
      <CheckCircle2 size={12} />
      ব্যাকআপড
    </span>
  );
}

interface FileActionSheetProps {
  file: CloudFile | null;
  onClose: () => void;
  onDownload: (file: CloudFile) => void;
  onShare: (file: CloudFile) => void;
  onToggleFavorite: (file: CloudFile) => void;
  onMoveFolder: (file: CloudFile) => void;
  onMoveToVault: (file: CloudFile) => void;
  onRename: (file: CloudFile) => void;
  onDelete: (file: CloudFile) => void;
}

export default function FileActionSheet({
  file,
  onClose,
  onDownload,
  onShare,
  onToggleFavorite,
  onMoveFolder,
  onMoveToVault,
  onRename,
  onDelete,
}: FileActionSheetProps) {
  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [file, onClose]);

  if (!file) return null;

  const isVaultFile = file.is_encrypted === 1;
  const isStarred = Boolean(file.is_favorite);

  const run = (fn: (target: CloudFile) => void) => {
    onClose();
    fn(file);
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="modal-panel" role="dialog" aria-modal="true" aria-label="ফাইল অ্যাকশন মেনু">
        <header className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: "16px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {file.name}
            </h2>
            <p style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "4px" }}>
              <span>{formatFileSize(file.size_bytes)}</span>
              <UploadedBadge synced={file.tg_message_id > 0} />
            </p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="বন্ধ করুন">
            <X size={19} />
          </button>
        </header>

        <div className="modal-body" style={{ display: "grid", gap: "8px", paddingTop: "14px" }}>
          <button type="button" className="secondary-button" style={{ justifyContent: "flex-start" }} onClick={() => run(onDownload)}>
            <Download size={17} /> ডাউনলোড করুন
          </button>

          {!isVaultFile && (
            <button type="button" className="secondary-button" style={{ justifyContent: "flex-start" }} onClick={() => run(onShare)}>
              <Share2 size={17} /> ওয়ান-ক্লিক শেয়ার লিংক
            </button>
          )}

          <button type="button" className="secondary-button" style={{ justifyContent: "flex-start" }} onClick={() => run(onToggleFavorite)}>
            <Star size={17} /> {isStarred ? "ফেভারিট থেকে সরান" : "ফেভারিটে যোগ করুন"}
          </button>

          <button type="button" className="secondary-button" style={{ justifyContent: "flex-start" }} onClick={() => run(onMoveFolder)}>
            <FolderInput size={17} /> ফোল্ডারে সরান
          </button>

          {!isVaultFile && (
            <button type="button" className="secondary-button" style={{ justifyContent: "flex-start" }} onClick={() => run(onMoveToVault)}>
              <LockKeyhole size={17} /> প্রাইভেট ভল্টে সরান (E2EE)
            </button>
          )}

          <button type="button" className="secondary-button" style={{ justifyContent: "flex-start" }} onClick={() => run(onRename)}>
            <Pencil size={17} /> নাম পরিবর্তন করুন
          </button>

          <button type="button" className="secondary-button danger-text" style={{ justifyContent: "flex-start" }} onClick={() => run(onDelete)}>
            <Trash2 size={17} /> ট্র্যাশে পাঠান
          </button>
        </div>
      </section>
    </div>
  );
}
