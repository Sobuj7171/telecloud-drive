export type Role = "admin" | "customer";
export type ViewName = "drive" | "gallery" | "albums" | "vault" | "favorites" | "trash" | "activity" | "settings" | "cinema";

export interface User {
  id: string;
  loginId: string;
  displayName: string;
  role: Role;
  status: "active" | "suspended";
  telegramUserId?: string | null;
  createdAt: number;
}

export interface Folder {
  id: string;
  user_id: string;
  name: string;
  color: string;
  is_vault: number;
  created_at: number;
}

export interface CloudFile {
  id: string;
  user_id: string;
  folder_id: string | null;
  name: string;
  mime_type: string;
  size_bytes: number;
  tg_peer: "me";
  tg_message_id: number;
  is_encrypted: number;
  enc_iv?: string | null;
  enc_salt?: string | null;
  is_favorite?: number;
  deleted_at?: number | null;
  created_at: number;
}

export interface DriveStats {
  files: number;
  bytes: number;
  favorites: number;
  trash: number;
  trashBytes: number;
}

export interface Album {
  id: string;
  user_id: string;
  name: string;
  cover_file_id?: string | null;
  created_at: number;
}

export interface Activity {
  id: string;
  user_id: string;
  action: string;
  detail: string;
  created_at: number;
}

export interface UploadProgress {
  name: string;
  percent: number;
  state: "encrypting" | "uploading" | "saving" | "done" | "error";
  message?: string;
}
