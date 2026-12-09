import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import * as XLSX from "xlsx";
import {
  Activity as ActivityIcon, Album as AlbumIcon, ArrowLeft, ChevronLeft, ChevronRight, Cloud, Download,
  File as FileIcon, FileAudio, FileImage, FileText, FileVideo, Folder, FolderPlus, GalleryVerticalEnd,
  HardDrive, ImagePlus, LayoutGrid, List, LoaderCircle, LockKeyhole, LogOut, Menu,
  MoreHorizontal, Plus, Search, Send, Settings, ShieldCheck, Trash2, Upload, Users, X,
  Star, RotateCcw, KeyRound, Pencil, FolderInput, Film,
} from "lucide-react";
import Login from "./components/Login";
import VaultProSettings from "./components/VaultProSettings";
import AutomationProSettings from "./components/AutomationProSettings";
import { filterFilesByCategory, findDuplicateFiles, type SmartFilterType } from "./lib/drivePro";
import ShareLinkModal from "./components/ShareLinkModal";
import { AppLockGate, AppLockSettingsCard } from "./components/AppLockGate";
import GalleryAutoSync from "./components/GalleryAutoSync";
import FileActionSheet, { UploadedBadge } from "./components/FileActionSheet";
import { fetchDrivePage } from "./lib/drivePagination";
import CinemaProPlayer from "./components/CinemaProPlayer";
import { getSavedView, usePersistentNavigation, usePullToRefresh } from "./hooks/useMobileUX";
import Modal from "./components/Modal";
const TelegramSettings = lazy(() => import("./components/TelegramSettings"));
import AdminPanel from "./components/AdminPanel";
import AutoBackup from "./components/AutoBackup";
import MediaThumb from "./components/MediaThumb";
import { api, currentUser, getToken, setToken } from "./lib/api";
import { decryptBytes, decryptWithKey, encryptFile, encryptFileWithKey, formatBytes } from "./lib/crypto";
import { clearE2eeKey, e2eeKeySaved, getE2eeKey, hasE2eeKey, setupE2eeKey, unlockE2eeKey, saveRemoteE2ee, resetRemoteE2ee, syncE2eeFromServer } from "./lib/e2ee";
import type { TelegramIdentity } from "./lib/telegram";
import { hasVaultPin, setupVaultPin, verifyVaultPin } from "./lib/vault";
import type { Activity, Album, CloudFile, DriveStats, Folder as FolderType, UploadProgress, User, ViewName } from "./types";

const navItems: { id: ViewName; label: string; icon: typeof HardDrive }[] = [
  { id: "drive", label: "ড্রাইভ", icon: HardDrive },
  { id: "gallery", label: "গ্যালারি", icon: GalleryVerticalEnd },
  { id: "albums", label: "অ্যালবাম", icon: AlbumIcon },
  { id: "vault", label: "প্রাইভেট ভল্ট", icon: LockKeyhole },
  { id: "cinema", label: "সিনেমা", icon: Film },
  { id: "favorites", label: "ফেভারিট", icon: Star },
  { id: "trash", label: "ট্র্যাশ", icon: Trash2 },
  { id: "activity", label: "অ্যাক্টিভিটি", icon: ActivityIcon },
];

const viewTitles: Record<ViewName, string> = {
  drive: "আমার ড্রাইভ", gallery: "গ্যালারি", albums: "ফটো অ্যালবাম", vault: "প্রাইভেট ভল্ট", cinema: "সিনেমা",
  favorites: "ফেভারিট ফাইল", trash: "ট্র্যাশ",
  activity: "অ্যাক্টিভিটি", settings: "সেটিংস",
};

function isSpreadsheetFile(file: CloudFile) {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith(".xlsx") ||
    lower.endsWith(".xls") ||
    lower.endsWith(".csv") ||
    file.mime_type.includes("spreadsheetml") ||
    file.mime_type.includes("ms-excel") ||
    file.mime_type === "text/csv"
  );
}

function isPdfFile(file: CloudFile) {
  return file.name.toLowerCase().endsWith(".pdf") || file.mime_type === "application/pdf";
}

function isAudioFile(file: CloudFile) {
  const lower = file.name.toLowerCase();
  return (
    file.mime_type.startsWith("audio/") ||
    lower.endsWith(".mp3") ||
    lower.endsWith(".wav") ||
    lower.endsWith(".ogg") ||
    lower.endsWith(".m4a") ||
    lower.endsWith(".aac")
  );
}

function isTextFile(file: CloudFile) {
  const lower = file.name.toLowerCase();
  if (file.mime_type.startsWith("text/") || file.mime_type === "application/json") return true;
  return [".txt", ".md", ".json", ".log", ".yml", ".yaml", ".xml", ".sql", ".ts", ".tsx", ".js", ".jsx", ".css", ".html", ".sh", ".ps1"].some(
    (ext) => lower.endsWith(ext),
  );
}

function fileIcon(file: CloudFile) {
  if (file.mime_type.startsWith("image/")) return <FileImage size={20} />;
  if (file.mime_type.startsWith("video/")) return <FileVideo size={20} />;
  if (isAudioFile(file)) return <FileAudio size={20} />;
  if (isPdfFile(file) || isTextFile(file) || isSpreadsheetFile(file)) return <FileText size={20} />;
  return <FileIcon size={20} />;
}

function activityText(item: Activity) {
  const names: Record<string, string> = {
    login: "নতুন সেশনে লগইন",
    telegram_connected: "Telegram সংযুক্ত",
    file_backed_up: "ফাইল ব্যাকআপ",
    file_updated: "ফাইল আপডেট",
    file_trashed: "ফাইল ট্র্যাশে পাঠানো",
    file_restored: "ফাইল রিস্টোর",
    trash_purged: "ট্র্যাশ থেকে স্থায়ীভাবে মুছে ফেলা",
    file_deleted: "ফাইল মুছে ফেলা",
    folder_created: "ফোল্ডার তৈরি",
    folder_deleted: "ফোল্ডার মুছে ফেলা",
    album_created: "অ্যালবাম তৈরি",
    album_deleted: "অ্যালবাম মুছে ফেলা",
    customer_created: "Customer তৈরি",
    customer_access: "Customer access পরিবর্তন",
    password_changed: "পাসওয়ার্ড পরিবর্তন",
    password_reset: "পাসওয়ার্ড রিসেট",
  };
  return names[item.action] || item.action;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(Boolean(getToken()));
  const [identity, setIdentity] = useState<TelegramIdentity | null>(null);
  const ALL_VIEWS = ["drive", "gallery", "albums", "vault", "cinema", "favorites", "trash", "activity", "settings"] as const;
  const [view, setView] = useState<ViewName>(() => getSavedView("drive", ALL_VIEWS as unknown as ViewName[]));
  const [cinemaPlayer, setCinemaPlayer] = useState<{ id: string; title: string; url: string } | null>(null);
  const [smartFilter, setSmartFilter] = useState<SmartFilterType>("all");
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [shareTarget, setShareTarget] = useState<{ id: string; name: string } | null>(null);
  const [actionFile, setActionFile] = useState<(typeof files)[number] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMoreFiles, setHasMoreFiles] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const handleLoadMoreFiles = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchDrivePage({
        vault: view === "vault",
        trash: view === "trash",
        favorites: view === "favorites",
        all: view === "gallery",
        cursor: nextCursor,
        limit: 60,
      });
      setNextCursor(page.nextCursor);
      setHasMoreFiles(page.hasMore);
      if (page.files.length > 0) {
        setFiles((prev) => {
          const existing = new Set(prev.map((item) => item.id));
          const fresh = page.files.filter((item) => !existing.has(item.id));
          return [...prev, ...fresh];
        });
      }
    } finally {
      setLoadingMore(false);
    }
  };
  usePersistentNavigation(view, setView, "drive", ALL_VIEWS as unknown as ViewName[]);
  usePullToRefresh(() => refreshDrive());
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
  const [modal, setModal] = useState<"folder" | "album" | "vault" | "preview" | "album-picker" | "e2ee" | "e2ee-change" | "e2ee-forgot" | "rename" | "move" | "password" | null>(null);
  const [stats, setStats] = useState<DriveStats | null>(null);
  const [fileTarget, setFileTarget] = useState<CloudFile | null>(null);
  const [moveFolderId, setMoveFolderId] = useState("");
  const [e2eeCurrent, setE2eeCurrent] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwNew, setPwNew] = useState("");
  const [pwConfirm, setPwConfirm] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [vaultInput, setVaultInput] = useState("");
  const [e2eeInput, setE2eeInput] = useState("");
  const [e2eeConfirm, setE2eeConfirm] = useState("");
  const [vaultPin, setVaultPin] = useState("");
  const [previewFile, setPreviewFile] = useState<CloudFile | null>(null);
  const [previewList, setPreviewList] = useState<CloudFile[]>([]);
  const [previewUrl, setPreviewUrl] = useState("");
  const [textPreview, setTextPreview] = useState("");
  const [sheetHtml, setSheetHtml] = useState("");
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState("");
  const [previewBuffer, setPreviewBuffer] = useState<ArrayBuffer | null>(null);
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
      if (view === "trash") params.set("trash", "1");
      if (view === "favorites") params.set("favorites", "1");
      if (currentFolder && (view === "drive" || view === "vault")) params.set("folderId", currentFolder.id);
      if (search.trim() && (view === "drive" || view === "vault")) params.set("q", search.trim());
      const [drive, everything, statsResult] = await Promise.all([
        api<{ folders: FolderType[]; files: CloudFile[] }>(`/api/drive?${params}`),
        api<{ files: CloudFile[] }>(`/api/drive?vault=${vault}&all=1`),
        api<{ stats: DriveStats }>("/api/stats").catch(() => null),
      ]);
      setFolders(drive.folders);
      setFiles(drive.files);
      setAllFiles(everything.files);
      if (statsResult) setStats(statsResult.stats);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "ড্রাইভ লোড হয়নি", "error");
    } finally {
      setLoading(false);
    }
  }, [user, view, currentFolder, search, notify]);

  const loadAlbums = useCallback(async () => {
    try {
      const result = await api<{ albums: Album[] }>("/api/albums");
      setAlbums(result.albums);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "অ্যালবাম লোড হয়নি", "error");
    }
  }, [notify]);

  useEffect(() => {
    if (!getToken()) { setChecking(false); return; }
    currentUser().then((result) => setUser(result.user)).catch(() => setUser(null)).finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    void syncE2eeFromServer();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    void import("./lib/telegram").then(async (telegram) => {
      const remote = await telegram.restoreFromServer();
      if (remote) return remote;
      return telegram.restoreTelegram();
    }).then(setIdentity);
  }, [user]);

  useEffect(() => {
    if (user && ["drive", "vault", "favorites", "trash"].includes(view)) void refreshDrive();
  }, [user, view, currentFolder, refreshDrive]);

  useEffect(() => {
    if (user && view === "gallery") {
      void api<{ files: CloudFile[] }>("/api/drive?vault=0&all=1")
        .then((result) => setAllFiles(result.files))
        .catch((reason) => notify(reason.message, "error"));
    }
  }, [user, view, notify]);

  useEffect(() => {
    if (user && view === "albums") void loadAlbums();
  }, [user, view, loadAlbums]);

  useEffect(() => {
    if (user && view === "activity") {
      void api<{ activities: Activity[] }>("/api/activity")
        .then((result) => setActivities(result.activities))
        .catch((reason) => notify(reason.message, "error"));
    }
  }, [user, view, notify]);

  function selectView(next: ViewName) {
    setMobileMenu(false);
    setSelectedAlbum(null);
    setCurrentFolder(null);
    setSearch("");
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
        await saveRemoteE2ee(e2eeInput, e2eeInput);
        notify("End-to-end এনক্রিপশন আনলক হয়েছে");
      } else {
        if (e2eeInput !== e2eeConfirm) { notify("দুই key মিলছে না", "error"); return; }
        await setupE2eeKey(e2eeInput);
        await saveRemoteE2ee(e2eeInput);
        notify("End-to-end এনক্রিপশন চালু হয়েছে—key আপনার account-এ সংরক্ষিত, সব ডিভাইসে auto-unlock হবে");
      }
      setE2eeInput(""); setE2eeConfirm(""); setModal(null);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Encryption Key সেট হয়নি", "error");
    }
  }

  async function uploadFiles(input: File[] | FileList) {
    const pending = Array.from(input);
    if (!pending.length) return;
    if (!identity) { notify("আপলোডের আগে Settings থেকে Telegram সংযোগ করুন", "error"); setView("settings"); return; }
    const inVault = view === "vault";
    if (!inVault && !(await ensureE2eeReady())) return;
    for (const original of pending) {
      if (original.size > 2 * 1024 * 1024 * 1024) {
        notify(`${original.name}: Telegram-এর 2 GB limit অতিক্রম করেছে`, "error");
        continue;
      }
      try {
        setUpload({ name: original.name, percent: 0, state: "encrypting" });
        let payload = original;
        let encryption: { iv: string; salt: string | null } | null = null;
        if (inVault) {
          if (!vaultPin) throw new Error("Vault PIN session-এ নেই");
          const encrypted = await encryptFile(original, vaultPin);
          payload = encrypted.file;
          encryption = { iv: encrypted.iv, salt: encrypted.salt };
        } else {
          const key = await getE2eeKey();
          if (!key) throw new Error("Encryption Key আনলক করুন");
          const encrypted = await encryptFileWithKey(original, key);
          payload = encrypted.file;
          encryption = { iv: encrypted.iv, salt: null };
        }
        const { uploadToSavedMessages } = await import("./lib/telegram");
        const messageId = await uploadToSavedMessages(
          payload,
          (percent) => setUpload({ name: original.name, percent, state: "uploading" }),
          "TeleCloud • encrypted backup",
        );
        setUpload({ name: original.name, percent: 100, state: "saving" });
        await api("/api/files", {
          method: "POST",
          body: JSON.stringify({
            name: original.name,
            mimeType: original.type || "application/octet-stream",
            sizeBytes: original.size,
            folderId: currentFolder?.id || null,
            tgMessageId: messageId,
            isEncrypted: inVault,
            encIv: encryption?.iv,
            encSalt: encryption?.salt,
          }),
        });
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
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "ফোল্ডার তৈরি হয়নি", "error");
    }
  }

  async function removeFolder(folder: FolderType) {
    if (!window.confirm(`“${folder.name}” ফোল্ডার মুছবেন? খালি ফোল্ডারই মুছে ফেলা যাবে।`)) return;
    try {
      await api(`/api/folders?id=${encodeURIComponent(folder.id)}`, { method: "DELETE" });
      notify("ফোল্ডার মুছে ফেলা হয়েছে"); await refreshDrive();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "ফোল্ডার মুছতে সমস্যা হয়েছে", "error");
    }
  }

  async function createAlbum(event: FormEvent) {
    event.preventDefault();
    try {
      await api("/api/albums", { method: "POST", body: JSON.stringify({ name: nameInput }) });
      setNameInput(""); setModal(null); notify("অ্যালবাম তৈরি হয়েছে"); await loadAlbums();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "অ্যালবাম তৈরি হয়নি", "error");
    }
  }

  async function openAlbum(album: Album) {
    setSelectedAlbum(album);
    try {
      const result = await api<{ photos: CloudFile[] }>(`/api/albums?albumId=${album.id}`);
      setAlbumPhotos(result.photos);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "অ্যালবাম খোলা যায়নি", "error");
    }
  }

  async function addToAlbum(file: CloudFile) {
    if (!selectedAlbum) return;
    try {
      await api("/api/albums/add-photo", { method: "POST", body: JSON.stringify({ albumId: selectedAlbum.id, fileId: file.id }) });
      setModal(null); notify("ছবি অ্যালবামে যোগ হয়েছে"); await openAlbum(selectedAlbum);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "ছবি যোগ হয়নি", "error");
    }
  }

  async function getFileBytes(file: CloudFile): Promise<ArrayBuffer> {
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
    return data;
  }

  async function getFileBlob(file: CloudFile) {
    const data = await getFileBytes(file);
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

  function renderSheetFromBuffer(buffer: ArrayBuffer, sheetName?: string) {
    const workbook = XLSX.read(buffer, { type: "array" });
    const names = workbook.SheetNames || [];
    const targetName = sheetName && names.includes(sheetName) ? sheetName : names[0];
    if (!targetName) {
      setSheetNames([]);
      setActiveSheet("");
      setSheetHtml("");
      return;
    }
    const sheet = workbook.Sheets[targetName];
    const html = XLSX.utils.sheet_to_html(sheet, { id: "xlsx-preview-table" });
    setSheetNames(names);
    setActiveSheet(targetName);
    setSheetHtml(html);
  }

  async function openPreview(file: CloudFile, list?: CloudFile[]) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewFile(file);
    if (list) setPreviewList(list);
    setModal("preview");
    setPreviewLoading(true);
    setPreviewUrl("");
    setTextPreview("");
    setSheetHtml("");
    setSheetNames([]);
    setActiveSheet("");
    setPreviewBuffer(null);
    try {
      const buffer = await getFileBytes(file);
      if (isSpreadsheetFile(file)) {
        setPreviewBuffer(buffer);
        renderSheetFromBuffer(buffer);
      } else if (isTextFile(file)) {
        const decoded = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
        setTextPreview(decoded.slice(0, 200000));
      } else if (isPdfFile(file)) {
        const url = URL.createObjectURL(new Blob([buffer], { type: "application/pdf" }));
        setPreviewUrl(url);
      } else {
        const url = URL.createObjectURL(new Blob([buffer], { type: file.mime_type || "application/octet-stream" }));
        setPreviewUrl(url);
      }
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Preview খোলা যায়নি", "error");
    } finally {
      setPreviewLoading(false);
    }
  }

  const imageSlides = previewList.filter((item) => item.mime_type.startsWith("image/"));
  const currentSlideIndex = previewFile ? imageSlides.findIndex((item) => item.id === previewFile.id) : -1;

  function stepSlide(delta: number) {
    if (currentSlideIndex < 0 || imageSlides.length < 2) return;
    const nextIndex = (currentSlideIndex + delta + imageSlides.length) % imageSlides.length;
    void openPreview(imageSlides[nextIndex], previewList);
  }

  function closeModal() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
    setPreviewFile(null);
    setPreviewList([]);
    setTextPreview("");
    setSheetHtml("");
    setSheetNames([]);
    setActiveSheet("");
    setPreviewBuffer(null);
    setModal(null);
    setNameInput(""); setVaultInput(""); setE2eeInput(""); setE2eeConfirm("");
    setFileTarget(null); setMoveFolderId("");
  }

  async function downloadFile(file: CloudFile) {
    try {
      const url = URL.createObjectURL(await getFileBlob(file));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = file.name; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      notify("ডাউনলোড শুরু হয়েছে");
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "ডাউনলোড হয়নি", "error");
    }
  }

  async function removeFile(file: CloudFile) {
    if (view === "trash") { await deletePermanent(file); return; }
    if (!window.confirm(`“${file.name}” Trash-এ পাঠাবেন? Trash থেকে restore বা permanently delete করতে পারবেন।`)) return;
    try {
      await api(`/api/files?id=${file.id}`, { method: "DELETE" });
      closeModal(); notify("ফাইল Trash-এ গেছে"); await refreshDrive();
      if (selectedAlbum) await openAlbum(selectedAlbum);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "ফাইল Trash-এ যায়নি", "error");
    }
  }

  async function deletePermanent(file: CloudFile) {
    if (!window.confirm(`“${file.name}” permanently মুছে ফেলবেন? Telegram Saved Messages থেকেও মুছে যাবে—এটা আর ফেরত পাওয়া যাবে না।`)) return;
    try {
      const { deleteFromSavedMessages } = await import("./lib/telegram");
      await deleteFromSavedMessages(file.tg_message_id).catch(() => undefined);
      await api(`/api/files?id=${file.id}&permanent=1`, { method: "DELETE" });
      closeModal(); notify("ফাইল permanently মুছে ফেলা হয়েছে"); await refreshDrive();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "ফাইল মোছা যায়নি", "error");
    }
  }

  async function restoreFile(file: CloudFile) {
    try {
      await api("/api/files", { method: "PATCH", body: JSON.stringify({ id: file.id, restore: true }) });
      notify("ফাইল restore হয়েছে"); await refreshDrive();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Restore হয়নি", "error");
    }
  }

  async function toggleFavorite(file: CloudFile) {
    try {
      await api("/api/files", { method: "PATCH", body: JSON.stringify({ id: file.id, favorite: file.is_favorite ? 0 : 1 }) });
      await refreshDrive();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Favorite বদলানো যায়নি", "error");
    }
  }

  async function renameFile(event: FormEvent) {
    event.preventDefault();
    if (!fileTarget) return;
    const trimmed = nameInput.trim();
    if (!trimmed) { notify("সঠিক নাম দিন", "error"); return; }
    try {
      await api("/api/files", { method: "PATCH", body: JSON.stringify({ id: fileTarget.id, name: trimmed }) });
      closeModal(); notify("নাম বদলানো হয়েছে"); await refreshDrive();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "নাম বদলানো যায়নি", "error");
    }
  }

  async function moveFile(event: FormEvent) {
    event.preventDefault();
    if (!fileTarget) return;
    try {
      await api("/api/files", { method: "PATCH", body: JSON.stringify({ id: fileTarget.id, folderId: moveFolderId || null }) });
      closeModal(); notify("ফাইল move হয়েছে"); await refreshDrive();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Move করা যায়নি", "error");
    }
  }

  async function changeE2eeKey(event: FormEvent) {
    event.preventDefault();
    if (e2eeInput.length < 8) { notify("নতুন key কমপক্ষে ৮ অক্ষর দিন", "error"); return; }
    if (e2eeInput !== e2eeConfirm) { notify("দুই key মিলছে না", "error"); return; }
    try {
      if (hasE2eeKey() && !(await unlockE2eeKey(e2eeCurrent))) { notify("বর্তমান key সঠিক নয়", "error"); return; }
      await setupE2eeKey(e2eeInput);
      await saveRemoteE2ee(e2eeInput, e2eeCurrent);
      setE2eeInput(""); setE2eeConfirm(""); setE2eeCurrent(""); setModal(null);
      notify("Encryption Key বদলানো হয়েছে। মনে রাখুন: নতুন key দিয়ে encrypt হওয়া আগের ফাইলগুলো আর পুরনো key ছাড়া খুলবে না।", "error");
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Key বদলানো যায়নি", "error");
    }
  }

  async function forgotE2eeKey(event: FormEvent) {
    event.preventDefault();
    try {
      await resetRemoteE2ee(accountPassword);
      setAccountPassword(""); setModal(null);
      notify("পুরনো Encryption Key মুছে ফেলা হয়েছে। এখন নতুন key তৈরি করুন। পুরনো key-র encrypted ফাইলগুলো পুরনো key ছাড়া খোলা যাবে না।", "error");
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Reset হয়নি", "error");
    }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    const minLen = user?.role === "admin" ? 12 : 8;
    if (pwNew.length < minLen) {
      notify(`নতুন পাসওয়ার্ড কমপক্ষে ${minLen} অক্ষরের হতে হবে`, "error");
      return;
    }
    if (pwNew !== pwConfirm) { notify("দুই পাসওয়ার্ড মিলছে না", "error"); return; }
    try {
      await api("/api/auth/change-password", { method: "POST", body: JSON.stringify({ currentPassword: pwCurrent, newPassword: pwNew }) });
      setPwCurrent(""); setPwNew(""); setPwConfirm(""); setModal(null);
      notify("পাসওয়ার্ড বদলানো হয়েছে। অন্য ডিভাইসের session বাতিল হয়েছে।");
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "পাসওয়ার্ড বদলানো যায়নি", "error");
    }
  }

  async function logout() {
    try { await api("/api/auth/logout", { method: "POST" }); } catch { /* clear local session anyway */ }
    const { disconnectTelegram } = await import("./lib/telegram");
    await disconnectTelegram();
    clearE2eeKey();
    setToken(""); setUser(null); setIdentity(null); setView("drive");
  }

  if (checking) return (
    <div className="app-loading">
      <Cloud size={30} />
      <LoaderCircle className="spin" size={22} />
      <span>নিরাপদ সেশন যাচাই হচ্ছে</span>
    </div>
  );
  if (!user) return <Login onLogin={setUser} />;

  const mediaFiles = allFiles.filter((file) => file.mime_type.startsWith("image/") || file.mime_type.startsWith("video/") || isAudioFile(file));
  const usedBytes = view === "trash"
    ? files.reduce((total, file) => total + file.size_bytes, 0)
    : allFiles.reduce((total, file) => total + file.size_bytes, 0);
  const currentTitle = selectedAlbum?.name || currentFolder?.name || viewTitles[view];

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenu ? "mobile-open" : ""}`}>
        <div className="sidebar-top">
          <div className="brand">
            <img className="brand-logo" src="/telecloud-logo.png" alt="TeleCloud logo" width={36} height={36} />
            <span>TeleCloud</span>
          </div>
          <button className="icon-button mobile-close" type="button" onClick={() => setMobileMenu(false)} aria-label="মেনু বন্ধ করুন">
            <X size={20} />
          </button>
        </div>
        <button type="button" className="primary-button new-upload" onClick={() => fileInput.current?.click()}>
          <Plus size={19} /> নতুন আপলোড
        </button>
        <nav className="main-nav" aria-label="প্রধান নেভিগেশন">
          <span className="nav-caption">WORKSPACE</span>
          {navItems.map((item) => (
            <button key={item.id} type="button" className={view === item.id ? "active" : ""} onClick={() => selectView(item.id)}>
              <item.icon size={19} />
              <span>{item.label}</span>
              {item.id === "vault" && <ShieldCheck className="nav-end" size={15} />}
            </button>
          ))}
          <span className="nav-caption second">ACCOUNT</span>
          <button type="button" className={view === "settings" ? "active" : ""} onClick={() => selectView("settings")}>
            <Settings size={19} />
            <span>সেটিংস</span>
          </button>
        </nav>
        <div className="telegram-mini">
          <span className={`mini-icon ${identity ? "connected" : ""}`}>
            <Send size={18} />
          </span>
          <div>
            <strong>{identity ? "Saved Messages" : "Telegram সংযোগ নেই"}</strong>
            <span>{identity ? "ব্যাকআপ প্রস্তুত" : "সেটিংস থেকে সংযোগ করুন"}</span>
          </div>
          <span className={`live-dot ${identity ? "" : "offline"}`} />
        </div>
        <div className="sidebar-profile">
          <span className="profile-avatar">{user.displayName.charAt(0).toUpperCase()}</span>
          <div>
            <strong>{user.displayName}</strong>
            <span>{user.loginId}</span>
          </div>
          <button className="icon-button" type="button" onClick={logout} aria-label="লগআউট">
            <LogOut size={18} />
          </button>
        </div>
      </aside>
      {mobileMenu && <button className="sidebar-scrim" aria-label="মেনু বন্ধ করুন" onClick={() => setMobileMenu(false)} />}

      <main className="workspace">
        <header className="topbar">
          <button className="icon-button menu-button" type="button" onClick={() => setMobileMenu(true)} aria-label="মেনু খুলুন">
            <Menu size={21} />
          </button>
          <div className="breadcrumbs">
            <span>TeleCloud</span>
            <ChevronRight size={14} />
            <strong>{currentTitle}</strong>
          </div>
          {(view === "drive" || view === "vault") && (
            <form className="search-box" onSubmit={(event) => { event.preventDefault(); void refreshDrive(); }}>
              <Search size={17} />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ফাইল খুঁজুন" aria-label="ফাইল খুঁজুন" />
              {search && (
                <button type="button" onClick={() => setSearch("")} aria-label="সার্চ মুছুন">
                  <X size={15} />
                </button>
              )}
            </form>
          )}
          <span className="topbar-role">{user.role === "admin" ? <><Users size={15} /> ADMIN</> : "CUSTOMER"}</span>
        </header>

        <div className="workspace-content">
          <section className="page-heading">
            <div>
              <span className="section-index">{view === "vault" ? "VAULT • AES-256-GCM" : "END-TO-END ENCRYPTED"}</span>
              <h1>{currentTitle}</h1>
              <p>
                {view === "drive"
                  ? "প্রতিটি ফাইল আপনার ডিভাইসে encrypt হয়ে Telegram-এ যায়—Telegram শুধু ciphertext দেখতে পায়, আসল ফাইল খোলা যায় শুধু এই অ্যাপে।"
                  : view === "gallery"
                    ? "Saved Messages-এ থাকা ছবি, ভিডিও ও অডিও—decrypt হয়ে এক নজরে।"
                    : view === "albums"
                      ? "ছবি সাজান নিজের মতো করে।"
                      : view === "vault"
                        ? "Vault PIN-এর অতিরিক্ত লক—AES-256-GCM দিয়ে encrypt হয়ে Telegram-এ যায়।"
                        : view === "favorites"
                          ? "স্টার দেওয়া ফাইলগুলো এক জায়গায়।"
                          : view === "trash"
                            ? "মোছা ফাইল এখানে থাকে—restore করুন বা permanently delete করুন।"
                            : view === "activity"
                              ? "আপনার অ্যাকাউন্টের সাম্প্রতিক কাজ।"
                              : "সংযোগ, ব্যাকআপ, এনক্রিপশন ও customer access নিয়ন্ত্রণ করুন।"}
              </p>
            </div>
            {(view === "drive" || view === "vault") && (
              <div className="heading-actions">
                <button className="secondary-button" type="button" onClick={() => setModal("folder")}>
                  <FolderPlus size={18} /> ফোল্ডার
                </button>
                <button className="primary-button" type="button" onClick={() => fileInput.current?.click()}>
                  <Upload size={18} /> আপলোড
                </button>
              </div>
            )}
            {view === "albums" && !selectedAlbum && (
              <button className="primary-button" type="button" onClick={() => setModal("album")}>
                <Plus size={18} /> নতুন অ্যালবাম
              </button>
            )}
            {selectedAlbum && (
              <div className="heading-actions">
                <button className="secondary-button" type="button" onClick={() => setSelectedAlbum(null)}>
                  <ArrowLeft size={17} /> সব অ্যালবাম
                </button>
                <button className="primary-button" type="button" onClick={() => setModal("album-picker")}>
                  <ImagePlus size={17} /> ছবি যোগ
                </button>
              </div>
            )}
          </section>

          {["drive", "vault", "favorites", "trash"].includes(view) && (
            <>
              <section className="stats-strip" aria-label="ড্রাইভের পরিসংখ্যান">
                <div>
                  <span>{view === "trash" ? "ট্র্যাশের ফাইল" : "মোট ফাইল"}</span>
                  <strong>{(view === "trash" ? files.length : allFiles.length).toLocaleString("bn-BD")}</strong>
                  <small>{view === "vault" ? "vault items" : view === "trash" ? "restore বা delete করুন" : "সব encrypted"}</small>
                </div>
                <div>
                  <span>ব্যবহৃত স্টোরেজ</span>
                  <strong>{formatBytes(usedBytes)}</strong>
                  <small>Telegram-এ ciphertext</small>
                </div>
                <div>
                  <span>ফেভারিট</span>
                  <strong>{(stats?.favorites ?? 0).toLocaleString("bn-BD")}</strong>
                  <small>স্টার দেওয়া</small>
                </div>
                <div>
                  <span>ট্র্যাশে</span>
                  <strong>{(stats?.trash ?? 0).toLocaleString("bn-BD")}</strong>
                  <small>{formatBytes(stats?.trashBytes ?? 0)}</small>
                </div>
                <div className="storage-status-stat">
                  <span>ব্যাকআপ গন্তব্য</span>
                  <strong><Send size={20} /> Saved Messages</strong>
                  <small><i className={`live-dot ${identity ? "" : "offline"}`} />{identity ? "সংযুক্ত ও প্রস্তুত" : "Telegram সংযোগ প্রয়োজন"}</small>
                </div>
              </section>

              {upload && (
                <section className={`upload-progress ${upload.state}`}>
                  <span className="upload-file-icon">{upload.state === "done" ? <ShieldCheck size={20} /> : <Upload size={20} />}</span>
                  <div className="upload-info">
                    <div>
                      <strong>{upload.name}</strong>
                      <span>
                        {upload.state === "encrypting"
                          ? "Encrypt হচ্ছে"
                          : upload.state === "saving"
                            ? "তথ্য সেভ হচ্ছে"
                            : upload.state === "done"
                              ? "সম্পন্ন"
                              : upload.state === "error"
                                ? upload.message
                                : `${upload.percent}%`}
                      </span>
                    </div>
                    <div className="progress-track">
                      <span style={{ width: `${upload.percent}%` }} />
                    </div>
                  </div>
                </section>
              )}

              {(view === "drive" || view === "vault") && !currentFolder && !search && folders.length > 0 && (
                <section className="content-section">
                  <div className="section-heading">
                    <h2>ফোল্ডার</h2>
                    <span>{folders.length}টি</span>
                  </div>
                  <div className="folder-grid">
                    {folders.map((folder) => (
                      <div className="folder-item" key={folder.id}>
                        <button type="button" className="folder-open" onClick={() => setCurrentFolder(folder)}>
                          <Folder size={26} fill="currentColor" />
                          <span>
                            <strong>{folder.name}</strong>
                            <small>ফোল্ডার খুলুন</small>
                          </span>
                        </button>
                        <button type="button" className="icon-button" onClick={() => removeFolder(folder)} aria-label={`${folder.name} মুছুন`}>
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="content-section files-section">
                <div className="section-heading">
                  <h2>{search ? `“${search}” এর ফলাফল` : view === "trash" ? "Trash-এর ফাইল" : view === "favorites" ? "স্টার দেওয়া ফাইল" : "ফাইল"}</h2>
                  <div className="view-toggle">
                    <button type="button" className={listMode === "list" ? "active" : ""} onClick={() => setListMode("list")} aria-label="লিস্ট ভিউ">
                      <List size={17} />
                    </button>
                    <button type="button" className={listMode === "grid" ? "active" : ""} onClick={() => setListMode("grid")} aria-label="গ্রিড ভিউ">
                      <LayoutGrid size={17} />
                    </button>
                  </div>
                </div>

                {loading ? (
                  <div className="loading-rows"><span /><span /><span /></div>
                ) : files.length === 0 ? (
                  <div className="empty-state">
                    <span><Cloud size={34} /></span>
                    <h3>{search ? "কোনো ফাইল মিলেনি" : "এখনো কোনো ফাইল নেই"}</h3>
                    <p>{search ? "অন্য নাম দিয়ে খুঁজে দেখুন।" : "প্রথম ফাইলটি আপলোড করলে সেটি আপনার Saved Messages-এ ব্যাকআপ হবে।"}</p>
                    {!search && (view === "drive" || view === "vault") && (
                      <button className="secondary-button" type="button" onClick={() => fileInput.current?.click()}>
                        <Upload size={17} /> ফাইল নির্বাচন
                      </button>
                    )}
                  </div>
                ) : listMode === "list" ? (
                  <div className="file-table">
                    <div className="file-table-head">
                      <span>নাম</span>
                      <span>সাইজ</span>
                      <span>তারিখ</span>
                      <span>অ্যাকশন</span>
                    </div>
                    {files.map((file) => (
                      <div className="file-row" key={file.id}>
                        <button type="button" className="file-name" onClick={() => openPreview(file, files)}>
                          <span className="file-type">{fileIcon(file)}</span>
                          <span>
                            <strong>{file.name}</strong>
                            <small>{file.is_encrypted ? "Vault • AES-256-GCM" : file.enc_iv ? "E2E encrypted • AES-256-GCM" : file.mime_type}</small>
                          </span>
                        </button>
                        <span>{formatBytes(file.size_bytes)}</span>
                        <span>{new Date(file.created_at * 1000).toLocaleDateString("bn-BD")}</span>
                        <div className="file-actions">
                          {view === "trash" ? (
                            <>
                              <button type="button" className="icon-button" onClick={() => restoreFile(file)} aria-label={`${file.name} restore`}>
                                <RotateCcw size={17} />
                              </button>
                              <button type="button" className="icon-button danger-text" onClick={() => deletePermanent(file)} aria-label={`${file.name} permanently মুছুন`}>
                                <Trash2 size={17} />
                              </button>
                            </>
                          ) : (
                            <>
                              <button type="button" className={`icon-button ${file.is_favorite ? "favorite-active" : ""}`} onClick={() => toggleFavorite(file)} aria-label={`${file.name} favorite`}>
                                <Star size={17} fill={file.is_favorite ? "currentColor" : "none"} />
                              </button>
                              <button type="button" className="icon-button" onClick={() => { setFileTarget(file); setNameInput(file.name); setModal("rename"); }} aria-label={`${file.name} rename`}>
                                <Pencil size={16} />
                              </button>
                              <button type="button" className="icon-button" onClick={() => { setFileTarget(file); setMoveFolderId(file.folder_id || ""); setModal("move"); }} aria-label={`${file.name} move`}>
                                <FolderInput size={16} />
                              </button>
                              <button type="button" className="icon-button" onClick={() => downloadFile(file)} aria-label={`${file.name} ডাউনলোড`}>
                                <Download size={17} />
                              </button>
                              <button type="button" className="icon-button" onClick={() => removeFile(file)} aria-label={`${file.name} মুছুন`}>
                                <Trash2 size={17} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="file-grid">
                    {files.map((file) => (
                      <div className="file-grid-item" key={file.id}>
                        <button type="button" onClick={() => openPreview(file, files)}>
                          <span className="file-type">{fileIcon(file)}</span>
                          <strong>{file.name}</strong>
                          <small>{formatBytes(file.size_bytes)}</small>
                        </button>
                        {view !== "trash" && (
                          <button type="button" className={`icon-button ${file.is_favorite ? "favorite-active" : ""}`} onClick={() => toggleFavorite(file)} aria-label={`${file.name} favorite`}>
                            <Star size={16} fill={file.is_favorite ? "currentColor" : "none"} />
                          </button>
                        )}
                        <button type="button" className="icon-button" onClick={() => downloadFile(file)} aria-label={`${file.name} ডাউনলোড`}>
                          <Download size={17} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {view === "gallery" && (
            <section className="content-section">
              <div className="section-heading">
                <h2>সব মিডিয়া</h2>
                <span>{mediaFiles.length}টি</span>
              </div>
              {mediaFiles.length ? (
                <div className="gallery-grid">
                  {mediaFiles.map((file) => (
                    <MediaThumb key={file.id} file={file} onClick={() => openPreview(file, mediaFiles)} resolveData={resolveThumbData} />
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <GalleryVerticalEnd size={36} />
                  <h3>গ্যালারি এখনো খালি</h3>
                  <p>Drive থেকে ছবি, ভিডিও বা অডিও আপলোড করুন।</p>
                  <button className="primary-button" type="button" onClick={() => fileInput.current?.click()}>
                    <Upload size={17} /> মিডিয়া আপলোড
                  </button>
                </div>
              )}
            </section>
          )}

          {view === "albums" && (
            selectedAlbum ? (
              <section className="content-section">
                {albumPhotos.length ? (
                  <div className="gallery-grid">
                    {albumPhotos.map((file) => (
                      <MediaThumb key={file.id} file={file} onClick={() => openPreview(file, albumPhotos)} resolveData={resolveThumbData} />
                    ))}
                  </div>
                ) : (
                  <div className="empty-state">
                    <ImagePlus size={36} />
                    <h3>অ্যালবামে ছবি নেই</h3>
                    <p>গ্যালারির ছবি থেকে এই অ্যালবামে যোগ করুন।</p>
                    <button className="primary-button" type="button" onClick={() => setModal("album-picker")}>
                      <Plus size={17} /> ছবি যোগ করুন
                    </button>
                  </div>
                )}
              </section>
            ) : albums.length ? (
              <div className="album-grid">
                {albums.map((album) => (
                  <button className="album-cover" type="button" key={album.id} onClick={() => openAlbum(album)}>
                    <span className="album-art"><AlbumIcon size={35} /></span>
                    <strong>{album.name}</strong>
                    <small>{new Date(album.created_at * 1000).toLocaleDateString("bn-BD")}</small>
                  </button>
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <AlbumIcon size={36} />
                <h3>প্রথম অ্যালবাম তৈরি করুন</h3>
                <p>ভ্রমণ, পরিবার বা কাজের ছবি আলাদা করে সাজান।</p>
                <button className="primary-button" type="button" onClick={() => setModal("album")}>
                  <Plus size={17} /> অ্যালবাম তৈরি
                </button>
              </div>
            )
          )}

          {view === "activity" && (
            <section className="activity-list">
              {activities.length ? activities.map((item) => (
                <div className="activity-row" key={item.id}>
                  <span className="activity-dot" />
                  <div>
                    <strong>{activityText(item)}</strong>
                    <p>{item.detail}</p>
                  </div>
                  <time>{new Date(item.created_at * 1000).toLocaleString("bn-BD")}</time>
                </div>
              )) : (
                <div className="empty-state">
                  <ActivityIcon size={35} />
                  <h3>এখনো অ্যাক্টিভিটি নেই</h3>
                </div>
              )}
            </section>
          )}

          {view === "cinema" && (
            <CinemaView
              movies={files.filter((f) => f.mime_type?.startsWith("video/") || /\.(mp4|mkv|webm|mov|avi)$/i.test(f.name)) as any}
              onPlayMovie={(movie: any) => {
                setCinemaPlayer({
                  id: movie.id,
                  title: movie.name || "Movie",
                  url: `/api/files/${movie.id}/download?inline=1`,
                });
              }}
              onUploadMovieClick={() => {
                (document.querySelector('input[type="file"]') as HTMLInputElement | null)?.click();
              }}
              onSaveMovieMetadata={async () => {
                await refreshDrive();
              }}
            />
          )}
          {cinemaPlayer && (
            <CinemaProPlayer
              fileId={cinemaPlayer.id}
              title={cinemaPlayer.title}
              streamUrl={cinemaPlayer.url}
              onClose={() => setCinemaPlayer(null)}
            />
          )}
          {view === "gallery" && (
            <GalleryAutoSync onUploadMedia={(mediaFiles) => (uploadFiles)(mediaFiles)} />
          )}
          <AppLockGate />
          {view === "settings" && <AppLockSettingsCard />}
          {/* TELEFY_V4_UI */}
          {(view === "drive" || view === "gallery" || view === "favorites" || view === "vault") && (
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", padding: "4px 12px 10px", alignItems: "center" }}>
              {files[0] && (
                <>
                  <UploadedBadge synced={files[0].tg_message_id > 0} />
                  <button
                    type="button"
                    onClick={() => setActionFile(files[0])}
                    style={{
                      padding: "4px 10px",
                      borderRadius: "999px",
                      fontSize: "12px",
                      border: "1px solid #38bdf8",
                      background: "rgba(56,189,248,0.14)",
                      color: "#38bdf8",
                      cursor: "pointer",
                    }}
                  >
                    অ্যাকশন মেনু
                  </button>
                </>
              )}
              {hasMoreFiles && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMoreFiles()}
                  style={{
                    padding: "4px 12px",
                    borderRadius: "999px",
                    fontSize: "12px",
                    border: "1px solid #475569",
                    background: "#1e293b",
                    color: "#e2e8f0",
                    cursor: "pointer",
                  }}
                >
                  {loadingMore ? "লোড হচ্ছে..." : "আরও পুরনো ফাইল লোড করুন"}
                </button>
              )}
            </div>
          )}
          <FileActionSheet
            file={actionFile}
            onClose={() => setActionFile(null)}
            onDownload={(f) => window.open(`/api/files/${f.id}/download`, "_blank")}
            onShare={(f) => setShareTarget({ id: f.id, name: f.name })}
            onToggleFavorite={async (f) => {
              await fetch("/api/files/favorite", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: f.id, isFavorite: !f.is_favorite }),
              });
            }}
            onMoveFolder={(f) => {
              window.alert(`"${f.name}" ফোল্ডারে সরাতে ফোল্ডার মেনু ব্যবহার করুন।`);
            }}
            onMoveToVault={(f) => {
              window.alert(`"${f.name}" ভল্টে সরাতে ভল্ট ট্যাবে আপলোড করুন।`);
            }}
            onRename={async (f) => {
              const next = window.prompt("নতুন নাম লিখুন:", f.name);
              if (!next || !next.trim()) return;
              await fetch("/api/files/rename", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: f.id, name: next.trim() }),
              });
            }}
            onDelete={async (f) => {
              if (!window.confirm(`"${f.name}" ট্র্যাশে পাঠাবেন?`)) return;
              await fetch(`/api/files/${f.id}`, { method: "DELETE" });
            }}
          />
          {/* PHASE2_MODALS */}
          {(view === "drive" || view === "gallery") && (
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", padding: "8px 12px", alignItems: "center" }}>
              {(["all", "image", "video", "pdf", "apk", "audio", "doc"] as SmartFilterType[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSmartFilter(cat)}
                  style={{
                    padding: "4px 10px",
                    borderRadius: "999px",
                    fontSize: "12px",
                    border: "1px solid #334155",
                    background: smartFilter === cat ? "#2563eb" : "#1e293b",
                    color: "#fff",
                    cursor: "pointer",
                  }}
                >
                  {cat === "all" ? "সব" : cat.toUpperCase()} ({filterFilesByCategory(files, cat).length})
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowDuplicates(true)}
                style={{
                  padding: "4px 10px",
                  borderRadius: "999px",
                  fontSize: "12px",
                  border: "1px solid #ea580c",
                  background: "rgba(234,88,12,0.15)",
                  color: "#fb923c",
                  cursor: "pointer",
                }}
              >
                ডুপ্লিকেট ({findDuplicateFiles(files).length})
              </button>
              {files[0] && (
                <button
                  type="button"
                  onClick={() => setShareTarget({ id: files[0].id, name: files[0].name })}
                  style={{
                    padding: "4px 10px",
                    borderRadius: "999px",
                    fontSize: "12px",
                    border: "1px solid #16a34a",
                    background: "rgba(22,163,74,0.15)",
                    color: "#4ade80",
                    cursor: "pointer",
                  }}
                >
                  শেয়ার লিংক
                </button>
              )}
            </div>
          )}
          {showDuplicates && (
            <div style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.75)", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px" }}>
              <div style={{ width: "100%", maxWidth: "460px", maxHeight: "80vh", overflowY: "auto", background: "#0f172a", color: "#fff", borderRadius: "14px", padding: "18px", border: "1px solid #1e293b" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                  <h3 style={{ margin: 0, fontSize: "16px" }}>ডুপ্লিকেট ফাইল ({findDuplicateFiles(files).length} গ্রুপ)</h3>
                  <button type="button" onClick={() => setShowDuplicates(false)} style={{ background: "transparent", color: "#94a3b8", border: "none", fontSize: "18px", cursor: "pointer" }}>✕</button>
                </div>
                {findDuplicateFiles(files).length === 0 ? (
                  <p style={{ color: "#94a3b8", fontSize: "13px" }}>কোনো ডুপ্লিকেট ফাইল পাওয়া যায়নি।</p>
                ) : (
                  findDuplicateFiles(files).map((grp) => (
                    <div key={grp.key} style={{ padding: "10px", background: "#1e293b", borderRadius: "8px", marginBottom: "8px", fontSize: "13px" }}>
                      <div style={{ fontWeight: 600 }}>{grp.name}</div>
                      <div style={{ color: "#94a3b8", fontSize: "12px" }}>{grp.items.length}টি কপি • নষ্ট স্পেস: {formatBytes(grp.wastedBytes)}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
          {shareTarget && (
            <ShareLinkModal fileId={shareTarget.id} fileName={shareTarget.name} onClose={() => setShareTarget(null)} />
          )}
          {view === "settings" && (
            <>
              <VaultProSettings />
              <AutomationProSettings />
            <div className="settings-layout">
              <Suspense fallback={<section className="settings-section"><LoaderCircle className="spin" size={24} /></section>}>
                <TelegramSettings identity={identity} onIdentity={setIdentity} notify={notify} />
              </Suspense>
              <AutoBackup enabled={Boolean(identity)} onFiles={uploadFiles} notify={notify} />
              <section className="settings-section">
                <div className="settings-heading">
                  <div>
                    <span className="section-index">END-TO-END ENCRYPTED</span>
                    <h3>ফাইল এনক্রিপশন</h3>
                    <p>সব আপলোড AES-256-GCM encrypt হয়ে Telegram-এ যায়—Telegram-এ ফাইলের নাম বা content পৌঁছায় না, শুধু ciphertext। Key এখন আপনার User ID-এর সাথে account-এ সংরক্ষিত থাকে: নতুন ডিভাইসে login করলেই auto-unlock হয়, key পরিবর্তন না করা পর্যন্ত একই key চলবে। চাইলে key পরিবর্তন করুন; key ভুলে গেলে account পাসওয়ার্ড দিয়ে reset করে নতুন key তৈরি করুন—তবে পুরনো key-র ফাইলগুলো পুরনো key ছাড়া খোলা যাবে না।</p>
                  </div>
                  <span className={`connection-check ${e2eeKeySaved() ? "" : "muted"}`}><ShieldCheck size={21} /></span>
                </div>
                <div className="sync-control">
                  <div>
                    <strong>{hasE2eeKey() ? (e2eeKeySaved() ? "এনক্রিপশন চালু আছে" : "এই ডিভাইসে key নেই") : "এনক্রিপশন এখনো সেট হয়নি"}</strong>
                    <span>{hasE2eeKey() ? (e2eeKeySaved() ? "Key account-এ সংরক্ষিত—সব ডিভাইসে auto-unlock" : "Account থেকে key আনুন বা একই key দিন") : "প্রথম আপলোডের আগে key তৈরি হবে"}</span>
                  </div>
                  <div className="heading-actions">
                    {hasE2eeKey() && !e2eeKeySaved() && (
                      <button className="secondary-button" type="button" onClick={() => { setE2eeInput(""); setE2eeConfirm(""); setModal("e2ee"); }}>
                        <LockKeyhole size={17} /> Key দিন
                      </button>
                    )}
                    {hasE2eeKey() && (
                      <button className="secondary-button" type="button" onClick={() => { setE2eeCurrent(""); setE2eeInput(""); setE2eeConfirm(""); setModal("e2ee-change"); }}>
                        <KeyRound size={17} /> Key পরিবর্তন
                      </button>
                    )}
                    <button className="secondary-button danger-text" type="button" onClick={() => { setAccountPassword(""); setModal("e2ee-forgot"); }}>
                      Key ভুলে গেছি
                    </button>
                  </div>
                </div>
              </section>
              {user.role === "admin" && <AdminPanel notify={notify} />}
              <section className="settings-section session-section">
                <div>
                  <span className="section-index">SESSION</span>
                  <h3>{user.displayName}</h3>
                  <p>{user.loginId} • {user.role}</p>
                </div>
                <div className="heading-actions">
                  <button type="button" className="secondary-button" onClick={() => { setPwCurrent(""); setPwNew(""); setPwConfirm(""); setModal("password"); }}>
                    <KeyRound size={17} /> পাসওয়ার্ড পরিবর্তন
                  </button>
                  <button type="button" className="secondary-button danger-text" onClick={logout}>
                    <LogOut size={17} /> সব ডেটা থেকে লগআউট
                  </button>
                </div>
              </section>
            </div>
            </>
          )}
        </div>
      </main>

      <nav className="mobile-nav" aria-label="মোবাইল নেভিগেশন">
        {navItems.filter((item) => item.id !== "activity").map((item) => (
          <button type="button" key={item.id} className={view === item.id ? "active" : ""} onClick={() => selectView(item.id)}>
            <item.icon size={20} />
            <span>{item.id === "vault" ? "ভল্ট" : item.label}</span>
          </button>
        ))}
        <button type="button" className={view === "settings" ? "active" : ""} onClick={() => selectView("settings")}>
          <Settings size={20} />
          <span>সেটিংস</span>
        </button>
      </nav>
      <input className="visually-hidden" ref={fileInput} type="file" multiple onChange={(event) => { if (event.target.files) void uploadFiles(event.target.files); event.target.value = ""; }} />

      {modal === "folder" && (
        <Modal title="নতুন ফোল্ডার" description="ফাইল গুছিয়ে রাখতে একটি নাম দিন।" onClose={closeModal}>
          <form className="stack-form" onSubmit={createFolder}>
            <label className="field-label" htmlFor="folder-name">ফোল্ডারের নাম</label>
            <input id="folder-name" className="text-input" autoFocus value={nameInput} onChange={(event) => setNameInput(event.target.value)} placeholder="যেমন: ব্যক্তিগত ডকুমেন্ট" required />
            <button className="primary-button" type="submit"><FolderPlus size={17} /> ফোল্ডার তৈরি</button>
          </form>
        </Modal>
      )}
      {modal === "album" && (
        <Modal title="নতুন অ্যালবাম" description="ছবির একটি নতুন সংগ্রহ তৈরি করুন।" onClose={closeModal}>
          <form className="stack-form" onSubmit={createAlbum}>
            <label className="field-label" htmlFor="album-name">অ্যালবামের নাম</label>
            <input id="album-name" className="text-input" autoFocus value={nameInput} onChange={(event) => setNameInput(event.target.value)} placeholder="যেমন: কক্সবাজার ২০২৬" required />
            <button className="primary-button" type="submit"><Plus size={17} /> অ্যালবাম তৈরি</button>
          </form>
        </Modal>
      )}
      {modal === "vault" && (
        <Modal title={hasVaultPin() ? "Vault unlock করুন" : "Vault PIN তৈরি করুন"} description={hasVaultPin() ? "এই ডিভাইসে সংরক্ষিত PIN দিন।" : "PIN ভুলে গেলে vault-এর ফাইল ফিরিয়ে আনা যাবে না।"} onClose={closeModal}>
          <form className="stack-form" onSubmit={unlockVault}>
            <label className="field-label" htmlFor="vault-pin">Vault PIN</label>
            <input id="vault-pin" className="text-input" type="password" autoFocus value={vaultInput} onChange={(event) => setVaultInput(event.target.value)} minLength={6} required />
            <div className="security-note">
              <ShieldCheck size={18} />
              <span>Vault-এর ফাইল আপনার PIN দিয়ে AES-256-GCM encrypt হয়; Telegram-এ শুধু ciphertext যায়। PIN Telegram বা Cloudflare-এ পাঠানো হয় না।</span>
            </div>
            <button className="primary-button" type="submit"><LockKeyhole size={17} /> {hasVaultPin() ? "Unlock" : "PIN সেভ ও Vault খুলুন"}</button>
          </form>
        </Modal>
      )}
      {modal === "e2ee" && (
        <Modal title={hasE2eeKey() ? "Encryption Key দিন" : "Encryption Key তৈরি করুন"} description={hasE2eeKey() ? "এই account-এর ফাইলগুলো আগে থেকেই encrypted। একই key দিন।" : "এই key দিয়ে সব আপলোড encrypt হবে। Key ভুলে গেলে ফাইল আর ফেরত পাওয়া যাবে না।"} onClose={closeModal}>
          <form className="stack-form" onSubmit={submitE2eeKey}>
            <label className="field-label" htmlFor="e2ee-key">Encryption Key (কমপক্ষে ৮ অক্ষর)</label>
            <input id="e2ee-key" className="text-input" type="password" autoFocus value={e2eeInput} onChange={(event) => setE2eeInput(event.target.value)} minLength={8} required />
            {!hasE2eeKey() && (
              <>
                <label className="field-label" htmlFor="e2ee-confirm">Key আবার দিন</label>
                <input id="e2ee-confirm" className="text-input" type="password" value={e2eeConfirm} onChange={(event) => setE2eeConfirm(event.target.value)} minLength={8} required />
              </>
            )}
            <div className="security-note">
              <ShieldCheck size={18} />
              <span>Key আপনার account-এর সাথে sync হয়, তাই নতুন ডিভাইসে auto-unlock হয়। Telegram-এ যায় শুধু ciphertext; account-sync চালু থাকায় Worker technically key পড়তে পারে।</span>
            </div>
            <button className="primary-button" type="submit"><LockKeyhole size={17} /> {hasE2eeKey() ? "Unlock" : "Key সেভ করুন"}</button>
          </form>
        </Modal>
      )}
      {modal === "rename" && fileTarget && (
        <Modal title="ফাইলের নাম বদলান" description={fileTarget.name} onClose={closeModal}>
          <form className="stack-form" onSubmit={renameFile}>
            <label className="field-label" htmlFor="rename-input">নতুন নাম</label>
            <input id="rename-input" className="text-input" autoFocus value={nameInput} onChange={(event) => setNameInput(event.target.value)} required />
            <button className="primary-button" type="submit"><Pencil size={17} /> নাম সেভ করুন</button>
          </form>
        </Modal>
      )}
      {modal === "move" && fileTarget && (
        <Modal title="ফাইল move করুন" description={fileTarget.name} onClose={closeModal}>
          <form className="stack-form" onSubmit={moveFile}>
            <label className="field-label" htmlFor="move-folder">গন্তব্য ফোল্ডার</label>
            <select id="move-folder" className="text-input" value={moveFolderId} onChange={(event) => setMoveFolderId(event.target.value)}>
              <option value="">ড্রাইভের root (কোনো ফোল্ডার নয়)</option>
              {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
            </select>
            <button className="primary-button" type="submit"><FolderInput size={17} /> Move করুন</button>
          </form>
        </Modal>
      )}
      {modal === "e2ee-change" && (
        <Modal title="Encryption Key পরিবর্তন" description="নতুন key account-এ সংরক্ষিত হবে এবং সব ডিভাইসে sync হবে। সতর্কতা: পুরনো key দিয়ে encrypt হওয়া ফাইলগুলো খুলতে পুরনো key-ই লাগবে।" onClose={closeModal}>
          <form className="stack-form" onSubmit={changeE2eeKey}>
            <label className="field-label" htmlFor="e2ee-current">বর্তমান key</label>
            <input id="e2ee-current" className="text-input" type="password" autoFocus value={e2eeCurrent} onChange={(event) => setE2eeCurrent(event.target.value)} minLength={8} required />
            <label className="field-label" htmlFor="e2ee-new">নতুন key (কমপক্ষে ৮ অক্ষর)</label>
            <input id="e2ee-new" className="text-input" type="password" value={e2eeInput} onChange={(event) => setE2eeInput(event.target.value)} minLength={8} required />
            <label className="field-label" htmlFor="e2ee-new-confirm">নতুন key আবার দিন</label>
            <input id="e2ee-new-confirm" className="text-input" type="password" value={e2eeConfirm} onChange={(event) => setE2eeConfirm(event.target.value)} minLength={8} required />
            <button className="primary-button" type="submit"><KeyRound size={17} /> Key পরিবর্তন করুন</button>
          </form>
        </Modal>
      )}
      {modal === "e2ee-forgot" && (
        <Modal title="Encryption Key ভুলে গেছেন?" description="Account পাসওয়ার্ড দিয়ে পুরনো key মুছে নতুন key তৈরি করতে পারবেন। মনে রাখুন: পুরনো key-র encrypted ফাইলগুলো পুরনো key ছাড়া আর খোলা যাবে না।" onClose={closeModal}>
          <form className="stack-form" onSubmit={forgotE2eeKey}>
            <label className="field-label" htmlFor="e2ee-forgot-pw">Account পাসওয়ার্ড</label>
            <input id="e2ee-forgot-pw" className="text-input" type="password" autoFocus value={accountPassword} onChange={(event) => setAccountPassword(event.target.value)} required />
            <button className="primary-button" type="submit"><KeyRound size={17} /> পুরনো key মুছুন</button>
          </form>
        </Modal>
      )}
      {modal === "password" && (
        <Modal title="পাসওয়ার্ড পরিবর্তন" description="পাসওয়ার্ড বদলালে অন্য ডিভাইসের সব session বাতিল হবে; এই ডিভাইসে login থাকবে।" onClose={closeModal}>
          <form className="stack-form" onSubmit={changePassword}>
            <label className="field-label" htmlFor="pw-current">বর্তমান পাসওয়ার্ড</label>
            <input id="pw-current" className="text-input" type="password" autoFocus value={pwCurrent} onChange={(event) => setPwCurrent(event.target.value)} required />
            <label className="field-label" htmlFor="pw-new">নতুন পাসওয়ার্ড{user.role === "admin" ? " (কমপক্ষে ১২ অক্ষর)" : " (কমপক্ষে ৮ অক্ষর)"}</label>
            <input id="pw-new" className="text-input" type="password" value={pwNew} onChange={(event) => setPwNew(event.target.value)} minLength={user.role === "admin" ? 12 : 8} required />
            <label className="field-label" htmlFor="pw-confirm">নতুন পাসওয়ার্ড আবার দিন</label>
            <input id="pw-confirm" className="text-input" type="password" value={pwConfirm} onChange={(event) => setPwConfirm(event.target.value)} required />
            <button className="primary-button" type="submit"><KeyRound size={17} /> পাসওয়ার্ড সেভ করুন</button>
          </form>
        </Modal>
      )}
      {modal === "preview" && previewFile && (
        <Modal title={previewFile.name} description={`${formatBytes(previewFile.size_bytes)} • ${new Date(previewFile.created_at * 1000).toLocaleString("bn-BD")}`} onClose={closeModal} wide>
          <div className="preview-stage">
            {previewLoading ? (
              <LoaderCircle className="spin" size={32} />
            ) : sheetHtml ? (
              <div className="xlsx-preview-wrap" style={{ width: "100%", maxHeight: "65vh", overflow: "auto" }}>
                {sheetNames.length > 1 && (
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "10px" }}>
                    {sheetNames.map((name) => (
                      <button
                        key={name}
                        type="button"
                        className={activeSheet === name ? "primary-button" : "secondary-button"}
                        onClick={() => previewBuffer && renderSheetFromBuffer(previewBuffer, name)}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="xlsx-table-container" dangerouslySetInnerHTML={{ __html: sheetHtml }} />
              </div>
            ) : textPreview ? (
              <pre style={{ width: "100%", maxHeight: "65vh", overflow: "auto", padding: "12px", textAlign: "left", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                {textPreview}
              </pre>
            ) : previewUrl && isPdfFile(previewFile) ? (
              <iframe src={previewUrl} title={previewFile.name} style={{ width: "100%", height: "65vh", border: 0 }} />
            ) : previewUrl && previewFile.mime_type.startsWith("image/") ? (
              <div style={{ position: "relative", width: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
                {imageSlides.length > 1 && (
                  <button type="button" className="secondary-button" onClick={() => stepSlide(-1)} aria-label="আগের ছবি" style={{ position: "absolute", left: "8px" }}>
                    <ChevronLeft size={18} />
                  </button>
                )}
                <img src={previewUrl} alt={previewFile.name} />
                {imageSlides.length > 1 && (
                  <button type="button" className="secondary-button" onClick={() => stepSlide(1)} aria-label="পরের ছবি" style={{ position: "absolute", right: "8px" }}>
                    <ChevronRight size={18} />
                  </button>
                )}
              </div>
            ) : previewUrl && previewFile.mime_type.startsWith("video/") ? (
              <video src={previewUrl} controls autoPlay={false} />
            ) : previewUrl && isAudioFile(previewFile) ? (
              <audio src={previewUrl} controls style={{ width: "100%" }} />
            ) : previewUrl || isSpreadsheetFile(previewFile) || isTextFile(previewFile) || isPdfFile(previewFile) || isAudioFile(previewFile) ? (
              <div className="generic-preview">
                <FileIcon size={48} />
                <p>এই ফাইলের preview নেই। ডাউনলোড করে খুলুন।</p>
              </div>
            ) : (
              <p>ফাইলটি দেখানো যাচ্ছে না।</p>
            )}
          </div>
          <div className="preview-actions">
            <button type="button" className="primary-button" onClick={() => downloadFile(previewFile)}><Download size={17} /> ডাউনলোড</button>
            <button type="button" className="secondary-button danger-text" onClick={() => removeFile(previewFile)}><Trash2 size={17} /> মুছে ফেলুন</button>
          </div>
        </Modal>
      )}
      {modal === "album-picker" && selectedAlbum && (
        <Modal title={`“${selectedAlbum.name}” এ ছবি যোগ করুন`} onClose={closeModal} wide>
          <div className="album-picker-grid">
            {allFiles.filter((file) => file.mime_type.startsWith("image/")).map((file) => (
              <button type="button" key={file.id} onClick={() => addToAlbum(file)}>
                <FileImage size={25} />
                <span>{file.name}</span>
                <Plus size={17} />
              </button>
            ))}
          </div>
        </Modal>
      )}

      {toast && (
        <div className={`toast ${toast.type}`} role="status">
          {toast.type === "success" ? <ShieldCheck size={19} /> : <MoreHorizontal size={19} />}
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="বার্তা বন্ধ করুন"><X size={16} /></button>
        </div>
      )}
    </div>
  );
}

// === TeleCloud v3 Cinema Connection ===
export async function saveMovieWatchProgress(
  fileId: string,
  watchedSec: number,
  durationSec: number,
  authHeaders: Record<string, string> = {}
): Promise<void> {
  if (!fileId) return;
  await fetch("/api/watch-progress", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders },
    body: JSON.stringify({
      file_id: fileId,
      watched_sec: Math.floor(watchedSec),
      duration_sec: Math.floor(durationSec),
    }),
  });
}

export function attachVideoResumeTracker(
  videoEl: HTMLVideoElement | null,
  movie: CinemaItem,
  authHeaders: Record<string, string> = {}
): () => void {
  if (!videoEl) return () => {};
  let lastSaved = 0;

  const onLoadedMetadata = () => {
    if ((movie.watched_sec || 0) > 10 && (!videoEl.duration || (movie.watched_sec || 0) < videoEl.duration - 5)) {
      videoEl.currentTime = movie.watched_sec || 0;
    }
  };

  const persist = (force = false) => {
    const nowSec = videoEl.currentTime || 0;
    const durSec = videoEl.duration || movie.duration_sec || 0;
    if (nowSec > 2 && (force || Math.abs(nowSec - lastSaved) >= 10)) {
      lastSaved = nowSec;
      saveMovieWatchProgress(movie.id, nowSec, durSec, authHeaders).catch(() => {});
    }
  };

  const onTimeUpdate = () => persist(false);
  const onPause = () => persist(true);
  const onEnded = () => persist(true);

  videoEl.addEventListener("loadedmetadata", onLoadedMetadata);
  videoEl.addEventListener("timeupdate", onTimeUpdate);
  videoEl.addEventListener("pause", onPause);
  videoEl.addEventListener("ended", onEnded);

  return () => {
    persist(true);
    videoEl.removeEventListener("loadedmetadata", onLoadedMetadata);
    videoEl.removeEventListener("timeupdate", onTimeUpdate);
    videoEl.removeEventListener("pause", onPause);
    videoEl.removeEventListener("ended", onEnded);
  };
}

export { CinemaView };
export type { CinemaItem, MovieMetadata };

// === TeleCloud v3 Step 3 Photos & Vault Connection ===
export async function preparePhotoUploadWithThumb(file: File) {
  const thumb_b64 = await generateImageThumbnail(file, 320, 0.65);
  return { file, thumb_b64 };
}

// === TeleCloud v3 Direct Photos & Vault Integration ===
import { PhotosTimelineView } from "./components/PhotosTimelineView";
import type { PhotoTimelineItem } from "./components/PhotosTimelineView";
import { VaultLockView } from "./components/VaultLockView";
import { generateImageThumbnail } from "./lib/mediaThumb";
import { CinemaView } from "./components/CinemaView";
import type { CinemaItem } from "./components/CinemaView";
import type { MovieMetadata } from "./lib/tmdb";

export interface UploadWithThumbPayload {
  file: File;
  thumb_b64: string | null;
  space_type: "photos" | "cinema" | "vault" | "drive";
}

export async function buildUploadPayloadWithThumb(
  file: File,
  spaceType: "photos" | "cinema" | "vault" | "drive" = "photos"
): Promise<UploadWithThumbPayload> {
  const thumb_b64 = file.type.startsWith("image/")
    ? await generateImageThumbnail(file, 320, 0.65)
    : null;
  return { file, thumb_b64, space_type: spaceType };
}

export interface TeleCloudV3SectionProps {
  mode: "photos" | "vault";
  files: Array<{
    id: string;
    name: string;
    mime_type?: string;
    created_at?: number | string;
    thumb_b64?: string;
    preview_url?: string;
    space_type?: string;
  }>;
  onOpenFile: (item: PhotoTimelineItem) => void;
  onTriggerUpload: (spaceType: "photos" | "vault") => void;
}

export const TeleCloudV3Section: React.FC<TeleCloudV3SectionProps> = ({
  mode,
  files,
  onOpenFile,
  onTriggerUpload,
}) => {
  const [vaultConfigured, setVaultConfigured] = useState<boolean>(false);
  const [autoLockSec, setAutoLockSec] = useState<number>(60);

  useEffect(() => {
    if (mode !== "vault") return;
    fetch("/api/vault/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          setVaultConfigured(Boolean(data.configured));
          if (typeof data.auto_lock_sec === "number") {
            setAutoLockSec(data.auto_lock_sec);
          }
        }
      })
      .catch(() => {});
  }, [mode]);

  if (mode === "photos") {
    const photoItems: PhotoTimelineItem[] = files.filter((f) => {
      if (f.space_type === "vault") return false;
      if (f.space_type === "photos") return true;
      return Boolean(f.mime_type?.startsWith("image/") || f.thumb_b64);
    });

    return (
      <PhotosTimelineView
        items={photoItems}
        onOpenItem={onOpenFile}
        onUploadPhotoClick={() => onTriggerUpload("photos")}
      />
    );
  }

  const vaultItems: PhotoTimelineItem[] = files.filter((f) => f.space_type === "vault");

  return (
    <VaultLockView
      isConfigured={vaultConfigured}
      autoLockSec={autoLockSec}
      onUnlockSuccess={() => {}}
      onSavePin={async (pinHash: string, nextLockSec: number) => {
        const res = await fetch("/api/vault/pin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin_hash: pinHash, auto_lock_sec: nextLockSec }),
        });
        if (!res.ok) throw new Error("Failed to save vault PIN");
        setVaultConfigured(true);
        setAutoLockSec(nextLockSec);
      }}
    >
      <div className="vault-content-panel">
        <div className="photos-timeline-bar">
          <h3>🔒 সুরক্ষিত ভল্ট ফাইল ({vaultItems.length})</h3>
          <button
            type="button"
            className="primary-button"
            onClick={() => onTriggerUpload("vault")}
          >
            + ভল্টে ফাইল যোগ করুন
          </button>
        </div>
        <PhotosTimelineView
          items={vaultItems}
          onOpenItem={onOpenFile}
          onUploadPhotoClick={() => onTriggerUpload("vault")}
        />
      </div>
    </VaultLockView>
  );
};

// === TeleCloud v3 Sidebar & Tab Renderer ===
export type TeleCloudTabKey =
  | "drive"
  | "photos"
  | "albums"
  | "vault"
  | "cinema"
  | "favorites"
  | "trash"
  | "activity"
  | "settings";

export const TELECLOUD_NAV_ITEMS: Array<{ key: TeleCloudTabKey; label: string; icon: string }> = [
  { key: "drive", label: "ড্রাইভ", icon: "🗂️" },
  { key: "photos", label: "গ্যালারি", icon: "🖼️" },
  { key: "albums", label: "অ্যালবাম", icon: "📚" },
  { key: "cinema", label: "সিনেমা", icon: "🎬" },
  { key: "vault", label: "প্রাইভেট ভল্ট", icon: "🔒" },
  { key: "favorites", label: "ফেভারিট", icon: "⭐" },
  { key: "trash", label: "ট্র্যাশ", icon: "🗑️" },
  { key: "activity", label: "অ্যাক্টিভিটি", icon: "📈" },
];

// === TeleCloud v3 Live Cinema JSX Wire ===
import React from "react";

export interface LiveCinemaTabProps {
  activeTab: string;
  onSelectTab: (tab: string) => void;
  files: Array<CinemaItem & { mime_type?: string; space_type?: string }>;
  onPlayMovie: (movie: CinemaItem) => void;
  onUploadMovieClick: () => void;
  onSaveMovieMetadata: (movieId: string, meta: MovieMetadata) => Promise<void>;
  videoElement?: HTMLVideoElement | null;
  activeMovie?: CinemaItem | null;
  authHeaders?: Record<string, string>;
}

export const CinemaNavButton: React.FC<{
  active: boolean;
  onClick: () => void;
}> = ({ active, onClick }) => (
  <button
    type="button"
    className={active ? "active" : ""}
    onClick={onClick}
  >
    <span>🎬</span>
    <span>সিনেমা</span>
  </button>
);

export const LiveCinemaWorkspace: React.FC<LiveCinemaTabProps> = ({
  activeTab,
  files,
  onPlayMovie,
  onUploadMovieClick,
  onSaveMovieMetadata,
  videoElement,
  activeMovie,
  authHeaders = {},
}) => {
  useEffect(() => {
    if (!activeMovie || !videoElement) return;
    let lastSaved = 0;

    const onLoaded = () => {
      if (
        (activeMovie.watched_sec || 0) > 10 &&
        (!videoElement.duration || (activeMovie.watched_sec || 0) < videoElement.duration - 5)
      ) {
        videoElement.currentTime = activeMovie.watched_sec || 0;
      }
    };

    const saveNow = (force = false) => {
      const nowSec = Math.floor(videoElement.currentTime || 0);
      const durSec = Math.floor(videoElement.duration || activeMovie.duration_sec || 0);
      if (nowSec > 2 && (force || Math.abs(nowSec - lastSaved) >= 10)) {
        lastSaved = nowSec;
        fetch("/api/watch-progress", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: JSON.stringify({
            file_id: activeMovie.id,
            watched_sec: nowSec,
            duration_sec: durSec,
          }),
        }).catch(() => {});
      }
    };

    const onTimeUpdate = () => saveNow(false);
    const onPause = () => saveNow(true);
    const onEnded = () => saveNow(true);

    videoElement.addEventListener("loadedmetadata", onLoaded);
    videoElement.addEventListener("timeupdate", onTimeUpdate);
    videoElement.addEventListener("pause", onPause);
    videoElement.addEventListener("ended", onEnded);

    return () => {
      saveNow(true);
      videoElement.removeEventListener("loadedmetadata", onLoaded);
      videoElement.removeEventListener("timeupdate", onTimeUpdate);
      videoElement.removeEventListener("pause", onPause);
      videoElement.removeEventListener("ended", onEnded);
    };
  }, [activeMovie, videoElement, authHeaders]);

  if (activeTab !== "cinema") return null;

  const movieItems: CinemaItem[] = files.filter((f) => {
    if (f.space_type === "vault") return false;
    if (f.space_type === "cinema") return true;
    return Boolean(f.mime_type?.startsWith("video/") || f.tmdb_id || f.poster_url);
  });

  return (
    <CinemaView
      movies={movieItems}
      onPlayMovie={onPlayMovie}
      onUploadMovieClick={onUploadMovieClick}
      onSaveMovieMetadata={onSaveMovieMetadata}
    />
  );
};
