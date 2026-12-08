import React, { useMemo, useState } from "react";

export interface PhotoTimelineItem {
  id: string;
  name: string;
  mime_type?: string;
  created_at?: number | string;
  thumb_b64?: string;
  preview_url?: string;
}

interface PhotosTimelineViewProps {
  items: PhotoTimelineItem[];
  onOpenItem: (item: PhotoTimelineItem) => void;
  onUploadPhotoClick: () => void;
}

function formatDayGroup(rawDate?: number | string): string {
  const date = rawDate ? new Date(rawDate) : new Date();
  if (Number.isNaN(date.getTime())) return "অন্যান্য";

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const itemKey = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  if (todayKey === itemKey) return "আজ";

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yKey = `${yesterday.getFullYear()}-${yesterday.getMonth()}-${yesterday.getDate()}`;
  if (yKey === itemKey) return "গতকাল";

  return date.toLocaleDateString("bn-BD", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export const PhotosTimelineView: React.FC<PhotosTimelineViewProps> = ({
  items,
  onOpenItem,
  onUploadPhotoClick,
}) => {
  const [query, setQuery] = useState("");

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? items.filter((item) => item.name.toLowerCase().includes(q))
      : items;

    const map = new Map<string, PhotoTimelineItem[]>();
    for (const item of filtered) {
      const label = formatDayGroup(item.created_at);
      const list = map.get(label) || [];
      list.push(item);
      map.set(label, list);
    }
    return Array.from(map.entries());
  }, [items, query]);

  return (
    <section className="photos-timeline-shell">
      <div className="photos-timeline-bar">
        <input
          type="search"
          className="text-input photos-search"
          placeholder="ছবি বা মিডিয়া খুঁজুন..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" className="primary-button" onClick={onUploadPhotoClick}>
          + ছবি আপলোড
        </button>
      </div>

      {grouped.length === 0 ? (
        <div className="empty-state">
          <h3>কোনো ছবি পাওয়া যায়নি</h3>
          <p>Google Photos-এর মতো তারিখ অনুযায়ী টাইমলাইন দেখতে ছবি আপলোড করুন।</p>
          <button type="button" className="primary-button" onClick={onUploadPhotoClick}>
            + প্রথম ছবি যোগ করুন
          </button>
        </div>
      ) : (
        grouped.map(([groupTitle, groupItems]) => (
          <div key={groupTitle} className="photos-group">
            <h3 className="photos-group-title">{groupTitle}</h3>
            <div className="photos-grid">
              {groupItems.map((item) => {
                const src = item.thumb_b64 || item.preview_url || "";
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="photos-tile"
                    onClick={() => onOpenItem(item)}
                    title={item.name}
                  >
                    {src ? (
                      <img src={src} alt={item.name} loading="lazy" />
                    ) : (
                      <div className="photos-tile-fallback">🖼️</div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))
      )}
    </section>
  );
};
