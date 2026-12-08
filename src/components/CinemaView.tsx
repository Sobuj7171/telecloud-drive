import React, { useMemo, useState } from "react";
import {
  fetchMovieMetadataFromTmdb,
  getTmdbApiKey,
  guessTitleFromFilename,
  MovieMetadata,
  setTmdbApiKey,
} from "../lib/tmdb";

export interface CinemaItem {
  id: string;
  name: string;
  size_bytes?: number;
  mime_type?: string;
  duration_sec?: number;
  watched_sec?: number;
  tmdb_id?: string;
  poster_url?: string;
  backdrop_url?: string;
  rating?: number;
  release_year?: string;
  genre?: string;
  overview?: string;
}

interface CinemaViewProps {
  movies: CinemaItem[];
  onPlayMovie: (movie: CinemaItem) => void;
  onUploadMovieClick: () => void;
  onSaveMovieMetadata: (movieId: string, meta: MovieMetadata) => Promise<void>;
}

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return "";
  const mins = Math.floor(sec / 60);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return hrs > 0 ? `${hrs}h ${remMins}m` : `${mins}m`;
}

export const CinemaView: React.FC<CinemaViewProps> = ({
  movies,
  onPlayMovie,
  onUploadMovieClick,
  onSaveMovieMetadata,
}) => {
  const [selectedGenre, setSelectedGenre] = useState<string>("All");
  const [tmdbKey, setTmdbKey] = useState<string>(getTmdbApiKey());
  const [showKeyBox, setShowKeyBox] = useState<boolean>(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>("");

  const genres = useMemo(() => {
    const set = new Set<string>(["All"]);
    for (const m of movies) {
      if (m.genre && m.genre.trim()) set.add(m.genre.trim());
    }
    return Array.from(set);
  }, [movies]);

  const continueWatching = useMemo(
    () =>
      movies.filter(
        (m) => (m.watched_sec || 0) > 10 && (!m.duration_sec || (m.watched_sec || 0) < m.duration_sec * 0.96)
      ),
    [movies]
  );

  const filteredMovies = useMemo(() => {
    if (selectedGenre === "All") return movies;
    return movies.filter((m) => (m.genre || "").toLowerCase() === selectedGenre.toLowerCase());
  }, [movies, selectedGenre]);

  const heroMovie = continueWatching[0] || filteredMovies[0] || movies[0];

  const handleSaveKey = () => {
    setTmdbApiKey(tmdbKey);
    setShowKeyBox(false);
    setStatusMsg("TMDB API Key সেভ হয়েছে।");
    setTimeout(() => setStatusMsg(""), 3000);
  };

  const handleAutoFetchMeta = async (movie: CinemaItem) => {
    const key = getTmdbApiKey();
    if (!key) {
      setShowKeyBox(true);
      setStatusMsg("পোস্টার ও রেটিং আনতে আগে TMDB API Key দিন।");
      return;
    }
    setSyncingId(movie.id);
    setStatusMsg(`"${movie.name}"-এর তথ্য খোঁজা হচ্ছে...`);
    try {
      const guessed = guessTitleFromFilename(movie.name);
      const meta = await fetchMovieMetadataFromTmdb(guessed.cleanTitle, guessed.year, key);
      if (!meta) {
        setStatusMsg("TMDB-তে কোনো ম্যাচ পাওয়া যায়নি।");
      } else {
        await onSaveMovieMetadata(movie.id, meta);
        setStatusMsg(`"${meta.title}"-এর পোস্টার ও তথ্য আপডেট হয়েছে!`);
      }
    } catch {
      setStatusMsg("TMDB তথ্য আনতে সমস্যা হয়েছে।");
    } finally {
      setSyncingId(null);
      setTimeout(() => setStatusMsg(""), 4000);
    }
  };

  return (
    <section className="cinema-shell">
      <div className="cinema-toolbar">
        <div className="cinema-genres">
          {genres.map((g) => (
            <button
              key={g}
              type="button"
              className={`secondary-button ${selectedGenre === g ? "active" : ""}`}
              onClick={() => setSelectedGenre(g)}
            >
              {g === "All" ? "সব মুভি" : g}
            </button>
          ))}
        </div>
        <div className="cinema-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => setShowKeyBox((v) => !v)}
          >
            TMDB Key
          </button>
          <button type="button" className="primary-button" onClick={onUploadMovieClick}>
            + মুভি যোগ করুন
          </button>
        </div>
      </div>

      {showKeyBox && (
        <div className="settings-section cinema-key-box">
          <label className="text-label">TMDB v3 API Key (অটো পোস্টার ও রেটিংয়ের জন্য)</label>
          <div className="cinema-key-row">
            <input
              type="password"
              className="text-input"
              placeholder="TMDB API Key পেস্ট করুন..."
              value={tmdbKey}
              onChange={(e) => setTmdbKey(e.target.value)}
            />
            <button type="button" className="primary-button" onClick={handleSaveKey}>
              সেভ
            </button>
          </div>
        </div>
      )}

      {statusMsg && <div className="toast cinema-inline-toast">{statusMsg}</div>}

      {heroMovie ? (
        <div
          className="cinema-hero"
          style={{
            backgroundImage: heroMovie.backdrop_url || heroMovie.poster_url
              ? `linear-gradient(90deg, rgba(7,11,24,0.94) 0%, rgba(7,11,24,0.65) 55%, rgba(7,11,24,0.25) 100%), url(${heroMovie.backdrop_url || heroMovie.poster_url})`
              : "linear-gradient(135deg, #0B2A8F 0%, #071336 65%, #1D1238 100%)",
          }}
        >
          <div className="cinema-hero-content">
            <span className="cinema-badge">TELECLOUD CINEMA</span>
            <h2>{heroMovie.name}</h2>
            <p className="cinema-meta-line">
              {heroMovie.release_year ? `${heroMovie.release_year} • ` : ""}
              {heroMovie.rating ? `★ ${heroMovie.rating} • ` : ""}
              {formatDuration(heroMovie.duration_sec)}
            </p>
            {heroMovie.overview && <p className="cinema-overview">{heroMovie.overview}</p>}
            <div className="cinema-hero-btns">
              <button type="button" className="primary-button" onClick={() => onPlayMovie(heroMovie)}>
                ▶ প্লে করুন
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={syncingId === heroMovie.id}
                onClick={() => handleAutoFetchMeta(heroMovie)}
              >
                {syncingId === heroMovie.id ? "সিঙ্ক হচ্ছে..." : "✨ পোস্টার আনুন"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="empty-state">
          <h3>আপনার মুভি সার্ভার এখনো খালি</h3>
          <p>মুভি বা ওয়েব সিরিজ আপলোড করুন এবং Netflix-এর মতো স্ট্রিমিং ও রিজিউম প্লেব্যাক উপভোগ করুন।</p>
          <button type="button" className="primary-button" onClick={onUploadMovieClick}>
            + প্রথম মুভি আপলোড করুন
          </button>
        </div>
      )}

      {continueWatching.length > 0 && (
        <div className="cinema-section">
          <h3>Continue Watching</h3>
          <div className="cinema-row">
            {continueWatching.map((movie) => {
              const pct =
                movie.duration_sec && movie.duration_sec > 0
                  ? Math.min(100, Math.round(((movie.watched_sec || 0) / movie.duration_sec) * 100))
                  : 35;
              return (
                <div key={movie.id} className="cinema-card" onClick={() => onPlayMovie(movie)}>
                  <div className="cinema-poster-wrap">
                    {movie.poster_url || movie.backdrop_url ? (
                      <img src={movie.poster_url || movie.backdrop_url} alt={movie.name} loading="lazy" />
                    

cd ~/telecloud-drive
cat << 'EOF' > add-cinema-css.mjs
import fs from "node:fs";

const cinemaCss = `
/* === TeleCloud v3 Cinema (Netflix) Liquid Glass UI === */
.cinema-shell {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.cinema-toolbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.cinema-genres, .cinema-actions, .cinema-hero-btns, .cinema-key-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.cinema-genres .secondary-button.active {
  background: var(--mint);
  color: var(--mint-ink);
}
.cinema-key-box {
  padding: 16px;
}
.cinema-key-row .text-input {
  flex: 1;
  min-width: 180px;
}
.cinema-inline-toast {
  position: static;
  transform: none;
  align-self: flex-start;
}
.cinema-hero {
  position: relative;
  min-height: 250px;
  border-radius: 24px;
  background-size: cover;
  background-position: center;
  border: var(--glass-border);
  box-shadow: var(--glass-shadow);
  overflow: hidden;
  display: flex;
  align-items: flex-end;
}
.cinema-hero-content {
  padding: 24px;
  max-width: 620px;
  color: #FFFFFF;
}
.cinema-badge {
  display: inline-block;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 94, 26, 0.88);
  margin-bottom: 10px;
}
.cinema-hero-content h2 {
  margin: 0 0 6px;
  font-size: 24px;
  line-height: 1.25;
}
.cinema-meta-line {
  margin: 0 0 8px;
  font-size: 13px;
  opacity: 0.88;
}
.cinema-overview {
  margin: 0 0 14px;
  font-size: 13.5px;
  line-height: 1.5;
  opacity: 0.9;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.cinema-section h3 {
  margin: 0 0 12px;
  font-size: 17px;
}
.cinema-row {
  display: flex;
  gap: 14px;
  overflow-x: auto;
  padding-bottom: 8px;
}
.cinema-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(145px, 1fr));
  gap: 14px;
}
.cinema-card {
  min-width: 145px;
  max-width: 210px;
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border: var(--glass-border);
  border-radius: 18px;
  overflow: hidden;
  box-shadow: var(--glass-shadow);
  cursor: pointer;
  transition: transform 0.25s var(--spring);
}
.cinema-card:hover {
  transform: translateY(-3px);
}
.cinema-poster-wrap {
  position: relative;
  aspect-ratio: 2 / 3;
  background: rgba(12, 20, 44, 0.25);
  overflow: hidden;
}
.cinema-poster-wrap img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.cinema-poster-fallback {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  font-size: 36px;
}
.cinema-progress-track {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 4px;
  background: rgba(255, 255, 255, 0.25);
}
.cinema-progress-fill {
  height: 100%;
  background: #FF5E1A;
}
.cinema-card-body {
  padding: 10px;
}
.cinema-card-title {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cinema-card-sub {
  margin-top: 6px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  color: var(--ink-2);
}
`;

let css = fs.readFileSync("src/index.css", "utf8");
const marker = "/* === TeleCloud v3 Cinema (Netflix) Liquid Glass UI === */";
if (css.includes(marker)) {
  css = css.slice(0, css.indexOf(marker)).trimEnd() + "\n" + cinemaCss;
} else {
  css = css.trimEnd() + "\n" + cinemaCss;
}
fs.writeFileSync("src/index.css", css, "utf8");
console.log("Added Cinema CSS to src/index.css");
