import { useCallback, useEffect, useRef, useState } from "react";
import { FolderSync, Pause, Play } from "lucide-react";

interface Props {
  enabled: boolean;
  onFiles: (files: File[]) => Promise<void>;
  notify: (message: string, type?: "success" | "error") => void;
}

type DirectoryPicker = (options?: { mode: "read" }) => Promise<FileSystemDirectoryHandle>;

export default function AutoBackup({ enabled, onFiles, notify }: Props) {
  const [running, setRunning] = useState(false);
  const [count, setCount] = useState(0);
  const [folderName, setFolderName] = useState("");
  const directory = useRef<FileSystemDirectoryHandle | null>(null);
  const seen = useRef(new Map<string, string>());

  const scan = useCallback(async () => {
    if (!directory.current) return;
    const pending: File[] = [];
    async function walk(handle: FileSystemDirectoryHandle, prefix = "") {
      for await (const [name, entry] of handle.entries()) {
        const path = `${prefix}${name}`;
        if (entry.kind === "file") {
          const file = await (entry as FileSystemFileHandle).getFile();
          const signature = `${file.size}:${file.lastModified}`;
          if (seen.current.get(path) !== signature) {
            seen.current.set(path, signature);
            pending.push(file);
          }
        } else if (entry.kind === "directory") await walk(entry as FileSystemDirectoryHandle, `${path}/`);
      }
    }
    try {
      await walk(directory.current);
      if (pending.length) {
        await onFiles(pending);
        setCount((value) => value + pending.length);
        notify(`${pending.length}টি ফাইল Saved Messages-এ ব্যাকআপ হয়েছে`);
      }
    } catch (reason) {
      setRunning(false);
      notify(reason instanceof Error ? reason.message : "Folder sync বন্ধ হয়েছে", "error");
    }
  }, [notify, onFiles]);

  useEffect(() => {
    if (!running) return;
    void scan();
    const timer = window.setInterval(() => { void scan(); }, 30000);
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
      setFolderName(directory.current.name);
      setRunning(true);
    } catch (reason) {
      if (reason instanceof Error && reason.name !== "AbortError") notify(reason.message, "error");
    }
  }

  return (
    <section className="settings-section">
      <div className="settings-heading"><div><span className="section-index">LOCAL FOLDER SYNC</span><h3>Folder Auto-backup</h3><p>অ্যাপ খোলা থাকলে প্রতি ৩০ সেকেন্ডে নতুন বা বদলানো ফাইল যাচাই হবে। ব্রাউজার বন্ধ থাকলে background backup হবে না।</p></div><FolderSync size={25} /></div>
      <div className="sync-control"><div><strong>{running ? folderName : "কোনো folder নির্বাচন করা হয়নি"}</strong><span>{running ? `${count}টি ফাইল এই session-এ ব্যাকআপ হয়েছে` : "শুধু read permission দিয়ে শুরু করুন"}</span></div><button type="button" className={running ? "secondary-button compact" : "primary-button compact"} disabled={!enabled} onClick={running ? () => setRunning(false) : start}>{running ? <><Pause size={16} /> বিরতি</> : <><Play size={16} /> Folder নির্বাচন</>}</button></div>
      {!enabled && <p className="field-help">Auto-backup চালু করতে আগে Telegram সংযোগ করুন।</p>}
    </section>
  );
}
