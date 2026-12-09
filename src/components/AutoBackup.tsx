import { useCallback, useEffect, useRef, useState } from "react";
import { FolderSync, Pause, Play } from "lucide-react";
import { api } from "../lib/api";
import type { DrivePageResponse } from "../types";

interface Props {
  enabled: boolean;
  onFiles: (files: File[], folderMap?: Map<File, string | null>) => Promise<void>;
  notify: (message: string, type?: "success" | "error") => void;
}

type DirHandleWithEntries = { readonly name: string; entries(): AsyncIterable<[string, FileSystemHandle]> };

type DirectoryPicker = (options?: { mode: "read" }) => Promise<DirHandleWithEntries>;

export default function AutoBackup({ enabled, onFiles, notify }: Props) {
  const [running, setRunning] = useState(false);
  const [count, setCount] = useState(0);
  const [subfolderCount, setSubfolderCount] = useState(0);
  const [folderName, setFolderName] = useState("");
  const directory = useRef<DirHandleWithEntries | null>(null);
  const seen = useRef(new Map<string, string>());
  const folderIdCache = useRef(new Map<string, string>());
  const scanningRef = useRef(false);

  const ensureCloudFolder = useCallback(
    async (relDirPath: string, name: string, parentId: string | null): Promise<string> => {
      const cached = folderIdCache.current.get(relDirPath);
      if (cached) return cached;

      const qs = new URLSearchParams({ limit: "10" });
      if (parentId) qs.set("folderId", parentId);
      try {
        const page = await api<DrivePageResponse>(`/api/drive/paged?${qs.toString()}`);
        const match = page.folders.find((f) => f.name.toLowerCase() === name.toLowerCase());
        if (match) {
          folderIdCache.current.set(relDirPath, match.id);
          return match.id;
        }
      } catch {
        // Fallback to creating folder
      }

      const res = await api<{ ok: true; id: string }>("/api/folders", {
        method: "POST",
        body: JSON.stringify({ name, parentId, color: "#007AFF", isVault: false }),
      });
      folderIdCache.current.set(relDirPath, res.id);
      setSubfolderCount((v) => v + 1);
      return res.id;
    },
    [],
  );

  const scan = useCallback(async () => {
    if (!directory.current || scanningRef.current) return;
    scanningRef.current = true;

    const pendingFiles: File[] = [];
    const folderMap = new Map<File, string | null>();

    async function walk(handle: DirHandleWithEntries, relPath: string, parentCloudId: string | null) {
      for await (const [name, entry] of handle.entries()) {
        if (name.startsWith(".")) continue;
        const nextPath = relPath ? `${relPath}/${name}` : name;
        if (entry.kind === "file") {
          const file = await (entry as FileSystemFileHandle).getFile();
          const signature = `${file.size}:${file.lastModified}`;
          if (seen.current.get(nextPath) !== signature) {
            seen.current.set(nextPath, signature);
            pendingFiles.push(file);
            folderMap.set(file, parentCloudId);
          }
        } else if (entry.kind === "directory") {
          const cloudSubId = await ensureCloudFolder(nextPath, name, parentCloudId);
          await walk(entry as unknown as DirHandleWithEntries, nextPath, cloudSubId);
        }
      }
    }

    try {
      const rootName = directory.current.name;
      const rootCloudId = await ensureCloudFolder(rootName, rootName, null);
      await walk(directory.current, rootName, rootCloudId);

      if (pendingFiles.length > 0) {
        await onFiles(pendingFiles, folderMap);
        setCount((value) => value + pendingFiles.length);
        notify(`${pendingFiles.length}টি ফাইল সাব-ফোল্ডারসহ ব্যাকআপ হয়েছে`);
      }
    } catch (reason) {
      setRunning(false);
      notify(reason instanceof Error ? reason.message : "Folder sync বন্ধ হয়েছে", "error");
    } finally {
      scanningRef.current = false;
    }
  }, [ensureCloudFolder, notify, onFiles]);

  useEffect(() => {
    if (!running) return;
    void scan();
    const timer = window.setInterval(() => {
      void scan();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [running, scan]);

  async function start() {
    const picker = (window as unknown as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
    if (!picker) {
      notify("এই ব্রাউজারে folder auto-backup নেই। Chrome/Edge বা Windows app ব্যবহার করুন।", "error");
      return;
    }
    try {
      directory.current = await picker({ mode: "read" });
      folderIdCache.current.clear();
      setSubfolderCount(0);
      setFolderName(directory.current.name);
      setRunning(true);
    } catch (reason) {
      if (reason instanceof Error && reason.name !== "AbortError") notify(reason.message, "error");
    }
  }

  return (
    <section className="settings-section">
      <div className="settings-heading">
        <div>
          <span className="section-index">RECURSIVE FOLDER SYNC</span>
          <h3>PC Subfolder Auto-backup</h3>
          <p>নির্বাচিত ফোল্ডার ও ভেতরের সব সাব-ফোল্ডার হুবহু ক্লাউডে সিংক হবে। প্রতি ৩০ সেকেন্ডে নতুন ফাইল যাচাই হয়।</p>
        </div>
        <FolderSync size={25} />
      </div>
      <div className="sync-control">
        <div>
          <strong>{running ? folderName : "কোনো folder নির্বাচন করা হয়নি"}</strong>
          <span>
            {running
              ? `${count}টি ফাইল ও ${subfolderCount}টি নতুন ফোল্ডার সিংক হয়েছে`
              : "শুধু read permission দিয়ে শুরু করুন"}
          </span>
        </div>
        <button
          type="button"
          className={running ? "secondary-button compact" : "primary-button compact"}
          disabled={!enabled}
          onClick={running ? () => setRunning(false) : start}
        >
          {running ? (
            <>
              <Pause size={16} /> বিরতি
            </>
          ) : (
            <>
              <Play size={16} /> Folder নির্বাচন
            </>
          )}
        </button>
      </div>
      {!enabled && <p className="field-help">Auto-backup চালু করতে আগে Telegram সংযোগ করুন।</p>}
    </section>
  );
}
