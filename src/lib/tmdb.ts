export interface MovieMetadata {
  tmdb_id?: string;
  title: string;
  poster_url?: string;
  backdrop_url?: string;
  rating?: number;
  release_year?: string;
  genre?: string;
  overview?: string;
}

const TMDB_KEY_STORAGE = "telecloud_tmdb_api_key";

export function getTmdbApiKey(): string {
  return localStorage.getItem(TMDB_KEY_STORAGE) || "";
}

export function setTmdbApiKey(key: string): void {
  if (key.trim()) {
    localStorage.setItem(TMDB_KEY_STORAGE, key.trim());
  } else {
    localStorage.removeItem(TMDB_KEY_STORAGE);
  }
}

export function guessTitleFromFilename(filename: string): { cleanTitle: string; year?: string } {
  const withoutExt = filename.replace(/\.[^/.]+$/, "");
  const yearMatch = withoutExt.match(/\b(19\d{2}|20\d{2})\b/);
  const year = yearMatch ? yearMatch[1] : undefined;
  const cleanTitle = withoutExt
    .replace(/\b(1080p|720p|2160p|4k|webrip|bluray|hdrip|camrip|x264|x265|hevc|aac|esub|dd5\.1)\b/gi, " ")
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { cleanTitle: cleanTitle || withoutExt, year };
}

export async function fetchMovieMetadataFromTmdb(
  queryTitle: string,
  year?: string,
  apiKey = getTmdbApiKey()
): Promise<MovieMetadata | null> {
  if (!apiKey || !queryTitle.trim()) return null;

  const params = new URLSearchParams({
    api_key: apiKey,
    query: queryTitle.trim(),
    include_adult: "false",
  });
  if (year) params.set("year", year);

  const res = await fetch(`https://api.themoviedb.org/3/search/movie?${params.toString()}`);
  if (!res.ok) return null;

  const data = await res.json();
  const first = data?.results?.[0];
  if (!first) return null;

  return {
    tmdb_id: String(first.id),
    title: first.title || queryTitle,
    poster_url: first.poster_path ? `https://image.tmdb.org/t/p/w500${first.poster_path}` : undefined,
    backdrop_url: first.backdrop_path ? `https://image.tmdb.org/t/p/w1280${first.backdrop_path}` : undefined,
    rating: typeof first.vote_average === "number" ? Number(first.vote_average.toFixed(1)) : undefined,
    release_year: first.release_date ? String(first.release_date).slice(0, 4) : year,
    overview: first.overview || "",
  };
}

export const fetchFromTmdb = fetchMovieMetadataFromTmdb;
