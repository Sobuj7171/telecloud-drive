import React, { useMemo, useState } from "react";
import {
  fetchMovieMetadataFromTmdb,
  getTmdbApiKey,
  guessTitleFromFilename,
  setTmdbApiKey,
} from "../lib/tmdb";
import type { MovieMetadata } from "../lib/tmdb";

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
        (m) =>
          (m.watched_sec || 0) > 10 &&
          (!m.duration_sec || (m.watched_sec || 0) < m.duration_sec * 0.96)
      ),
    [movies]
  );

  const filteredMovies = useMemo(() => {
    if (selectedGenre === "All") return movies;
    return movies.filter(
      (m) => (m.genre || "").toLowerCase() === selectedGenre.toLowerCase()
    );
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
            backgroundImage:
              heroMovie.backdrop_url || heroMovie.poster_url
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
                    ) : (
                      <div className="cinema-poster-fallback">🎬</div>
                    )}
                    <div className="cinema-progress-track">
                      <div className="cinema-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="cinema-card-title">{movie.name}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {filteredMovies.length > 0 && (
        <div className="cinema-section">
          <h3>{selectedGenre === "All" ? "সব মুভি ও সিরিজ" : selectedGenre}</h3>
          <div className="cinema-grid">
            {filteredMovies.map((movie) => (
              <div key={movie.id} className="cinema-card">
                <div className="cinema-poster-wrap" onClick={() => onPlayMovie(movie)}>
                  {movie.poster_url || movie.backdrop_url ? (
                    <img src={movie.poster_url || movie.backdrop_url} alt={movie.name} loading="lazy" />
                  ) : (
                    <div className="cinema-poster-fallback">🎬</div>
                  )}
                </div>
                <div className="cinema-card-body">
                  <div className="cinema-card-title" onClick={() => onPlayMovie(movie)}>
                    {movie.name}
                  </div>
                  <div className="cinema-card-sub">
                    <span>{movie.rating ? `★ ${movie.rating}` : "Video"}</span>
                    <button
                      type="button"
                      className="icon-button"
                      disabled={syncingId === movie.id}
                      onClick={() => handleAutoFetchMeta(movie)}
                      title="TMDB থেকে পোস্টার ও তথ্য আনুন"
                    >
                      {syncingId === movie.id ? "⏳" : "✨"}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

export type { MovieMetadata };
