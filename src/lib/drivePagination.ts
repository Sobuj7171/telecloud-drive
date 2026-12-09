import { api } from "./api";
import type { DrivePageResponse } from "../types";

export interface DrivePageQuery {
  folderId?: string | null;
  vault?: boolean;
  trash?: boolean;
  favorites?: boolean;
  all?: boolean;
  query?: string;
  cursor?: string | null;
  limit?: number;
}

export async function fetchDrivePage(params: DrivePageQuery): Promise<DrivePageResponse> {
  const qs = new URLSearchParams();
  if (params.folderId) qs.set("folderId", params.folderId);
  if (params.vault) qs.set("vault", "1");
  if (params.trash) qs.set("trash", "1");
  if (params.favorites) qs.set("favorites", "1");
  if (params.all) qs.set("all", "1");
  if (params.query?.trim()) qs.set("q", params.query.trim());
  if (params.cursor) qs.set("cursor", params.cursor);
  qs.set("limit", String(params.limit ?? 60));

  return api<DrivePageResponse>(`/api/drive/paged?${qs.toString()}`);
}
