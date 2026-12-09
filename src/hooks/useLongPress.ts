import { useCallback, useEffect, useRef } from "react";
import type { MouseEvent as ReactMouseEvent, TouchEvent as ReactTouchEvent } from "react";

interface LongPressHandlers {
  onTouchStart: (e: ReactTouchEvent) => void;
  onTouchMove: (e: ReactTouchEvent) => void;
  onTouchEnd: () => void;
  onTouchCancel: () => void;
  onContextMenu: (e: ReactMouseEvent) => void;
}

export function useLongPress(onTrigger: () => void, delayMs = 480): LongPressHandlers {
  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
  }, []);

  useEffect(() => clear, [clear]);

  const onTouchStart = useCallback(
    (e: ReactTouchEvent) => {
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      startPosRef.current = { x: touch.clientX, y: touch.clientY };
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (typeof navigator.vibrate === "function") navigator.vibrate(18);
        onTrigger();
      }, delayMs);
    },
    [delayMs, onTrigger],
  );

  const onTouchMove = useCallback(
    (e: ReactTouchEvent) => {
      if (!startPosRef.current || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = Math.abs(touch.clientX - startPosRef.current.x);
      const dy = Math.abs(touch.clientY - startPosRef.current.y);
      if (dx > 10 || dy > 10) clear();
    },
    [clear],
  );

  const onContextMenu = useCallback(
    (e: ReactMouseEvent) => {
      e.preventDefault();
      onTrigger();
    },
    [onTrigger],
  );

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd: clear,
    onTouchCancel: clear,
    onContextMenu,
  };
}
