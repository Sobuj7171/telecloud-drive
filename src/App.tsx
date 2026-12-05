import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Activity as ActivityIcon, Album as AlbumIcon, ArrowLeft, ChevronRight, Cloud, Download,
  File as FileIcon, FileImage, FileVideo, Folder, FolderPlus, GalleryVerticalEnd,
  HardDrive, ImagePlus, LayoutGrid, List, LoaderCircle, LockKeyhole, LogOut, Menu,
  MoreHorizontal, Plus, Search, Send, Settings, ShieldCheck, Trash2, Upload, Users, X,
} from "lucide-react";
import Login from "./components/Login";
import Modal from "./components/Modal";
const TelegramSettings = lazy(() => import("./components/TelegramSettings"));
import AdminPanel from "./components/AdminPanel";
import AutoBackup from "./components/AutoBackup";
import MediaThumb from "./components/MediaThumb";
import { api, currentUser, getToken, setToken } from "./lib/api";
import { decryptBytes, decryptWithKey, encryptFile, encryptFileWithKey, formatBytes } from "./lib/crypto";
import { clearE2eeKey, e2eeKeySaved, getE2eeKey, hasE2eeKey, setupE2eeKey, unlockE2eeKey } from "./lib/e2ee";
import type { TelegramIdentity } from "./lib/telegram";
import { hasVaultPin, setupVaultPin, verifyVaultPin } from "./lib/vault";
import type { Activity, Album, CloudFile, Folder as FolderType, UploadProgress, User, ViewName } from "./types";

const navItems: { id: ViewName; label: string; icon: typeof HardDrive }[] = [
  { id: "drive", label: "ড্রাইভ", icon: HardDrive },
  { id: "gallery", label: "গ্যালারি", icon: GalleryVerticalEnd },
  { id: "albums", label: "অ্যালবাম", icon: AlbumIcon },
  { id: "vault", label: "প্রাইভেট ভল্ট", icon: LockKeyhole },
  { id: "activity", label: "অ্যাক্টিভিটি", icon: ActivityIcon },
];

const viewTitles: Record<ViewName, string> = {
  drive: "আমার ড্রাইভ", gallery: "গ্যালারি", albums: "ফটো অ্যালবাম", vault: "প্রাইভেট ভল্ট",
  activity: "অ্যাক্টিভিটি", settings: "সেটিংস",
};

function fileIcon(file: CloudFile) {
  if (file.mime_type.startsWith("image/")) return <FileImage size={20} />;
  if (file.mime_type.startsWith("video/")) return <FileVideo size={20} />;
  return <FileIcon size={20} />;
}

function activityText(item: Activity) {
  const names: Record<string, string> = {
    login: "নতুন সেশনে লগইন", telegram_connected: "Telegram সংযুক্ত", file_backed_up: "ফাইল ব্যাকআপ",
    file_deleted: "ফাইল মুছে ফেলা", folder_created: "ফোল্ডার তৈরি", folder_deleted: "ফোল্ডার মুছে ফেলা",
    album_created: "অ্যালবাম তৈরি", album_deleted: "অ্যালবাম মুছে ফেলা", customer_created: "Customer তৈরি",
    customer_access: "Customer access পরিবর্তন",
  };
  return names[item.action] || item.action;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(Boolean(getToken()));
  const [identity, setIdentity] = useState<TelegramIdentity | null>(null);
  const [view, setView] = useState<ViewName>("drive");
  const [folders, setFolders] = useState<FolderType[]>([]);
  const [files, setFiles] = useState<CloudFile[]>([]);
  const [allFiles, setAllFiles] = useState<CloudFile[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [albumPhotos, setAlbumPhotos] = useState<CloudFile[]>([]);
  const [currentFolder, setCurrentFolder] = useState<FolderType | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [listMode, setListMode] = useState<"list" | "grid">("list");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [modal, setModal] = useState<"folder" | "album" | "vault" | "preview" | "album-picker" | "e2ee" | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [vaultInput, setVaultInput] = useState("");
  const [e2eeInput, setE2eeInput] = useState("");
  const [e2eeConfirm, setE2eeConfirm] = useState("");
  const [vaultPin, setVaultPin] = useState("");
  const [previewFile, setPreviewFile] = useState<CloudFile | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [upload, setUpload] = useState<UploadProgress | null>(null);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const notify = useCallback((message: string, type: "success" | "error" = "success") => {
    window.clearTimeout(toastTimer.current);
    setToast({ message, type });
    toastTimer.current = window.setTimeout(() => setToast(null), 4500);
  }, []);

  const refreshDrive = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const vault = view === "vault" ? 1 : 0;
    try {
      const params = new URLSearchParams({ vault: String(vault) });
      if (currentFolder) params.set("folderId", currentFolder.id);
      if (search.trim()) params.set("q", search.trim());
      const [drive, everything] = await Promise.all([
        api<{ folders: FolderType[]; files: CloudFile[] }>(`/api/drive?${params}`),
        api<{ files: CloudFile[] }>(`/api/drive?vault=${vault}&all=1`),
      ]);
      setFolders(drive.folders); setFiles(drive.files); setAllFiles(everything.files);
    } catch (reason) { notify(reason instanceof Error ? reason.message : "ড্রাইভ লোড হয়নি", "error"); }
    finally { setLoading(false); }
  }, [user, view, currentFolder, search, notify]);

  const loadAlbums = useCallback(async () => {
    try {
      const result = await api<{ albums: Album[] }>("/api/albums");
      setAlbums(result.albums);
    } catch (reason) { notify(reason instanceof Error ? reason.message : "অ্যালবাম লোড হয়নি", "error"); }
  }, [notify]);

  useEffect(() => {
    if (!getToken()) { setChecking(false); return; }
    currentUser().then((result) => setUser(result.user)).catch(() => setUser(null)).finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    void import("./lib/telegram").then(async (telegram) => {
      const remote = await telegram.restoreFromServer();
      if (remote) return remote;
      return telegram.restoreTelegram();
    }).then(setIdentity);
  }, [user]);

  useEffect(() => { if (user && (view === "drive" || view === "vault")) void refreshDrive(); }, [user, view, currentFolder, refreshDrive]);
  useEffect(() => { if (user && view === "gallery") { const vault = 0; void api<{ files: CloudFile[] }>(`/api/drive?vault=${vault}&all=1`).then((result) => setAllFiles(result.files)).catch((reason) => notify(reason.message, "error")); } }, [user, view, notify]);
  useEffect(() => { if (user && view === "albums") void loadAlbums(); }, [user, view, loadAlbums]);
  useEffect(() => { if (user && view === "activity") void api<{ activities: Activity[] }>("/api/activity").then((result) => setActivities(result.activities)).catch((reason) => notify(reason.message, "error")); }, [user, view, notify]);

  function selectView(next: ViewName) {
    setMobileMenu(false);
    setSelectedAlbum(null); setCurrentFolder(null); setSearch("");
    if (next === "vault" && !vaultPin) setModal("vault");
    else setView(next);
  }

  async function unlockVault(event: FormEvent) {
    event.preventDefault();
    if (vaultInput.length < 6) { notify("PIN কমপক্ষে ৬ অক্ষর দিন", "error"); return; }
    if (hasVaultPin()) {
      if (!(await verifyVaultPin(vaultInput))) { notify("ভুল Vault PIN", "error"); return; }
    } else await setupVaultPin(vaultInput);
    setVaultPin(vaultInput); setVaultInput(""); setModal(null); setView("vault");
  }

  async function ensureE2eeReady(): Promise<boolean> {
    if (await getE2eeKey()) return true;
    setE2eeInput(""); setE2eeConfirm("");
    setModal("e2ee");
    return false;
  }

  async function submitE2eeKey(event: FormEvent) {
    event.preventDefault();
    if (e2eeInput.length < 8) { notify("Encryption Key কমপক্ষে ৮ অক্ষর দিন", "error"); return; }
    try {
      if (hasE2eeKey()) {
        if (!(await unlockE2eeKey(e2eeInput))) { notify("Encryption Key মিলছে না। Account-এর আসল key দিন।", "error"); return; }
        notify("End-to-end এনক্রিপশন আনলক হয়েছে");
      } else {
        if (e2eeInput !== e2eeConfirm) { notify("দুই key মিলছে না", "error"); return; }
        await setupE2eeKey(e2eeInput);
        notify("End-to-end এনক্রিপশন চালু হয়েছে");
      }
      setE2eeInput(""); setE2eeConfirm(""); setModal(null);
    } catch (reason) { notify(reason instanceof Error ? reason.message : "Encryption Key সেট হয়নি", "error"); }
  }

  async function uploadFiles(input: File[] | FileList) {
    const pending = Array.from(input);
    if (!pending.length) return;
    if (!identity) { notify("আপলোডের আগে Settings থেকে Telegram সংযোগ করুন", "error"); setView("settings"); return; }
    const inVault = view === "vault";
    if (!inVault && !(await ensureE2eeReady())) return;
    for (const original of pending) {
      if (original.size > 2 * 1024 * 1024 * 1024) { notify(`${original.name}: Telegram-এর 2 GB limit অতিক্রম করেছে`, "error"); continue; }
      try {
        setUpload({ name: original.name, percent: 0, state: "encrypting" });
        let payload = original; let encryption: { iv: string; salt: string | null } | null = null;
        if (inVault) {
          if (!vaultPin) throw new Error("Vault PIN session-এ নেই");
          const encrypted = await encryptFile(original, vaultPin);
          payload = encrypted.file; encryption = { iv: encrypted.iv, salt: encrypted.salt };
        } else {
          const key = await getE2eeKey();
          if (!key) throw new Error("Encryption Key আনলক করুন");
          const encrypted = await encryptFileWithKey(original, key);
          payload = encrypted.file; encryption = { iv: encrypted.iv, salt: null };
        }
        const { uploadToSavedMessages } = await import("./lib/telegram");
        const messageId = await uploadToSavedMessages(payload, (percent) => setUpload({ name: original.name, percent, state: "uploading" }), "TeleCloud • encrypted backup");
        setUpload({ name: original.name, percent: 100, state: "saving" });
        await api("/api/files", { method: "POST", body: JSON.stringify({
          name: original.name, mimeType: original.type || "application/octet-stream", sizeBytes: original.size,
          folderId: currentFolder?.id || null, tgMessageId: messageId, isEncrypted: inVault,
          encIv: encryption?.iv, encSalt: encryption?.salt,
        }) });
        setUpload({ name: original.name, percent: 100, state: "done" });
      } catch (reason) {
        setUpload({ name: original.name, percent: 0, state: "error", message: reason instanceof Error ? reason.message : "আপলোড হয়নি" });
        notify(reason instanceof Error ? reason.message : "আপলোড হয়নি", "error");
        break;
      }
    }
    await refreshDrive();
    window.setTimeout(() => setUpload(null), 2500);
  }

  async function createFolder(event: FormEvent) {
    event.preventDefault();
    try {
      await api("/api/folders", { method: "POST", body: JSON.stringify({ name: nameInput, isVault: view === "vault" }) });
      setNameInput(""); setModal(null); notify("ফোল্ডার তৈরি হয়েছে"); await refreshDrive();
    } catch (reason) { notify(reason instanceof Error ? reason.message : "ফোল্ডার তৈরি হয়নি", "error"); }
  }

  async function removeFolder(folder: FolderType) {
    if (!window.confirm(`“${folder.name}” ফোল্ডার মুছবেন? খালি ফোল্ডারই মুছে ফেলা যাবে।`)) return;
    try { await api(`/api/folders?id=${encodeURIComponent(folder.id)}`, { method: "DELETE" }); notify("ফোল্ডার মুছে ফেলা হয়েছে"); await refreshDrive(); }
    catch (reason) { notify(reason instanceof Error ? reason.message : "ফোল্ডার মুছতে সমস্যা হয়েছে", "error"); }
  }

  async function createAlbum(event: FormEvent) {
    event.preventDefault();
    try { await api("/api/albums", { method: "POST", body: JSON.stringify({ name: nameInput }) }); setNameInput(""); setModal(null); notify("অ্যালবাম তৈরি হয়েছে"); await loadAlbums(); }
    catch (reason) { notify(reason instanceof Error ? reason.message : "অ্যালবাম তৈরি হয়নি", "error"); }
  }

  async function openAlbum(album: Album) {
    setSelectedAlbum(album);
    try { const result = await api<{ photos: CloudFile[] }>(`/api/albums?albumId=${album.id}`); setAlbumPhotos(result.photos); }
    catch (reason) { notify(reason instanceof Error ? reason.message : "অ্যালবাম খোলা যায়নি", "error"); }
  }

  async function addToAlbum(file: CloudFile) {
    if (!selectedAlbum) return;
    try { await api("/api/albums/add-photo", { method: "POST", body: JSON.stringify({ albumId: selectedAlbum.id, fileId: file.id }) }); setModal(null); notify("ছবি অ্যালবামে যোগ হয়েছে"); await openAlbum(selectedAlbum); }
    catch (reason) { notify(reason instanceof Error ? reason.message : "ছবি যোগ হয়নি", "error"); }
  }

  async function getFileBlob(file: CloudFile) {
    const { downloadFromSavedMessages } = await import("./lib/telegram");
    let data = await downloadFromSavedMessages(file);
    if (file.is_encrypted) {
      if (!vaultPin || !file.enc_iv || !file.enc_salt) throw new Error("Vault unlock করে আবার চেষ্টা করুন");
      data = await decryptBytes(data, vaultPin, file.enc_iv, file.enc_salt);
    } else if (file.enc_iv) {
      const key = await getE2eeKey();
      if (!key) throw new Error("এই ফাইলটি encrypted। Settings থেকে Encryption Key দিন।");
      data = await decryptWithKey(key, data, file.enc_iv);
    }
    return new Blob([data], { type: file.mime_type || "application/octet-stream" });
  }

  const resolveThumbData = useCallback(async (file: CloudFile) => {
    const { downloadFromSavedMessages } = await import("./lib/telegram");
    let data = await downloadFromSavedMessages(file);
    if (file.enc_iv) {
      if (file.is_encrypted) {
        if (!vaultPin) throw new Error("Vault unlock করুন");
        data = await decryptBytes(data, vaultPin, file.enc_iv, file.enc_salt || "");
      } else {
        const key = await getE2eeKey();
        if (!key) throw new Error("Encryption Key দিন");
        data = await decryptWithKey(key, data, file.enc_iv);
      }
    }
    return data;
  }, [vaultPin]);

  async function openPreview(file: CloudFile) {
    setPreviewFile(file); setModal("preview"); setPreviewLoading(true); setPreviewUrl("");
    try { const url = URL.createObjectURL(await getFileBlob(file)); setPreviewUrl(url); }
    catch (reason) { notify(reason instanceof Error ? reason.message : "Preview খোলা যায়নি", "error"); }
    finally { setPreviewLoading(false); }
  }

  function closeModal() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(""); setPreviewFile(null); setModal(null); setNameInput(""); setVaultInput(""); setE2eeInput(""); setE2eeConfirm("");
  }

  async function downloadFile(file: CloudFile) {
    try {
      const url = URL.createObjectURL(await getFileBlob(file));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = file.name; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      notify("ডাউনলোড শুরু হয়েছে");
    } catch (reason) { notify(reason instanceof Error ? reason.message : "ডাউনলোড হয়নি", "error"); }
  }

  async function removeFile(file: CloudFile) {
    if (!window.confirm(`“${file.name}” TeleCloud ও Telegram Saved Messages থেকে মুছে ফেলবেন?`)) return;
    try {
      const { deleteFromSavedMessages } = await import("./lib/telegram");
      await deleteFromSavedMessages(file.tg_message_id);
      await api(`/api/files?id=${file.id}`, { method: "DELETE" });
      closeModal(); notify("ফাইল মুছে ফেলা হয়েছে"); await refreshDrive();
      if (selectedAlbum) await openAlbum(selectedAlbum);
    } catch (reason) { notify(reason instanceof Error ? reason.message : "ফাইল মোছা যায়নি", "error"); }
  }

  async function logout() {
    try { await api("/api/auth/logout", { method: "POST" }); } catch { /* clear local session anyway */ }
    const { disconnectTelegram } = await import("./lib/telegram");
    await disconnectTelegram();
    clearE2eeKey();
    setToken(""); setUser(null); setIdentity(null); setView("drive");
  }

  if (checking) return <div className="app-loading"><Cloud size={30} /><LoaderCircle className="spin" size={22} /><span>নিরাপদ সেশন যাচাই হচ্ছে</span></div>;
  if (!user) return <Login onLogin={setUser} />;

  const mediaFiles = allFiles.filter((file) => file.mime_type.startsWith("image/") || file.mime_type.startsWith("video/"));
  const usedBytes = allFiles.reduce((total, file) => total + file.size_bytes, 0);
  const currentTitle = selectedAlbum?.name || currentFolder?.name || viewTitles[view];

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenu ? "mobile-open" : ""}`}>
        <div className="sidebar-top"><div className="brand"><img className="brand-logo" src="/telecloud-logo.png" alt="TeleCloud logo" width={36} height={36} /><span>TeleCloud</span></div><button className="icon-button mobile-close" type="button" onClick={() => setMobileMenu(false)} aria-label="মেনু বন্ধ করুন"><X size={20} /></button></div>
        <button type="button" className="primary-button new-upload" onClick={() => fileInput.current?.click()}><Plus size={19} /> নতুন আপলোড</button>
        <nav className="main-nav" aria-label="প্রধান নেভিগেশন">
          <span className="nav-caption">WORKSPACE</span>
          {navItems.map((item) => <button key={item.id} type="button" className={view === item.id ? "active" : ""} onClick={() => selectView(item.id)}><item.icon size={19} /><span>{item.label}</span>{item.id === "vault" && <ShieldCheck className="nav-end" size={15} />}</button>)}
          <span className="nav-caption second">ACCOUNT</span>
          <button type="button" className={view === "settings" ? "active" : ""} onClick={() => selectView("settings")}><Settings size={19} /><span>সেটিংস</span></button>
        </nav>
        <div className="telegram-mini"><span className={`mini-icon ${identity ? "connected" : ""}`}><Send size={18} /></span><div><strong>{identity ? "Saved Messages" : "Telegram সংযোগ নেই"}</strong><span>{identity ? "ব্যাকআপ প্রস্তুত" : "সেটিংস থেকে সংযোগ করুন"}</span></div><span className={`live-dot ${identity ? "" : "offline"}`} /></div>
        <div className="sidebar-profile"><span className="profile-avatar">{user.displayName.charAt(0).toUpperCase()}</span><div><strong>{user.displayName}</strong><span>{user.loginId}</span></div><button className="icon-button" type="button" onClick={logout} aria-label="লগআউট"><LogOut size={18} /></button></div>
      </aside>
      {mobileMenu && <button className="sidebar-scrim" aria-label="মেনু বন্ধ করুন" onClick={() => setMobileMenu(false)} />}

      <main className="workspace">
        <header className="topbar">
          <button className="icon-button menu-button" type="button" onClick={() => setMobileMenu(true)} aria-label="মেনু খুলুন"><Menu size={21} /></button>
          <div className="breadcrumbs"><span>TeleCloud</span><ChevronRight size={14} /><strong>{currentTitle}</strong></div>
          {(view === "drive" || view === "vault") && <form className="search-box" onSubmit={(event) => { event.preventDefault(); void refreshDrive(); }}><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ফাইল খুঁজুন" aria-label="ফাইল খুঁজুন" />{search && <button type="button" onClick={() => setSearch("")} aria-label="সার্চ মুছুন"><X size={15} /></button>}</form>}
          <span className="topbar-role">{user.role === "admin" ? <><Users size={15} /> ADMIN</> : "CUSTOMER"}</span>
        </header>

        <div className="workspace-content">
          <section className="page-heading"><div><span className="section-index">{view === "vault" ? "VAULT • AES-256-GCM" : "END-TO-END ENCRYPTED"}</span><h1>{currentTitle}</h1><p>{view === "drive" ? "প্রতিটি ফাইল আপনার ডিভাইসে encrypt হয়ে Telegram-এ যায়—Telegram শুধু ciphertext দেখতে পায়, আসল ফাইল খোলা যায় শুধু এই অ্যাপে।" : view === "gallery" ? "Saved Messages-এ থাকা ছবি ও ভিডিও—decrypt হয়ে এক নজরে।" : view === "albums" ? "ছবি সাজান নিজের মতো করে।" : view === "vault" ? "Vault PIN-এর অতিরিক্ত লক—AES-256-GCM দিয়ে encrypt হয়ে Telegram-এ যায়।" : view === "activity" ? "আপনার অ্যাকাউন্টের সাম্প্রতিক কাজ।" : "সংযোগ, ব্যাকআপ, এনক্রিপশন ও customer access নিয়ন্ত্রণ করুন।"}</p></div>
            {(view === "drive" || view === "vault") && <div className="heading-actions"><button className="secondary-button" type="button" onClick={() => setModal("folder")}><FolderPlus size={18} /> ফোল্ডার</button><button className="primary-button" type="button" onClick={() => fileInput.current?.click()}><Upload size={18} /> আপলোড</button></div>}
            {view === "albums" && !selectedAlbum && <button className="primary-button" type="button" onClick={() => setModal("album")}><Plus size={18} /> নতুন অ্যালবাম</button>}
            {selectedAlbum && <div className="heading-actions"><button className="secondary-button" type="button" onClick={() => setSelectedAlbum(null)}><ArrowLeft size={17} /> সব অ্যালবাম</button><button className="primary-button" type="button" onClick={() => setModal("album-picker")}><ImagePlus size={17} /> ছবি যোগ</button></div>}
          </section>

          {(view === "drive" || view === "vault") && <>
            <section className="stats-strip" aria-label="ড্রাইভের পরিসংখ্যান"><div><span>মোট ফাইল</span><strong>{allFiles.length.toLocaleString("bn-BD")}</strong><small>{view === "vault" ? "vault items" : "সব encrypted"}</small></div><div><span>ব্যবহৃত স্টোরেজ</span><strong>{formatBytes(usedBytes)}</strong><small>Telegram-এ ciphertext</small></div><div className="storage-status-stat"><span>ব্যাকআপ গন্তব্য</span><strong><Send size={20} /> Saved Messages</strong><small><i className={`live-dot ${identity ? "" : "offline"}`} />{identity ? "সংযুক্ত ও প্রস্তুত" : "Telegram সংযোগ প্রয়োজন"}</small></div></section>
            {upload && <section className={`upload-progress ${upload.state}`}><span className="upload-file-icon">{upload.state === "done" ? <ShieldCheck size={20} /> : <Upload size={20} />}</span><div className="upload-info"><div><strong>{upload.name}</strong><span>{upload.state === "encrypting" ? "Encrypt হচ্ছে" : upload.state === "saving" ? "তথ্য সেভ হচ্ছে" : upload.state === "done" ? "সম্পন্ন" : upload.state === "error" ? upload.message : `${upload.percent}%`}</span></div><div className="progress-track"><span style={{ width: `${upload.percent}%` }} /></div></div></section>}
            {!currentFolder && !search && folders.length > 0 && <section className="content-section"><div className="section-heading"><h2>ফোল্ডার</h2><span>{folders.length}টি</span></div><div className="folder-grid">{folders.map((folder) => <div className="folder-item" key={folder.id}><button type="button" className="folder-open" onClick={() => setCurrentFolder(folder)}><Folder size={26} fill="currentColor" /><span><strong>{folder.name}</strong><small>ফোল্ডার খুলুন</small></span></button><button type="button" className="icon-button" onClick={() => removeFolder(folder)} aria-label={`${folder.name} মুছুন`}><Trash2 size={16} /></button></div>)}</div></section>}
            <section className="content-section files-section"><div className="section-heading"><h2>{search ? `“${search}” এর ফলাফল` : "ফাইল"}</h2><div className="view-toggle"><button type="button" className={listMode === "list" ? "active" : ""} onClick={() => setListMode("list")} aria-label="লিস্ট ভিউ"><List size={17} /></button><button type="button" className={listMode === "grid" ? "active" : ""} onClick={() => setListMode("grid")} aria-label="গ্রিড ভিউ"><LayoutGrid size={17} /></button></div></div>
              {loading ? <div className="loading-rows"><span /><span /><span /></div> : files.length === 0 ? <div className="empty-state"><span><Cloud size={34} /></span><h3>{search ? "কোনো ফাইল মিলেনি" : "এখনো কোনো ফাইল নেই"}</h3><p>{search ? "অন্য নাম দিয়ে খুঁজে দেখুন।" : "প্রথম ফাইলটি আপলোড করলে সেটি আপনার Saved Messages-এ ব্যাকআপ হবে।"}</p>{!search && <button className="secondary-button" type="button" onClick={() => fileInput.current?.click()}><Upload size={17} /> ফাইল নির্বাচন</button>}</div> : listMode === "list" ? <div className="file-table"><div className="file-table-head"><span>নাম</span><span>সাইজ</span><span>তারিখ</span><span>অ্যাকশন</span></div>{files.map((file) => <div className="file-row" key={file.id}><button type="button" className="file-name" onClick={() => openPreview(file)}><span className="file-type">{fileIcon(file)}</span><span><strong>{file.name}</strong><small>{file.is_encrypted ? "Vault • AES-256-GCM" : file.enc_iv ? "E2E encrypted • AES-256-GCM" : file.mime_type}</small></span></button><span>{formatBytes(file.size_bytes)}</span><span>{new Date(file.created_at * 1000).toLocaleDateString("bn-BD")}</span><div className="file-actions"><button type="button" className="icon-button" onClick={() => downloadFile(file)} aria-label={`${file.name} ডাউনলোড`}><Download size={17} /></button><button type="button" className="icon-button" onClick={() => removeFile(file)} aria-label={`${file.name} মুছুন`}><Trash2 size={17} /></button></div></div>)}</div> : <div className="file-grid">{files.map((file) => <div className="file-grid-item" key={file.id}><button type="button" onClick={() => openPreview(file)}><span className="file-type">{fileIcon(file)}</span><strong>{file.name}</strong><small>{formatBytes(file.size_bytes)}</small></button><button type="button" className="icon-button" onClick={() => downloadFile(file)} aria-label={`${file.name} ডাউনলোড`}><Download size={17} /></button></div>)}</div>}
            </section>
          </>}

          {view === "gallery" && <section className="content-section"><div className="section-heading"><h2>সব মিডিয়া</h2><span>{mediaFiles.length}টি</span></div>{mediaFiles.length ? <div className="gallery-grid">{mediaFiles.map((file) => <MediaThumb key={file.id} file={file} onClick={() => openPreview(file)} resolveData={resolveThumbData} />)}</div> : <div className="empty-state"><GalleryVerticalEnd size={36} /><h3>গ্যালারি এখনো খালি</h3><p>Drive থেকে ছবি বা ভিডিও আপলোড করুন।</p><button className="primary-button" type="button" onClick={() => fileInput.current?.click()}><Upload size={17} /> মিডিয়া আপলোড</button></div>}</section>}

          {view === "albums" && (selectedAlbum ? <section className="content-section">{albumPhotos.length ? <div className="gallery-grid">{albumPhotos.map((file) => <MediaThumb key={file.id} file={file} onClick={() => openPreview(file)} resolveData={resolveThumbData} />)}</div> : <div className="empty-state"><ImagePlus size={36} /><h3>অ্যালবামে ছবি নেই</h3><p>গ্যালারির ছবি থেকে এই অ্যালবামে যোগ করুন।</p><button className="primary-button" type="button" onClick={() => setModal("album-picker")}><Plus size={17} /> ছবি যোগ করুন</button></div>}</section> : albums.length ? <div className="album-grid">{albums.map((album) => <button className="album-cover" type="button" key={album.id} onClick={() => openAlbum(album)}><span className="album-art"><AlbumIcon size={35} /></span><strong>{album.name}</strong><small>{new Date(album.created_at * 1000).toLocaleDateString("bn-BD")}</small></button>)}</div> : <div className="empty-state"><AlbumIcon size={36} /><h3>প্রথম অ্যালবাম তৈরি করুন</h3><p>ভ্রমণ, পরিবার বা কাজের ছবি আলাদা করে সাজান।</p><button className="primary-button" type="button" onClick={() => setModal("album")}><Plus size={17} /> অ্যালবাম তৈরি</button></div>)}

          {view === "activity" && <section className="activity-list">{activities.length ? activities.map((item) => <div className="activity-row" key={item.id}><span className="activity-dot" /><div><strong>{activityText(item)}</strong><p>{item.detail}</p></div><time>{new Date(item.created_at * 1000).toLocaleString("bn-BD")}</time></div>) : <div className="empty-state"><ActivityIcon size={35} /><h3>এখনো অ্যাক্টিভিটি নেই</h3></div>}</section>}

          {view === "settings" && <div className="settings-layout"><Suspense fallback={<section className="settings-section"><LoaderCircle className="spin" size={24} /></section>}><TelegramSettings identity={identity} onIdentity={setIdentity} notify={notify} /></Suspense><AutoBackup enabled={Boolean(identity)} onFiles={uploadFiles} notify={notify} /><section className="settings-section"><div className="settings-heading"><div><span className="section-index">END-TO-END ENCRYPTED</span><h3>ফাইল এনক্রিপশন</h3><p>সব আপলোড AES-256-GCM encrypt হয়ে Telegram-এ যায়—Telegram-এ ফাইলের নাম বা content পৌঁছায় না, শুধু ciphertext। Decrypt হয় শুধু এই অ্যাপে। Key এই ডিভাইসে থাকে ও লগআউটে মুছে যায়; নতুন ডিভাইসে একই key দিলে আগের ফাইল খোলা যাবে। Key ভুলে গেলে encrypted ফাইল আর ফেরত পাওয়া যাবে না।</p></div><span className={`connection-check ${e2eeKeySaved() ? "" : "muted"}`}><ShieldCheck size={21} /></span></div><div className="sync-control"><div><strong>{hasE2eeKey() ? (e2eeKeySaved() ? "এনক্রিপশন চালু আছে" : "এই ডিভাইসে key নেই") : "এনক্রিপশন এখনো সেট হয়নি"}</strong><span>{hasE2eeKey() ? (e2eeKeySaved() ? "এই ডিভাইসে key সংরক্ষিত আছে" : "আগের ফাইল খুলতে একই key দিন") : "প্রথম আপলোডের আগে key তৈরি হবে"}</span></div>{hasE2eeKey() && !e2eeKeySaved() && <button className="secondary-button" type="button" onClick={() => { setE2eeInput(""); setE2eeConfirm(""); setModal("e2ee"); }}><LockKeyhole size={17} /> Key দিন</button>}</div></section>{user.role === "admin" && <AdminPanel notify={notify} />}<section className="settings-section session-section"><div><span className="section-index">SESSION</span><h3>{user.displayName}</h3><p>{user.loginId} • {user.role}</p></div><button type="button" className="secondary-button danger-text" onClick={logout}><LogOut size={17} /> সব ডেটা থেকে লগআউট</button></section></div>}
        </div>
      </main>

      <nav className="mobile-nav" aria-label="মোবাইল নেভিগেশন">{navItems.filter((item) => item.id !== "activity").map((item) => <button type="button" key={item.id} className={view === item.id ? "active" : ""} onClick={() => selectView(item.id)}><item.icon size={20} /><span>{item.id === "vault" ? "ভল্ট" : item.label}</span></button>)}<button type="button" className={view === "settings" ? "active" : ""} onClick={() => selectView("settings")}><Settings size={20} /><span>সেটিংস</span></button></nav>
      <input className="visually-hidden" ref={fileInput} type="file" multiple onChange={(event) => { if (event.target.files) void uploadFiles(event.target.files); event.target.value = ""; }} />

      {modal === "folder" && <Modal title="নতুন ফোল্ডার" description="ফাইল গুছিয়ে রাখতে একটি নাম দিন।" onClose={closeModal}><form className="stack-form" onSubmit={createFolder}><label className="field-label" htmlFor="folder-name">ফোল্ডারের নাম</label><input id="folder-name" className="text-input" autoFocus value={nameInput} onChange={(event) => setNameInput(event.target.value)} placeholder="যেমন: ব্যক্তিগত ডকুমেন্ট" required /><button className="primary-button" type="submit"><FolderPlus size={17} /> ফোল্ডার তৈরি</button></form></Modal>}
      {modal === "album" && <Modal title="নতুন অ্যালবাম" description="ছবির একটি নতুন সংগ্রহ তৈরি করুন।" onClose={closeModal}><form className="stack-form" onSubmit={createAlbum}><label className="field-label" htmlFor="album-name">অ্যালবামের নাম</label><input id="album-name" className="text-input" autoFocus value={nameInput} onChange={(event) => setNameInput(event.target.value)} placeholder="যেমন: কক্সবাজার ২০২৬" required /><button className="primary-button" type="submit"><Plus size={17} /> অ্যালবাম তৈরি</button></form></Modal>}
      {modal === "vault" && <Modal title={hasVaultPin() ? "Vault unlock করুন" : "Vault PIN তৈরি করুন"} description={hasVaultPin() ? "এই ডিভাইসে সংরক্ষিত PIN দিন।" : "PIN ভুলে গেলে vault-এর ফাইল ফিরিয়ে আনা যাবে না।"} onClose={closeModal}><form className="stack-form" onSubmit={unlockVault}><label className="field-label" htmlFor="vault-pin">Vault PIN</label><input id="vault-pin" className="text-input" type="password" autoFocus value={vaultInput} onChange={(event) => setVaultInput(event.target.value)} minLength={6} required /><div className="security-note"><ShieldCheck size={18} /><span>Vault-এর ফাইল আপনার PIN দিয়ে AES-256-GCM encrypt হয়; Telegram-এ শুধু ciphertext যায়। PIN Telegram বা Cloudflare-এ পাঠানো হয় না।</span></div><button className="primary-button" type="submit"><LockKeyhole size={17} /> {hasVaultPin() ? "Unlock" : "PIN সেভ ও Vault খুলুন"}</button></form></Modal>}
      {modal === "e2ee" && <Modal title={hasE2eeKey() ? "Encryption Key দিন" : "Encryption Key তৈরি করুন"} description={hasE2eeKey() ? "এই account-এর ফাইলগুলো আগে থেকেই encrypted। একই key দিন।" : "এই key দিয়ে সব আপলোড encrypt হবে। Key ভুলে গেলে ফাইল আর ফেরত পাওয়া যাবে না।"} onClose={closeModal}><form className="stack-form" onSubmit={submitE2eeKey}><label className="field-label" htmlFor="e2ee-key">Encryption Key (কমপক্ষে ৮ অক্ষর)</label><input id="e2ee-key" className="text-input" type="password" autoFocus value={e2eeInput} onChange={(event) => setE2eeInput(event.target.value)} minLength={8} required />{!hasE2eeKey() && <><label className="field-label" htmlFor="e2ee-confirm">Key আবার দিন</label><input id="e2ee-confirm" className="text-input" type="password" value={e2eeConfirm} onChange={(event) => setE2eeConfirm(event.target.value)} minLength={8} required /></>}<div className="security-note"><ShieldCheck size={18} /><span>Key Telegram, Cloudflare বা কোনো সার্ভারে পাঠানো হয় না—শুধু এই ডিভাইসে থাকে। Telegram-এ যায় শুধু ciphertext, ফাইলের নামও নয়।</span></div><button className="primary-button" type="submit"><LockKeyhole size={17} /> {hasE2eeKey() ? "Unlock" : "Key সেভ করুন"}</button></form></Modal>}
      {modal === "preview" && previewFile && <Modal title={previewFile.name} description={`${formatBytes(previewFile.size_bytes)} • ${new Date(previewFile.created_at * 1000).toLocaleString("bn-BD")}`} onClose={closeModal} wide><div className="preview-stage">{previewLoading ? <LoaderCircle className="spin" size={32} /> : previewUrl && previewFile.mime_type.startsWith("image/") ? <img src={previewUrl} alt={previewFile.name} /> : previewUrl && previewFile.mime_type.startsWith("video/") ? <video src={previewUrl} controls autoPlay={false} /> : previewUrl ? <div className="generic-preview"><FileIcon size={48} /><p>এই ফাইলের preview নেই। ডাউনলোড করে খুলুন।</p></div> : <p>ফাইলটি দেখানো যাচ্ছে না।</p>}</div><div className="preview-actions"><button type="button" className="primary-button" onClick={() => downloadFile(previewFile)}><Download size={17} /> ডাউনলোড</button><button type="button" className="secondary-button danger-text" onClick={() => removeFile(previewFile)}><Trash2 size={17} /> মুছে ফেলুন</button></div></Modal>}
      {modal === "album-picker" && selectedAlbum && <Modal title={`“${selectedAlbum.name}” এ ছবি যোগ করুন`} onClose={closeModal} wide><div className="album-picker-grid">{allFiles.filter((file) => file.mime_type.startsWith("image/")).map((file) => <button type="button" key={file.id} onClick={() => addToAlbum(file)}><FileImage size={25} /><span>{file.name}</span><Plus size={17} /></button>)}</div></Modal>}

      {toast && <div className={`toast ${toast.type}`} role="status">{toast.type === "success" ? <ShieldCheck size={19} /> : <MoreHorizontal size={19} />}<span>{toast.message}</span><button type="button" onClick={() => setToast(null)} aria-label="বার্তা বন্ধ করুন"><X size={16} /></button></div>}
    </div>
  );
}
