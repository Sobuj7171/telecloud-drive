import { useEffect, useRef, useState } from "react";

/**
 * 1. রিফ্রেশ করলে বর্তমান ট্যাব ধরে রাখার জন্য প্রাথমিক ট্যাব লোড করে
 */
export function getSavedView<T extends string>(defaultView: T, validViews: readonly T[]): T {
  try {
    const hashMatch = window.location.hash.match(/tab=([a-zA-Z0-9_-]+)/);
    const fromHash = hashMatch?.[1] as T | undefined;
    if (fromHash && validViews.includes(fromHash)) return fromHash;

    const fromStorage = sessionStorage.getItem("telecloud_active_view") as T | null;
    if (fromStorage && validViews.includes(fromStorage)) return fromStorage;
  } catch {
    // ignore storage errors
  }
  return defaultView;
}

/**
 * 2. রিফ্রেশ পারসিস্টেন্স + ওয়েব ও অ্যান্ড্রয়েড ব্যাক বাটন হ্যান্ডলার
 */
export function usePersistentNavigation<T extends string>(
  view: T,
  setView: (v: T) => void,
  defaultView: T,
  validViews: readonly T[]
) {
  const isPoppingRef = useRef(false);

  // ট্যাব বদলালে URL hash, sessionStorage ও Browser History আপডেট
  useEffect(() => {
    try {
      sessionStorage.setItem("telecloud_active_view", view);
      const targetHash = `#tab=${view}`;
      if (isPoppingRef.current) {
        isPoppingRef.current = false;
        return;
      }
      if (window.location.hash !== targetHash) {
        window.history.pushState({ view }, "", targetHash);
      }
    } catch {
      // ignore history errors
    }
  }, [view]);

  // ব্রাউজার ও অ্যান্ড্রয়েড ব্যাক বাটন (popstate) হ্যান্ডল করা
  useEffect(() => {
    // শুরুতে অন্তত একটি হিস্ট্রি এন্ট্রি নিশ্চিত করা
    if (!window.history.state?.view) {
      window.history.replaceState({ view }, "", `#tab=${view}`);
    }

    const onPopState = (e: PopStateEvent) => {
      const nextView = (e.state?.view as T | undefined) ?? getSavedView(defaultView, validViews);
      if (nextView && validViews.includes(nextView)) {
        isPoppingRef.current = true;
        setView(nextView);
      } else if (view !== defaultView) {
        isPoppingRef.current = true;
        setView(defaultView);
        window.history.pushState({ view: defaultView }, "", `#tab=${defaultView}`);
      }
    };

    window.addEventListener("popstate", onPopState);

    // CAPACITOR_BACK_PATCHED: Android native hardware/gesture back button
    let capHandle: { remove: () => void } | null = null;
    const capApp = (window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        Plugins?: {
          App?: {
            addListener: (
              event: string,
              cb: (data: { canGoBack?: boolean }) => void
            ) => Promise<{ remove: () => void }> | { remove: () => void };
            exitApp?: () => void;
          };
        };
      };
    }).Capacitor?.Plugins?.App;

    if (capApp?.addListener) {
      const res = capApp.addListener("backButton", () => {
        if (view !== defaultView) {
          isPoppingRef.current = true;
          setView(defaultView);
          try {
            window.history.replaceState({ view: defaultView }, "", `#tab=${defaultView}`);
          } catch {}
        } else {
          capApp.exitApp?.();
        }
      });
      if (res && typeof (res as Promise<{ remove: () => void }>).then === "function") {
        (res as Promise<{ remove: () => void }>).then((h) => {
          capHandle = h;
        }).catch(() => {});
      } else {
        capHandle = res as { remove: () => void };
      }
    }

    return () => {
      window.removeEventListener("popstate", onPopState);
      capHandle?.remove?.();
    };
  }, [view, setView, defaultView, validViews]);
}

/**
 * 3. অ্যান্ড্রয়েড অ্যাপ ও মোবাইল ব্রাউজারের জন্য Pull-to-Refresh হুক
 */
export function usePullToRefresh(onRefresh: () => Promise<void> | void) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startYRef = useRef<number | null>(null);
  const threshold = 70;

  useEffect(() => {
    const getScrollTop = () =>
      document.scrollingElement?.scrollTop ?? window.scrollY ?? 0;

    const onTouchStart = (e: TouchEvent) => {
      if (refreshing) return;
      if (getScrollTop() <= 2 && e.touches.length === 1) {
        startYRef.current = e.touches[0].clientY;
      } else {
        startYRef.current = null;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (startYRef.current === null || refreshing) return;
      const diff = e.touches[0].clientY - startYRef.current;
      if (diff > 0 && getScrollTop() <= 2) {
        setPullDistance(Math.min(diff * 0.5, 110));
      } else {
        setPullDistance(0);
      }
    };

    const onTouchEnd = async () => {
      if (startYRef.current === null) return;
      startYRef.current = null;

      if (pullDistance >= threshold && !refreshing) {
        setRefreshing(true);
        setPullDistance(56);
        try {
          await onRefresh();
        } finally {
          setTimeout(() => {
            setRefreshing(false);
            setPullDistance(0);
          }, 300);
        }
      } else {
        setPullDistance(0);
      }
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd);

    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
    };
  }, [pullDistance, refreshing, onRefresh]);

  useEffect(() => {
    let pill = document.getElementById("tc-ptr-pill");
    if (pullDistance > 10 || refreshing) {
      if (!pill) {
        pill = document.createElement("div");
        pill.id = "tc-ptr-pill";
        Object.assign(pill.style, {
          position: "fixed",
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: "9999",
          background: "rgba(15, 23, 42, 0.92)",
          color: "#fff",
          padding: "6px 14px",
          borderRadius: "999px",
          fontSize: "13px",
          boxShadow: "0 4px 14px rgba(0,0,0,0.35)",
          pointerEvents: "none",
          transition: "top 0.1s ease",
        });
        document.body.appendChild(pill);
      }
      pill.style.top = Math.max(12, pullDistance - 20) + "px";
      pill.textContent = refreshing
        ? "রিফ্রেশ হচ্ছে..."
        : pullDistance >= 70
        ? "ছেড়ে দিন রিফ্রেশ করতে"
        : "নিচে টানুন...";
    } else if (pill) {
      pill.remove();
    }
    return () => {
      if (!refreshing && pullDistance === 0) {
        document.getElementById("tc-ptr-pill")?.remove();
      }
    };
  }, [pullDistance, refreshing]);

  return { pullDistance, refreshing };
}
